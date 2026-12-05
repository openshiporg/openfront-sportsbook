import { displaySettlementOutcome } from "@/features/sportsbook/domain/settlement-outcome";
import { MutationForm } from "../../components/MutationForm";
import { betReference } from "@/features/sportsbook/domain/references"
import { OperatorShell, TenantRequired } from "../../components/OperatorShell";
import { ReadFailed } from "../../components/ReadFailed";
import { Mono, PillLink, StatusDot, Track } from "../../components/kit";
import { EmptyState, MetricGrid, RecordList, StatusBadge, statusDotTone } from "../../components/WorkflowUI";
import { dateTime, displayTimeZone, money, moneyTotals, statusText } from "../../lib/format";
import { getOperatorContext, notFoundWhenForbidden, platformPrisma as prisma } from "../../lib/operator";
import { allowedParam, hrefWith, pageFrom, PLATFORM_PAGE_SIZE, type PlatformSearchParams } from "../../lib/paging";

const basePath = "/dashboard/platform/finance/tax";
const statusValues = ["CALCULATED", "POSTED", "REVERSED"] as const;
const UNASSESSED_PAGE_SIZE = 12;
// Same mutation and variables as the Reconciliation "Assess settlement tax" form.
const assessMutation = `mutation($settlementId:ID!,$taxRuleId:ID!,$idempotencyKey:String!){assessSettlementTax(settlementId:$settlementId,taxRuleId:$taxRuleId,idempotencyKey:$idempotencyKey)}`;

type TotalsRow = { status: string | null; currency: string; amountMinor: string | null; count: number };
type Rule = { id: string; key: string; version: number; basis: string | null; rateNumerator: string; rateDenominator: string; jurisdictionId: string | null; effectiveFrom: Date; effectiveTo: Date | null; jurisdiction: { code: string } | null };

const toBigInt = (value: string | null | undefined) => BigInt(value && /^-?\d+$/.test(value) ? value : value ? value.split(".")[0] || "0" : "0");

/** `key:vN:ruleId` (assessSettlementTax rule identity) as `key vN`. */
function ruleLabel(identity: string) {
  const match = /^(.*):v(\d+):([^:]+)$/.exec(identity);
  return match ? { name: `${match[1]} v${match[2]}`, ruleId: match[3] } : { name: identity || "—", ruleId: null };
}

const basisNames: Record<string, string> = { STAKE: "Stake", WINNINGS: "Payout", GGR: "Stake minus payout" };
const roundingNames: Record<string, string> = { DOWN_AT_POSTING: "Round down", UP_AT_POSTING: "Round up", HALF_UP_AT_POSTING: "Round to nearest" };
const rateText = (numerator: unknown, denominator: unknown) => { const n = Number(numerator), d = Number(denominator); return d > 0 && Number.isFinite(n) ? `${Number(((n / d) * 100).toFixed(4))}%` : `${numerator}/${denominator}`; };
const ruleText = (rule: { key: string; basis: string | null; rateNumerator: string; rateDenominator: string }) => `${rule.key} · ${rateText(rule.rateNumerator, rule.rateDenominator)} of ${(basisNames[rule.basis || ""] ?? statusText(rule.basis)).toLowerCase()}`;
const ruleOption = (rule: Rule) => ({ label: `${ruleText(rule)}${rule.jurisdiction?.code ? ` · ${rule.jurisdiction.code}` : ""}`, value: rule.id });
const requestRuleMutation = `mutation($jurisdictionId:ID!,$key:String!,$basis:String!,$rateNumerator:String!,$rateDenominator:String!,$roundingRule:String!,$effectiveFrom:String!,$reason:String!){requestTaxRule(jurisdictionId:$jurisdictionId,key:$key,basis:$basis,rateNumerator:$rateNumerator,rateDenominator:$rateDenominator,roundingRule:$roundingRule,effectiveFrom:$effectiveFrom,reason:$reason)}`;
const applyRuleMutation = `mutation($jurisdictionId:ID!,$key:String!,$basis:String!,$rateNumerator:String!,$rateDenominator:String!,$roundingRule:String!,$effectiveFrom:String!,$approvalId:ID!){applyTaxRule(jurisdictionId:$jurisdictionId,key:$key,basis:$basis,rateNumerator:$rateNumerator,rateDenominator:$rateDenominator,roundingRule:$roundingRule,effectiveFrom:$effectiveFrom,approvalId:$approvalId)}`;

