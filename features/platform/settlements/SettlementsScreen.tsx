import { displaySettlementOutcome } from "@/features/sportsbook/domain/settlement-outcome";
import { MutationForm } from "../components/MutationForm";
import { OperatorShell, TenantRequired } from "../components/OperatorShell";
import { betReference } from "../../sportsbook/domain/references";
import { Mono, PillLink, Track } from "../components/kit";
import { MetricGrid, RecordList, StatusBadge, WorkflowNote } from "../components/WorkflowUI";
import { dateTime, money, statusText } from "../lib/format";
import { getOperatorContext, notFoundWhenForbidden, platformPrisma as prisma } from "../lib/operator";
import { domainQuery } from "../lib/domain-query";
import type { FullStraightPlan } from "@/features/sportsbook/settlement/full-straight";
import { STRAIGHT_PLAN_QUERY } from "./settlement-intent";
import { FullStraightSettlementActions } from "./FullStraightSettlementActions";
import { hrefWith, pageFrom, PLATFORM_PAGE_SIZE, type PlatformSearchParams } from "../lib/paging";

/** Plain-language fixes for the settlement refusals an operator can resolve from another desk. */
const blockerCopy: Record<string, string> = {
  SETTLEMENT_TAX_POLICY_REQUIRED: "The house rule this bet was accepted under has no tax setting. Approve a house rule with a tax setting in Configuration, then settle again.",
  ACCEPTED_CURRENCY_EXPONENT_EVIDENCE_REQUIRED: "The house rule this bet was accepted under does not record the currency's decimal places. Approve a house rule that does in Configuration.",
  ONE_APPROVED_RESULT_REQUIRED: "Waiting for an approved result for this event.",
  UNSUPPORTED_FULL_STRAIGHT_CONTRACT: "Bets with more than one leg are settled from the bet's own page. Open it to settle.",
  UNSUPPORTED_FULL_STRAIGHT_STATE_OR_FUNDING: "This bet used a bonus or promotion, or was part cashed out. Open it to settle.",
  SETTLEMENT_PLAN_UNAVAILABLE: "The settlement plan could not be worked out. Open the bet to see why.",
  ACCEPTED_RULE_APPROVAL_REQUIRED: "The house rule this bet was accepted under was not independently approved.",
  EXACT_SELECTION_GRADE_COVERAGE_REQUIRED: "Grade this selection in Grading first.",
  INDEPENDENT_RESULT_EVIDENCE_REQUIRED: "The result needs an independent approval in Results.",
  CANONICAL_SELECTION_RESULT_REQUIRED: "No approved result covers this selection yet.",
};

