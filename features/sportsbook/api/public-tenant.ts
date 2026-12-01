import type { PrismaClient } from '../../keystone/prisma'
import { currentTenantScope, enterTenantScope } from '../../keystone/tenant-scope'

/**
 * The storefront's public hostname: the host of PUBLIC_APP_URL (set on every deployment), else the
 * tenant brand's own domain is matched by the single operator-owned tenant below.
 */
export const publicStorefrontDomain = (): string | null => {
  const value = process.env.PUBLIC_APP_URL
  if (!value) return null
  try { return new URL(value).hostname.toLowerCase() }
  catch { return null }
}

/**
 * Operator tenants that may own a storefront served on `domain`: ACTIVE brands of ACTIVE tenants with a dashboard
 * operator, the brand on that exact domain first, else every such tenant (at most two, enough to spot ambiguity).
 * Runs before any tenant scope exists, so it goes through the narrow database function from migration
 * 20261201120000_pre_tenant_lookups: it returns tenant ids only and works under row-level security.
 */
export async function publicStorefrontTenantIds(tx: PrismaClient | any, domain: string | null): Promise<string[]> {
  const rows: Array<{ tenant: string }> = await tx.$queryRaw`SELECT public_storefront_tenants(${domain ?? ''}) AS tenant`
  return rows.map(row => row.tenant).filter(Boolean)
}

/**
 * Resolve the operator tenant that owns this storefront: the ACTIVE brand on the public domain whose tenant
 * has a dashboard operator. A single-operator deployment whose brand domain was never updated still resolves
 * to its one operator. Runtime traffic never manufactures a tenant: an operator must finish onboarding first.
 * The rest of the request then runs in that tenant's scope (row-level security applies to every later read).
 */
export async function resolvePublicTenant(tx: PrismaClient | any, domain: string | null = publicStorefrontDomain()) {
  const configuredSlug = process.env.STOREFRONT_TENANT_SLUG?.trim()
  let tenant: any
  if (configuredSlug) {
    tenant = await tx.tenant.findUnique({ where: { slug: configuredSlug } })
    if (!tenant || tenant.status !== 'ACTIVE') throw new Error('OPERATOR_NOT_CONFIGURED')
  } else {
    const ids = await publicStorefrontTenantIds(tx, domain)
    if (ids.length > 1) throw new Error('OPERATOR_AMBIGUOUS')
    if (ids.length === 0) throw new Error('OPERATOR_NOT_CONFIGURED')
    tenant = await tx.tenant.findUnique({ where: { id: ids[0] } })
    if (!tenant || tenant.status !== 'ACTIVE') throw new Error('OPERATOR_NOT_CONFIGURED')
  }
  // A public request (no session yet) continues in this tenant's scope. A request that already entered a scope (a
  // signed-in operator or customer) keeps it; callers that read this tenant's rows wrap them in runWithTenantScope.
  if (!currentTenantScope()) enterTenantScope(tenant.id)
  return tenant
}

/** The tenant's storefront brand: the one on the public domain, else its first ACTIVE brand. Never manufactured. */
export async function resolvePublicBrand(tx: PrismaClient | any, tenantId: string, domain: string | null = publicStorefrontDomain()) {
  const exact = domain ? await tx.brand.findFirst({ where: { tenantId, domain, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } }) : null
  if (exact) return exact
  const first = await tx.brand.findFirst({ where: { tenantId, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } })
  if (first) return first
  throw new Error('BRAND_NOT_CONFIGURED')
}
