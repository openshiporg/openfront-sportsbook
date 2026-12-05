import type { ReactNode } from "react";
import { PageBreadcrumbs } from "@/features/dashboard/components/PageBreadcrumbs";
import { platformNavItems, type PlatformNavItem } from "../lib/navigation";
import { getOperatorAccessState, getOperatorContext, platformPrisma, type OperatorAccessState } from "../lib/operator";
import { PillLink, StatusDot, Track, type Tone } from "./kit";
import { approvedHouseRuleEvidence } from "@/features/sportsbook/domain/house-rules";

// Screen keys -> platform registry routes. Labels, descriptions and breadcrumb
// hierarchy all come from the single registry in ../lib/navigation.ts, which the
// shared sidebar also renders.
const screenRoutes = {
  Overview: "/platform",
  Catalog: "/platform/catalog",
  CatalogReference: "/platform/catalog/reference",
  Trading: "/platform/trading",
  Wagers: "/platform/wagers",
  Risk: "/platform/risk",
  Results: "/platform/results",
  Grading: "/platform/grading",
  Settlement: "/platform/settlements",
  Customers: "/platform/customers",
  Compliance: "/platform/compliance",
  RG: "/platform/responsible-gaming",
  Closures: "/platform/closures",
  Support: "/platform/support",
  Notifications: "/platform/notifications",
  Finance: "/platform/finance",
  Payments: "/platform/payments",
  Reconciliation: "/platform/finance/reconciliation",
  Tax: "/platform/finance/tax",
  Promotions: "/platform/promotions",
  Providers: "/platform/providers",
  Integrations: "/platform/integrations",
  Inbox: "/platform/integrations/inbox",
  Webhooks: "/platform/integrations/webhooks",
  Incidents: "/platform/incidents",
  Reports: "/platform/reports",
  Configuration: "/platform/configuration",
  Jurisdictions: "/platform/configuration/jurisdictions",
  Settings: "/platform/settings",
  Roles: "/platform/roles",
  Security: "/platform/security",
  Approvals: "/platform/approvals",
  Audit: "/platform/audit",
  Onboarding: "/platform/onboarding",
} as const;

export type PlatformScreenKey = keyof typeof screenRoutes;

function registryItem(href: string): PlatformNavItem | undefined {
  return platformNavItems.find((item) => item.href === href);
}

type Crumb = { type: "link" | "page"; label: string; href?: string };