export async function SettlementsScreen({ searchParams }: { searchParams?: PlatformSearchParams } = {}) {
  const page = pageFrom((await searchParams) ?? {});
  const operator = await getOperatorContext("canManageRisk");
  if (!operator) await notFoundWhenForbidden();
  if (!operator) return <OperatorShell active="Settlement" title="Settlement"><TenantRequired /></OperatorShell>;
  const [candidates, settlements, settlementTotal, approvalRows, cashOuts, runRows] = await Promise.all([
    prisma.wager.findMany({ where: { tenantId: operator.tenantId, status: { in: ["ACCEPTED", "OPEN", "PARTIALLY_CASHED_OUT", "GRADED"] }, from_Settlement_wager: { none: {} } }, orderBy: { acceptedAt: "asc" }, take: 20 }),
    prisma.settlement.findMany({ where: { tenantId: operator.tenantId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: PLATFORM_PAGE_SIZE, skip: (page - 1) * PLATFORM_PAGE_SIZE, include: { wager: true, resultVersion: true } }),
    prisma.settlement.count({ where: { tenantId: operator.tenantId } }),
    prisma.approvalRequest.findMany({ where: { tenantId: operator.tenantId, OR: [{ action: { startsWith: "RESETTLE_WAGER:" } }, { action: { startsWith: "FULL_RESETTLEMENT:" } }, { action: { startsWith: "CASHOUT_CORRECTION:" } }] }, orderBy:{createdAt:'desc'}, take:100 }),
    prisma.cashOutAcceptance.findMany({where:{tenantId:operator.tenantId,status:{in:['ACCEPTED','REVERSED']}},orderBy:{acceptedAt:'desc'},take:100}),
    prisma.settlementRun.findMany({ where: { tenantId: operator.tenantId, resultVersion: { event: { is: { hiddenAt: null } } } }, orderBy: [{ startedAt: "desc" }, { id: "desc" }], take: 25, include: { resultVersion: { select: { version: true, event: { select: { name: true } } } }, from_Settlement_settlementRun: { select: { wager: { select: { id: true, from_WagerLeg_wager: { select: { eventKey: true } } } } }, take: 5 } } }),
  ]);
  // Failed and running runs lead; ties keep newest-first.
  const runRank: Record<string, number> = { FAILED: 0, RUNNING: 1, PENDING: 2 };
  const runs = runRows.map((run: any, index: number) => ({ run, index })).sort((a: any, b: any) => (runRank[a.run.status] ?? 3) - (runRank[b.run.status] ?? 3) || a.index - b.index).map(({ run }: any) => run);
  const failedRuns = runs.filter((run: any) => run.status === "FAILED").length;
  // A multi-leg bet settled from its own page is one staff action over several games. Its run row stores the first
  // result only, so the row names the bet and every game it used, and reads as a staff settle, not a result trigger.
  const multiLegWagers = (run: any) => (run.from_Settlement_settlementRun ?? []).map((item: any) => item.wager).filter((wager: any) => wager && new Set((wager.from_WagerLeg_wager ?? []).map((leg: any) => leg.eventKey)).size > 1);
  const runEventIds = [...new Set(runs.flatMap((run: any) => multiLegWagers(run).flatMap((wager: any) => wager.from_WagerLeg_wager.map((leg: any) => leg.eventKey))))].filter(Boolean) as string[];
  const runEventNames = new Map((runEventIds.length ? await prisma.event.findMany({ where: { tenantId: operator.tenantId, id: { in: runEventIds } }, select: { id: true, name: true } }) : []).map((event: any) => [event.id, event.name || "Unnamed event"]));
  const runLabel = (run: any) => {
    const wagers = multiLegWagers(run);
    if (!wagers.length) return { event: run.resultVersion?.event?.name || "Event unavailable", detail: `result v${run.resultVersion?.version ?? "—"}`, trigger: String(run.triggerType || "—").replaceAll("_", " ").toLowerCase() };
    const games = [...new Set(wagers.flatMap((wager: any) => wager.from_WagerLeg_wager.map((leg: any) => runEventNames.get(leg.eventKey) || "Event unavailable")))];
    return { event: games.join(" + "), detail: `${wagers.map((wager: any) => betReference(wager.id)).join(", ")} · ${games.length} games`, trigger: run.triggerType === "CORRECTION" ? "correction · multi-pick bet" : "staff settle · multi-pick bet" };
  };
  const reversedAcceptanceIds = new Set(cashOuts.flatMap((item: any) => item.status === 'REVERSED' && item.reversalOfId ? [item.reversalOfId] : []));
  const activeCashOuts = cashOuts.filter((item: any) => item.status === 'ACCEPTED' && !reversedAcceptanceIds.has(item.id));
  const readiness = await Promise.all(candidates.map(async (wager: any) => {
    try {
      const response = await domainQuery<{ fullStraightSettlementPlan: string }>(STRAIGHT_PLAN_QUERY, { wagerId: wager.id });
      if (!response.data) throw new Error(response.code);
      const plan = JSON.parse(response.data.fullStraightSettlementPlan) as FullStraightPlan;
      if (plan.state !== "READY" || plan.wagerId !== wager.id || plan.tenantId !== operator.tenantId) throw new Error("SETTLEMENT_PLAN_SCOPE_CHANGED");
      return { wager, plan, reason: null };
    }
    catch (error) { const reason = error instanceof Error ? /^([A-Z][A-Z0-9_:]+)(?:\s|$)/.exec(error.message)?.[1] ?? "SETTLEMENT_PLAN_UNAVAILABLE" : "SETTLEMENT_PLAN_UNAVAILABLE"; return { wager, plan: null, reason }; }
  }));
  const ready = readiness.flatMap(item => item.plan ? [item.plan] : []);
  const combinationCorrections = settlements.filter((item: any) => item.wager?.structure && item.wager.structure !== 'STRAIGHT');
  const pendingApprovals=approvalRows.filter((item:any)=>item.status==='PENDING').length;
  const payoutByCurrency = new Map<string, bigint>();
  let incompletePayout = false;
  for (const settlement of settlements) {
    const currency = settlement.wager?.currency;
    if (!currency || !/^\d+$/.test(settlement.payoutMinor)) { incompletePayout = true; continue; }
    payoutByCurrency.set(currency, (payoutByCurrency.get(currency) || 0n) + BigInt(settlement.payoutMinor));
  }
  const payoutSummary = [...payoutByCurrency].map(([currency, amount]) => money(amount.toString(), currency)).join(" · ") || "No amount evidence";
  const notReady = readiness.filter(item => !item.plan);
  return <OperatorShell active="Settlement" title="Settlement" tone={ready.length || pendingApprovals ? "wait" : "ok"} meta={`${ready.length} ready · ${notReady.length} not ready · ${pendingApprovals} approvals pending`} tenantName={operator.tenantName}>
    <MetricGrid items={[
      { label: "Ready", value: ready.length, detail: "single bets", tone: ready.length ? "wait" : "ok" },
      { label: "Not ready", value: notReady.length, detail: `of ${candidates.length} oldest`, tone: notReady.length ? "alert" : undefined },
      { label: "Resettle approvals", value: pendingApprovals, detail: "pending", tone: pendingApprovals ? "wait" : undefined },
      { label: "Payouts on page", value: payoutSummary, detail: incompletePayout ? "incomplete · not net" : "by currency · not net", tone: incompletePayout ? "alert" : undefined },
    ]} />
    <FullStraightSettlementActions key={`${operator.tenantId}:${operator.userId}`} tenantId={operator.tenantId} actorId={operator.userId} plans={ready} />
    <RecordList title="Not ready" tone={notReady.length ? "alert" : undefined} columns={["Bet", "Type", "Waiting on"]} rows={notReady.map(item => ({ id: item.wager.id, href: `/dashboard/platform/settlements/${item.wager.id}`, cells: [<Mono key="wager" className="font-medium">{betReference(item.wager.id)}</Mono>, statusText(item.wager.structure || "STRAIGHT"), <span key="reason" title={item.reason ?? undefined} className="text-xs">{blockerCopy[item.reason ?? ""] || statusText(item.reason)}</span>] }))} emptyTitle="No blocked candidates" />
    <RecordList title="Ledger" columns={["Wager", "Outcome", "Payout", "Version"]} rows={settlements.map((settlement: any) => ({ id: settlement.id, href: settlement.wagerId ? `/dashboard/platform/settlements/${settlement.wagerId}` : undefined, cells: [<span key="wager"><Mono className="font-medium">{settlement.wagerId ? betReference(settlement.wagerId) : 'Bet'}</Mono></span>, <StatusBadge key="outcome" value={displaySettlementOutcome(settlement.outcome, settlement.wager?.stakeMinor, settlement.payoutMinor)} />, <span key="payout"><Mono className="text-foreground">{money(settlement.payoutMinor, settlement.wager?.currency)}</Mono><span className="block text-xs">{dateTime(settlement.createdAt)}</span></span>, <span key="version"><Mono>v{settlement.version}</Mono> · {settlement.reversalOfId ? "correction" : "original"}</span>] }))} emptyTitle="No settlements" emptyAction={<Track><PillLink size="sm" href="/dashboard/platform/results">Open Results</PillLink></Track>} pagination={{ page, pageSize: PLATFORM_PAGE_SIZE, total: settlementTotal, hrefForPage: (next) => hrefWith("/dashboard/platform/settlements", { page: next }) }} />
    <RecordList title="Runs" tone={failedRuns ? "alert" : undefined} columns={["Event", "Trigger", "Wagers settled", "Started", "Completed"]} rows={runs.map((run: any) => ({ id: run.id, status: run.status ?? undefined, cells: [<span key="event">{runLabel(run).event}<span className="block text-xs font-normal text-muted-foreground"><Mono>{runLabel(run).detail}</Mono> · {String(run.status || "unknown").toLowerCase()}</span>{run.status === "FAILED" && run.errorSummary ? <Mono className="block break-all text-xs font-normal text-red-600 dark:text-red-400">{run.errorSummary}</Mono> : null}</span>, runLabel(run).trigger, <Mono key="counts">{run.wagersSettled ?? 0} / {run.wagersConsidered ?? 0}</Mono>, dateTime(run.startedAt), dateTime(run.completedAt)] }))} emptyTitle="No settlement runs" />
    <section aria-labelledby="settlement-corrections" className="space-y-3">
      <h2 id="settlement-corrections" className="text-sm font-semibold">Corrections</h2>
      {combinationCorrections.length > 0 ? <div className="grid gap-4 xl:grid-cols-2"><MutationForm compact title="Request combination resettlement" description="Parlays and other multi-pick bets" mutation={`mutation($settlementId:ID!,$reason:String!){requestCombinationResettlement(settlementId:$settlementId,reason:$reason)}`} fields={[{name:'settlementId',label:'Settlement',type:'select',options:combinationCorrections.map((item:any)=>({label:`${betReference(item.wagerId)} · settlement v${item.version}`,value:item.id}))},{name:'reason',label:'Correction reason',placeholder:'Why this is needed and what you reviewed'}]} submitLabel="Request correction" successMessage="Combination correction approval requested."/><MutationForm compact title="Apply combination resettlement" mutation={`mutation($settlementId:ID!,$approvalId:ID!,$idempotencyKey:String!){resettleCombinationWager(settlementId:$settlementId,approvalId:$approvalId,idempotencyKey:$idempotencyKey)}`} fields={[{name:'settlementId',label:'Original settlement',type:'select',options:combinationCorrections.map((item:any)=>({label:`${betReference(item.wagerId)} · v${item.version}`,value:item.id}))},{name:'approvalId',label:'Approved request',type:'select',options:approvalRows.filter((item:any)=>item.status==='APPROVED'&&item.action.startsWith('FULL_RESETTLEMENT:')).map((item:any)=>({label:`Approved ${dateTime(item.createdAt)}`,value:item.id}))},{name:'idempotencyKey',label:'Correction reference',defaultValue:'ui:full-resettle:key'}]} submitLabel="Post compensating resettlement" successMessage="Combination settlement corrected with reversal evidence."/></div> : <WorkflowNote title="No combination corrections">FULL STRAIGHT corrections unavailable</WorkflowNote>}
      <div className="grid gap-4 xl:grid-cols-2"><MutationForm compact title="Request cash-out correction" mutation={`mutation($acceptanceId:ID!,$reason:String!){requestCashOutCorrection(acceptanceId:$acceptanceId,reason:$reason)}`} fields={[{name:'acceptanceId',label:'Cash-out acceptance',type:'select',options:activeCashOuts.map((item:any)=>({label:`${betReference(item.wagerId)} · ${money(item.amountMinor,item.currency)}`,value:item.id}))},{name:'reason',label:'Correction reason',placeholder:'Why this is needed and what you reviewed'}]} submitLabel="Request reversal" successMessage="Cash-out correction approval requested."/><MutationForm compact title="Apply cash-out correction" mutation={`mutation($acceptanceId:ID!,$approvalId:ID!,$idempotencyKey:String!){correctCashOut(acceptanceId:$acceptanceId,approvalId:$approvalId,idempotencyKey:$idempotencyKey)}`} fields={[{name:'acceptanceId',label:'Cash-out acceptance',type:'select',options:activeCashOuts.map((item:any)=>({label:`${betReference(item.wagerId)} · ${money(item.amountMinor,item.currency)}`,value:item.id}))},{name:'approvalId',label:'Approved request',type:'select',options:approvalRows.filter((item:any)=>item.status==='APPROVED'&&item.action.startsWith('CASHOUT_CORRECTION:')).map((item:any)=>({label:`Approved ${dateTime(item.createdAt)}`,value:item.id}))},{name:'idempotencyKey',label:'Correction reference',defaultValue:'ui:cashout-correction:key'}]} submitLabel="Post cash-out reversal" successMessage="Cash-out correction posted with compensating evidence."/></div>
    </section>
  </OperatorShell>;
}
