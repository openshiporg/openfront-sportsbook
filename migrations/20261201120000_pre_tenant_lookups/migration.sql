-- Pre-tenant lookups for a web process that connects as a non-owner, non-bypass role (row-level security applies).
-- Before a request knows its tenant it may learn exactly one thing per lookup, and only through these functions:
--   * which operator tenant owns the public storefront (tenant ids only);
--   * whether any staff account exists yet (the first-admin guard and the /dashboard/init redirect);
--   * which tenant a staff email belongs to (so password sign-in and reset run in that tenant's scope).
-- They run with the table owner's rights (SECURITY DEFINER), return ids or a boolean only, never rows, and pin
-- search_path. Every later read runs in that tenant's row-level-security scope. Tenant policies are unchanged.

CREATE OR REPLACE FUNCTION public_storefront_tenants(p_domain text)
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH owned AS (
    SELECT b.tenant,
           min(b."createdAt") AS first_at,
           bool_or(coalesce(p_domain, '') <> '' AND b.domain = p_domain) AS on_domain
    FROM "Brand" b
    JOIN "Tenant" t ON t.id = b.tenant
    WHERE b.status = 'ACTIVE' AND t.status = 'ACTIVE'
      AND EXISTS (SELECT 1 FROM "User" u JOIN "Role" r ON r.id = u.role WHERE u.tenant = b.tenant AND r."canAccessDashboard")
    GROUP BY b.tenant
  )
  SELECT tenant FROM owned
  WHERE on_domain OR NOT EXISTS (SELECT 1 FROM owned WHERE on_domain)
  ORDER BY first_at, tenant
  LIMIT 2
$$;

CREATE OR REPLACE FUNCTION operator_users_exist()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT EXISTS (SELECT 1 FROM "User") $$;

CREATE OR REPLACE FUNCTION operator_login_tenant(p_email text)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT tenant FROM "User" WHERE email = p_email LIMIT 1 $$;

REVOKE ALL ON FUNCTION public_storefront_tenants(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION operator_users_exist() FROM PUBLIC;
REVOKE ALL ON FUNCTION operator_login_tenant(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_storefront_tenants(text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION operator_users_exist() TO PUBLIC;
GRANT EXECUTE ON FUNCTION operator_login_tenant(text) TO PUBLIC;

-- Staff and roles not yet assigned to a tenant (the first admin before onboarding) are global rows, like global
-- rate buckets: visible and writable only while no tenant scope is set. Tenant rows keep their isolation policy.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'User' AND policyname = 'user_unassigned_scope') THEN
    CREATE POLICY user_unassigned_scope ON "User"
      USING (tenant IS NULL AND nullif(current_setting('app.tenant_id', true), '') IS NULL)
      WITH CHECK (tenant IS NULL AND nullif(current_setting('app.tenant_id', true), '') IS NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'Role' AND policyname = 'role_unassigned_scope') THEN
    CREATE POLICY role_unassigned_scope ON "Role"
      USING (tenant IS NULL AND nullif(current_setting('app.tenant_id', true), '') IS NULL)
      WITH CHECK (tenant IS NULL AND nullif(current_setting('app.tenant_id', true), '') IS NULL);
  END IF;
END $$;

-- Onboarding moves the first admin (and its role) from "no tenant" into the tenant it just created. Under row-level
-- security no single UPDATE can do that (the old row is visible only with no scope, the new row only in the new
-- tenant's scope), so this one narrow step runs with the owner's rights. It only claims rows that have no tenant
-- yet, and only for the tenant the calling transaction is already scoped to.
CREATE OR REPLACE FUNCTION claim_operator_tenant(p_user text, p_tenant text)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE claimed integer;
BEGIN
  IF p_tenant IS NULL OR p_tenant = '' OR nullif(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant THEN
    RAISE EXCEPTION 'ONBOARDING_SCOPE_MISMATCH';
  END IF;
  UPDATE "Role" SET tenant = p_tenant WHERE tenant IS NULL AND id = (SELECT role FROM "User" WHERE id = p_user AND tenant IS NULL);
  UPDATE "User" SET tenant = p_tenant WHERE id = p_user AND tenant IS NULL;
  GET DIAGNOSTICS claimed = ROW_COUNT;
  RETURN claimed;
END $$;
REVOKE ALL ON FUNCTION claim_operator_tenant(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_operator_tenant(text, text) TO PUBLIC;