function breadcrumbsFor(active: PlatformScreenKey, title: string, detail: boolean): Crumb[] {
  const href = screenRoutes[active];
  const item = registryItem(href);
  const crumbs: Crumb[] = [{ type: "link", label: "Dashboard", href: "/" }, { type: "page", label: "Platform" }];
  // Nested registry routes (e.g. Finance → Reconciliation) link back to their parent workflow.
  const parent = platformNavItems
    .filter((candidate) => candidate.href !== "/platform" && candidate.href !== href && href.startsWith(`${candidate.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  if (parent) crumbs.push({ type: "link", label: parent.title, href: parent.href });
  const label = item?.title ?? title;
  if (detail) crumbs.push({ type: "link", label, href }, { type: "page", label: title });
  else crumbs.push({ type: "page", label });
  return crumbs;
}

export function OperatorShell({
  active,
  title,
  tone,
  meta,
  tenantName,
  detail = false,
  actions,
  children,
}: {
  active: PlatformScreenKey;
  /** Retained for existing callers; the canonical page header has no eyebrow. */
  eyebrow?: string;
  title: string;
  /** Status dot on the title line. */
  tone?: Tone;
  /** Short state line under the title: counts, freshness, scope. Never an explanation. */
  meta?: ReactNode;
  tenantName?: string;
  /** Record pages add the workflow list as a breadcrumb link before the record title. */
  detail?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col">
      <PageBreadcrumbs items={breadcrumbsFor(active, title, detail)} actions={actions} />
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4 md:px-6 md:pt-6">
        <div className="min-w-0 max-w-3xl">
          <h1 id="platform-page-title" tabIndex={-1} className="break-words font-sb-display text-3xl font-bold uppercase leading-none text-gray-900 outline-none dark:text-gray-50">{tone === "alert" || tone === "live" ? <StatusDot tone={tone} /> : null}{title}</h1>
          {meta ? <p className="mt-1 tabular-nums text-xs  text-muted-foreground">{meta}</p> : null}
        </div>
        {tenantName ? (
          <p className="text-sm font-medium text-muted-foreground">
            <span className="sr-only">Operator: </span>
            {tenantName}
          </p>
        ) : null}
      </div>
      <div className="min-w-0 space-y-6 px-4 py-4 md:px-6 md:py-6">{children}</div>
    </section>
  );
}

const accessCopy: Record<OperatorAccessState["kind"], { title: string; body: string }> = {
  signed_out: { title: "Signed out", body: "Your session has ended." },
  step_up_required: { title: "MFA verification required", body: "Verify MFA to show tenant data." },
  unassigned: { title: "No operator assigned", body: "Your account isn't assigned to an operator yet." },
  forbidden: { title: "No access", body: "Your role doesn't include this workflow." },
  service_unavailable: { title: "Access couldn't be checked", body: "No data was shown." },
  allowed: { title: "No access", body: "Your role doesn't include this workflow." },
};

/** Typed denial: each access condition gets its own next action and no unrelated setup loop. */
export async function TenantRequired() {
  const state = await getOperatorAccessState();
  const copy = accessCopy[state.kind];
  const body = state.kind === "unassigned"
    ? state.canSetUp ? "Complete operator setup to create your tenant." : "Ask a tenant administrator to admit you to their operator."
    : copy.body;
  return (
    <section role="status" className="rounded-[4px] bg-amber-50 px-4 py-4 text-amber-950 ring-1 ring-amber-200 dark:bg-amber-950/30 dark:text-amber-100 dark:ring-amber-900/50">
      <h2 className="font-semibold"><StatusDot tone="wait" />{copy.title}</h2>
      <p className="mt-0.5 pl-4 text-sm opacity-80">{body}</p>
      {state.kind === "signed_out" || state.kind === "step_up_required" || (state.kind === "unassigned" && state.canSetUp) || state.kind === "service_unavailable" ? (
        <div className="mt-3 pl-4">
          <Track>
            {state.kind === "signed_out" ? <PillLink size="sm" href="/dashboard/signin">Sign in</PillLink> : null}
            {state.kind === "step_up_required" ? <PillLink size="sm" className="h-11 md:h-7" href="/dashboard/platform/security">Verify MFA</PillLink> : null}
            {state.kind === "unassigned" && state.canSetUp ? <PillLink size="sm" href="/dashboard/platform/onboarding">Set up operator</PillLink> : null}
            {state.kind === "service_unavailable" ? <PillLink size="sm" href="/dashboard/platform">Try again</PillLink> : null}
          </Track>
        </div>
      ) : null}
    </section>
  );
}

/**
 * "Before customers can bet": the operator's own records checked with the same rules the customer side uses to
 * accept a bet (licence and payments as in assertOperatorReady, an active jurisdiction policy, an independently
 * approved house rule that can settle a single). Only missing steps are listed, in the order they can be done;
 * with everything in place nothing is shown.
 */
export async function ExternalGateNotice() {
  const operator = await getOperatorContext();
  if (!operator) return null;
  const steps = await missingLaunchSteps(operator.tenantId);
  if (!steps.length) return null;
  const can = operator.capabilities as Record<string, boolean | undefined>;
  return (
    <aside role="status" aria-labelledby="launch-steps" className="rounded-[4px] bg-muted/60 px-4 py-3 text-sm">
      <p id="launch-steps" className="font-medium"><StatusDot tone="wait" />Before customers can bet</p>
      <p className="mt-0.5 pl-4 text-xs text-muted-foreground">{steps.length === 1 ? "One step is left." : `${steps.length} steps are left, in this order.`} Customers are refused until all are done.</p>
      <ol className="mt-2 space-y-2 pl-4">
        {steps.map((step) => (
          <li key={step.key} className="min-w-0">
            <p className="font-medium">{step.title}</p>
            <p className="text-xs text-muted-foreground">{step.detail}</p>
            {can[step.capability] ? <div className="mt-1"><Track><PillLink size="sm" href={step.href}>{step.link}</PillLink></Track></div> : null}
          </li>
        ))}
      </ol>
    </aside>
  );
}

type LaunchStep = { key: string; title: string; detail: string; href: string; link: string; capability: string };

async function missingLaunchSteps(tenantId: string): Promise<LaunchStep[]> {
  const now = new Date();
  const [licences, payments, approvers, policy, rules] = await Promise.all([
    platformPrisma.operatorLicence.findMany({ where: { tenantId, status: "ACTIVE", expiresAt: { gt: now } }, select: { licenceNumber: true, regulator: true, permittedRegions: true } }),
    platformPrisma.providerConnection.findFirst({ where: { tenantId, status: "ACTIVE", adapterId: { in: ["stripe", "authorizenet", "paysafe", "aeropay", "manual"] } }, select: { id: true } }),
    platformPrisma.user.count({ where: { tenantId, role: { canApproveSensitiveActions: true } } }),
    platformPrisma.jurisdictionPolicyVersion.findFirst({ where: { tenantId, status: "ACTIVE" }, select: { id: true } }),
    platformPrisma.houseRuleVersion.findMany({ where: { tenantId, status: "ACTIVE", effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } }),
  ]);
  const licence = licences.some((item: any) => item.licenceNumber && item.regulator && Array.isArray(item.permittedRegions) && item.permittedRegions.length);
  let houseRule = false;
  for (const rule of rules as any[]) {
    if (rule.name.startsWith("teaser:")) continue;
    const doc = rule.rules as { structures?: unknown; taxPolicy?: unknown; currencyExponent?: unknown } | null;
    if (!Array.isArray(doc?.structures) || !doc.structures.includes("STRAIGHT") || doc.taxPolicy !== "NONE" || doc.currencyExponent !== 2) continue;
    if (await approvedHouseRuleEvidence(platformPrisma, tenantId, rule)) { houseRule = true; break; }
  }
  const steps: Array<LaunchStep | null> = [
    licence ? null : { key: "licence", title: "Record your licence", detail: "Licence number, regulator and the regions it covers, with an expiry date in the future.", href: "/dashboard/platform/payments", link: "Licences & payments", capability: "canManageCompliance" },
    payments ? null : { key: "payments", title: "Connect a payment provider", detail: "An active Stripe, Authorize.net, Paysafe, Aeropay or manual (cage) connection, so customers can deposit.", href: "/dashboard/platform/payments", link: "Licences & payments", capability: "canManageCompliance" },
    approvers ? null : { key: "approver", title: "Add an independent approver", detail: "A second staff member who approves sensitive changes. You cannot approve your own requests. They set up two-step sign-in on Security after their first sign-in.", href: "/dashboard/platform/roles", link: "Roles", capability: "canManageRoles" },
    policy ? null : { key: "jurisdiction", title: "Switch on your jurisdiction", detail: "Request activation with the SHA-256 of your licence evidence file, have the approver approve it, then switch it on.", href: "/dashboard/platform/configuration/jurisdictions#jurisdiction-activation", link: "Legal & jurisdictions", capability: "canManageSportsbook" },
    houseRule ? null : { key: "house-rule", title: "Approve your house rules", detail: "Request the house rule named house-rules (it replaces the starting draft), have the approver approve it, then switch it on. Singles need tax policy NONE.", href: "/dashboard/platform/configuration#config-requests", link: "Configuration", capability: "canManageSportsbook" },
  ];
  return steps.filter((step): step is LaunchStep => Boolean(step));
}