/** Server screen: finance tax liability (exact per-currency totals), assessments by status, and settled wagers awaiting assessment. */
export async function TaxScreen({ searchParams }: { searchParams?: PlatformSearchParams } = {}) {
  const params = (await searchParams) ?? {};
  const operator = await getOperatorContext("canManageFinance");
  if (!operator) await notFoundWhenForbidden();
  if (!operator) return <OperatorShell active="Tax" title="Tax"><TenantRequired /></OperatorShell>;
  const tenantId = operator.tenantId;
  const status = allowedParam(params, "status", statusValues);
  const page = pageFrom(params), unassessedPage = pageFrom({ page: params.upage });
  // Current settlement: not a reversal and not reversed (assessSettlementTax rejects anything else).
  const unassessedWhere = { tenantId, reversalOfId: null, from_Settlement_reversalOf: { none: {} }, wager: { is: { tenantId, from_TaxAssessment_wager: { none: { tenantId, status: { not: "REVERSED" } } } } } };
  const listWhere = { tenantId, ...(status ? { status } : {}) };
  let data;
  try {
    const [totals, assessments, assessmentTotal, rules, unassessed, unassessedTotal, jurisdictions, ruleApprovals] = await Promise.all([
      prisma.$queryRaw`
        SELECT status::text AS status, currency,
               CAST(SUM(CAST(NULLIF("amountMinor", '') AS NUMERIC)) AS TEXT) AS "amountMinor",
               COUNT(*)::int AS count
        FROM "TaxAssessment"
        WHERE tenant = ${tenantId}
        GROUP BY status, currency` as Promise<TotalsRow[]>,
      prisma.taxAssessment.findMany({ where: listWhere, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: PLATFORM_PAGE_SIZE, skip: (page - 1) * PLATFORM_PAGE_SIZE, include: { wager: { select: { id: true, player: { select: { subject: true } } } } } }),
      prisma.taxAssessment.count({ where: listWhere }),
      prisma.taxRuleVersion.findMany({ where: { tenantId, status: "ACTIVE" }, orderBy: [{ key: "asc" }, { version: "desc" }], take: 200, include: { jurisdiction: { select: { code: true } } } }) as Promise<Rule[]>,
      prisma.settlement.findMany({ where: unassessedWhere, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: UNASSESSED_PAGE_SIZE, skip: (unassessedPage - 1) * UNASSESSED_PAGE_SIZE, include: { wager: { select: { id: true, currency: true, stakeMinor: true, operatorJurisdiction: { select: { jurisdictionId: true } } } } } }),
      prisma.settlement.count({ where: unassessedWhere }),
      prisma.operatorJurisdiction.findMany({ where: { tenantId }, select: { jurisdiction: { select: { id: true, code: true } } }, take: 100 }),
      prisma.approvalRequest.findMany({ where: { tenantId, action: { startsWith: "TAX_RULE:" }, status: { in: ["PENDING", "APPROVED"] }, consumedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, take: 20 }),
    ]);
    data = { totals, assessments, assessmentTotal, rules, unassessed, unassessedTotal, jurisdictions, ruleApprovals };
  } catch {
    data = null;
  }
  if (!data) return <OperatorShell active="Tax" title="Tax" tenantName={operator.tenantName} tone="alert"><ReadFailed subject="tax assessments" /></OperatorShell>;
  const { totals, assessments, assessmentTotal, rules, unassessed, unassessedTotal, jurisdictions, ruleApprovals } = data;
  const regionOptions = jurisdictions.map((row: any) => row.jurisdiction).filter(Boolean).map((row: any) => ({ label: row.code, value: row.id }));
  const regionName = (id: string) => regionOptions.find((option: { value: string }) => option.value === id)?.label ?? "Region";
  const pendingRules = ruleApprovals.filter((item: any) => item.status === "PENDING"), approvedRules = ruleApprovals.filter((item: any) => item.status === "APPROVED" && item.requestPayload);

  const liability = new Map<string, bigint>();
  const counts = { CALCULATED: 0, POSTED: 0, REVERSED: 0 };
  for (const row of totals) {
    const key = (row.status ?? "") as keyof typeof counts;
    if (key in counts) counts[key] += row.count;
    if (key === "CALCULATED" || key === "POSTED") liability.set(row.currency || "", (liability.get(row.currency || "") ?? 0n) + toBigInt(row.amountMinor));
  }
  const listHref = (next: { status?: string; page?: number; upage?: number }) => hrefWith(basePath, { status: next.status, page: next.page, upage: next.upage && next.upage > 1 ? next.upage : undefined });
  const rulesFor = (settlement: { createdAt: Date; wager: { operatorJurisdiction: { jurisdictionId: string | null } | null } | null }) => rules.filter((rule) =>
    rule.jurisdictionId && rule.jurisdictionId === settlement.wager?.operatorJurisdiction?.jurisdictionId
    && rule.effectiveFrom <= settlement.createdAt && (!rule.effectiveTo || rule.effectiveTo > settlement.createdAt));
  const unassessedPages = Math.max(1, Math.ceil(unassessedTotal / UNASSESSED_PAGE_SIZE));

  return <OperatorShell active="Tax" title="Tax" tenantName={operator.tenantName} tone={unassessedTotal ? "wait" : "ok"} meta={`${unassessedTotal} not yet assessed · ${counts.POSTED} posted · ${counts.CALCULATED} calculated · ${counts.REVERSED} reversed`}>
    <MetricGrid items={[
      { label: "Assessed", value: liability.size ? moneyTotals(liability) : "None", detail: "calculated and posted" },
      { label: "Not yet assessed", value: unassessedTotal, detail: "settled bets", tone: unassessedTotal ? "wait" : "ok" },
      { label: "Reversed", value: counts.REVERSED, detail: `of ${counts.CALCULATED + counts.POSTED + counts.REVERSED}`, tone: counts.REVERSED ? "off" : undefined },
      { label: "Tax rules in force", value: rules.length, detail: rules.length ? undefined : "add one below", tone: rules.length ? "ok" : unassessedTotal ? "alert" : undefined },
    ]} />

    <section aria-labelledby="tax-unassessed" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="tax-unassessed" className="text-sm font-semibold">{unassessedTotal ? <StatusDot tone="wait" /> : null}Not yet assessed<span className="ml-2 tabular-nums text-xs font-normal  text-muted-foreground">{unassessedTotal}</span></h2>
        {unassessedPages > 1 ? <Track label="Not yet assessed pages">
          {unassessedPage > 1 ? <PillLink size="sm" href={listHref({ status, page, upage: unassessedPage - 1 })}>Previous</PillLink> : null}
          <span className="px-2 tabular-nums text-xs  text-muted-foreground">{unassessedPage} / {unassessedPages}</span>
          {unassessedPage < unassessedPages ? <PillLink size="sm" href={listHref({ status, page, upage: unassessedPage + 1 })}>Next</PillLink> : null}
        </Track> : null}
      </div>
      {unassessed.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {unassessed.map((settlement: any) => <MutationForm key={settlement.id} compact
          title={settlement.wagerId ? betReference(settlement.wagerId) : "Settled bet"}
          description={`${statusText(displaySettlementOutcome(settlement.outcome, settlement.wager?.stakeMinor, settlement.payoutMinor))} · ${money(settlement.wager?.stakeMinor, settlement.wager?.currency)} stake · ${money(settlement.payoutMinor, settlement.wager?.currency)} paid · settled ${dateTime(settlement.createdAt)}`}
          mutation={assessMutation}
          fields={[
            { name: "settlementId", label: "Settlement", type: "hidden", defaultValue: settlement.id },
            { name: "taxRuleId", label: "Tax rule", type: "select", options: rulesFor(settlement).map(ruleOption), emptyOptionsMessage: rules.length ? "No tax rule was in force for this region when the bet settled." : "No tax rule yet. Add one under Tax rules below." },
            { name: "idempotencyKey", label: "Assessment request key", type: "hidden", defaultValue: `tax:${crypto.randomUUID()}` },
          ]}
          submitLabel="Assess tax" successMessage="Tax assessment recorded." />)}
      </div> : <div className="rounded-[4px] border bg-card"><EmptyState title="Every current settlement is assessed" /></div>}
    </section>

    <Track label="Assessment status">
      <PillLink size="sm" variant="flat" href={listHref({})} current={!status}>All</PillLink>
      {statusValues.map((value) => <PillLink key={value} size="sm" variant="flat" href={listHref({ status: value })} current={status === value}>{statusText(value)}</PillLink>)}
    </Track>
    <RecordList title="Assessments" filtered={Boolean(status)}
      columns={["Bet", "Rule", "Taxed amount", "Tax", "Assessed"]}
      rows={assessments.map((item: any) => {
        const rule = ruleLabel(item.ruleVersion);
        return {
          id: item.id,
          status: item.status ?? undefined,
          href: item.wagerId ? `/dashboard/platform/wagers/${item.wagerId}` : undefined,
          cells: [
            <span key="wager"><Mono>{item.wagerId ? betReference(item.wagerId) : "—"}</Mono></span>,
            <span key="rule" className="break-all">{rule.name}</span>,
            <Mono key="basis">{money(item.basisMinor, item.currency)}</Mono>,
            <span key="amount"><Mono className="text-foreground">{money(item.amountMinor, item.currency)}</Mono><span className="block"><StatusBadge value={item.status} /></span></span>,
            dateTime(item.createdAt),
          ],
        };
      })}
      emptyTitle={status ? `No ${status.toLowerCase()} assessments` : "No assessments"}
      tone={status ? statusDotTone(status) : undefined}
      pagination={{ page, pageSize: PLATFORM_PAGE_SIZE, total: assessmentTotal, hrefForPage: (next) => listHref({ status, page: next, upage: unassessedPage }) }} />

    <section aria-labelledby="tax-rules" className="min-w-0 space-y-3">
      <h2 id="tax-rules" className="text-sm font-semibold">Tax rules</h2>
      <RecordList title="In force" columns={["Rule", "Region", "Rate", "From"]}
        rows={rules.map((rule) => ({ id: rule.id, cells: [<span key="key">{rule.key}<span className="block text-xs font-normal text-muted-foreground">Version {rule.version}</span></span>, rule.jurisdiction?.code ?? "Not recorded", `${rateText(rule.rateNumerator, rule.rateDenominator)} of ${(basisNames[rule.basis || ""] ?? statusText(rule.basis)).toLowerCase()}`, dateTime(rule.effectiveFrom)] }))}
        emptyTitle="No tax rule yet" emptyDescription="Add one below. A second person approves it before it takes effect." />
      <div className="grid gap-4 xl:grid-cols-2">
        <MutationForm compact title="Add a tax rule" description="A second person approves the rule before it can be switched on. Bets settled before the start time are not taxed under it." mutation={requestRuleMutation} fields={[
          { name: "jurisdictionId", label: "Region", type: "select", options: regionOptions, emptyOptionsMessage: "No region set up yet." },
          { name: "key", label: "Name", placeholder: "Sports wagering tax" },
          { name: "basis", label: "Taxed on", type: "select", options: Object.entries(basisNames).map(([value, label]) => ({ label, value })) },
          { name: "rateNumerator", label: "Rate", defaultValue: "10", help: "With “Out of” 100 this is the percentage. For 19.75%, enter 1975 out of 10000." },
          { name: "rateDenominator", label: "Out of", defaultValue: "100" },
          { name: "roundingRule", label: "Rounding to the cent", type: "select", options: Object.entries(roundingNames).map(([value, label]) => ({ label, value })) },
          { name: "effectiveFrom", label: `Starts (${displayTimeZone()})`, type: "datetime-local" },
          { name: "reason", label: "Reason", type: "textarea", placeholder: "Which law or notice sets this rate" },
        ]} submitLabel="Send for approval" successMessage="Sent for approval. Once approved, switch it on here." />
        <div className="space-y-4">
          {approvedRules.map((item: any) => { const body = item.requestPayload as any; return <MutationForm key={item.id} compact title={`Approved: ${body.key}`} description={`${regionName(body.jurisdictionId)} · ${rateText(body.rateNumerator, body.rateDenominator)} of ${(basisNames[body.basis] ?? statusText(body.basis)).toLowerCase()} · from ${dateTime(body.effectiveFrom)}`} mutation={applyRuleMutation} fields={[
            ...(["jurisdictionId", "key", "basis", "rateNumerator", "rateDenominator", "roundingRule", "effectiveFrom"] as const).map((name) => ({ name, label: name, type: "hidden" as const, defaultValue: String(body[name]) })),
            { name: "approvalId", label: "Approval", type: "hidden" as const, defaultValue: item.id },
          ]} submitLabel="Switch on" successMessage="Tax rule is in force." />; })}
          {pendingRules.length ? <p className="rounded-[4px] border px-4 py-3 text-sm text-muted-foreground">{pendingRules.length === 1 ? "1 tax rule is" : `${pendingRules.length} tax rules are`} waiting for a second person&apos;s approval.</p> : null}
          {!approvedRules.length && !pendingRules.length ? <p className="rounded-[4px] border px-4 py-3 text-sm text-muted-foreground">Approved rules appear here to be switched on.</p> : null}
        </div>
      </div>
    </section>
  </OperatorShell>;
}
