import { displaySettlementOutcome } from "@/features/sportsbook/domain/settlement-outcome";
import { notFound } from "next/navigation";
import { MutationForm } from "../components/MutationForm";
import { OperatorShell, TenantRequired } from "../components/OperatorShell";
import { Mono, PillLink, Track } from "../components/kit";
import { DetailGrid, RecordList, StatusBadge, statusDotTone, WorkflowNote } from "../components/WorkflowUI";
import { Fragment } from "react";
import { dateTime, jsonText, money, ruleVersionText, statusText } from "../lib/format";
import { getOperatorContext, notFoundWhenForbidden, platformPrisma as prisma } from "../lib/operator";
import { betReference, playerDisplay, playerDisplayInclude } from "@/features/sportsbook/domain/references";
import { projectCashOutState } from "@/features/sportsbook/domain/cashout-economics";

/** "PARLAY:0-1" → "Parlay of legs 1 and 2". */
function combinationText(key: string | null | undefined) {
  const match = /^([A-Z_]+):([\d-]+)$/.exec(String(key || ""));
  if (!match) return key ? statusText(key) : "—";
  const legs = match[2].split("-").map((value) => Number(value) + 1);
  const list = legs.length > 1 ? `${legs.slice(0, -1).join(", ")} and ${legs[legs.length - 1]}` : String(legs[0]);
  return `${structureLabels[match[1]] ?? statusText(match[1])} of leg${legs.length > 1 ? "s" : ""} ${list}`;
}
const structureLabels: Record<string, string> = { STRAIGHT: "Single", PARLAY: "Parlay", SYSTEM: "System", ROUND_ROBIN: "Round robin", TEASER: "Teaser", EACH_WAY: "Each way" };
const structureText = (value: unknown) => structureLabels[String(value || "")] || (value ? statusText(value) : "—");
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const gateLabels: Record<string, string> = { tenant: "Operator active", player: "Player active", kyc: "Identity verified", geo: "Location confirmed", selfExclusion: "Not self-excluded", rg: "Within safer-play limits", responsibleGamingLimit: "Within safer-play limits", affordability: "Affordability", market: "Market open", price: "Price current", priceFreshness: "Price current", funds: "Funds available", riskLimits: "Within risk limits", liability: "Within liability limit", quoteExpiry: "Quote not expired", provenance: "Operator licence and channel" };
const gateLabel = (key: string) => gateLabels[key] || statusText(key.replace(/([a-z])([A-Z])/g, "$1_$2"));
// Acceptance gates in plain words. Single-bet decisions store [{gate,passed,code}]; bet-slip decisions store {gate:true,...,rejected?:code}.
function gateRows(value: unknown): Array<{ label: string; passed: boolean; code?: string }> {
  if (Array.isArray(value)) return value.filter((gate: any) => gate && typeof gate.gate === "string").map((gate: any) => ({ label: gateLabel(gate.gate), passed: Boolean(gate.passed), code: gate.code }));
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  const rows: Array<{ label: string; passed: boolean; code?: string }> = Object.entries(record).filter(([, passed]) => typeof passed === "boolean").map(([key, passed]) => ({ label: gateLabel(key), passed: passed as boolean }));
  if (typeof record.rejected === "string") rows.push({ label: "Rejected", passed: false, code: record.rejected });
  return rows;
}
// Name the exposure row with the market name the customer was quoted (e.g. "Match winner"), not the internal definition.
function exposureMarketName(item: any, legTerms: any[], legs: any[]) {
  const leg = legs.find((entry: any) => entry.marketKey === item.marketId);
  const term = leg ? legTerms.find((entry: any) => Number(entry.legIndex) === Number(leg.legIndex ?? 0)) : undefined;
  return term?.marketName || item.market?.definition?.name || item.market?.definitionKey || "Market";
}

const voidMutation = `mutation VoidWager($wagerId:ID!,$reason:String!){voidWager(wagerId:$wagerId,reason:$reason)}`;
const investigateMutation = `mutation Investigate($wagerId:ID!,$category:String!,$reason:String!){openWagerInvestigation(wagerId:$wagerId,category:$category,reason:$reason)}`;

export async function WagerDetailScreen({ wagerId }: { wagerId: string }) {
  const operator = await getOperatorContext("canManageRisk");
  if (!operator) await notFoundWhenForbidden();
  if (!operator) return <OperatorShell active="Wagers" detail title="Wager"><TenantRequired /></OperatorShell>;
  const wager = await prisma.wager.findFirst({ where: { id: wagerId, tenantId: operator.tenantId }, include: { player: playerDisplayInclude, quote: true, from_WagerLeg_wager: { include: { from_LegGrade_wagerLeg: true } }, from_AcceptanceDecision_wager: { take: 50 }, from_Settlement_wager: { orderBy: { version: "desc" }, take: 50 }, from_Dispute_wager: { orderBy: { createdAt: "desc" }, take: 50 }, from_CashOutAcceptance_wager: { orderBy: { acceptedAt: "asc" }, take: 100 }, from_WagerPart_wager: { orderBy: { partIndex: "asc" } } } });
  if (!wager) notFound();
  // Receipt names and prices come from immutable quote terms and accepted legs/parts, never the
  // current (mutable) catalog or the pre-acceptance quote price.
  const [terms, legTerms] = wager.quoteId ? await Promise.all([
    prisma.customerQuoteTerms.findFirst({ where: { tenantId: operator.tenantId, quoteKey: wager.quoteId } }),
    prisma.customerQuoteLegTerms.findMany({ where: { tenantId: operator.tenantId, quoteKey: wager.quoteId }, take: 500 }),
  ]) : [null, []];
  const legTermsByIndex = new Map(legTerms.map((leg: any) => [Number(leg.legIndex), leg]));
  const acceptedLegs = [...wager.from_WagerLeg_wager].sort((a: any, b: any) => Number(a.legIndex ?? 0) - Number(b.legIndex ?? 0));
  const firstLeg: any = acceptedLegs[0];
  const firstLegTerms: any = firstLeg ? legTermsByIndex.get(Number(firstLeg.legIndex ?? 0)) : undefined;
  const acceptedOdds = wager.from_WagerPart_wager.length === 1 ? wager.from_WagerPart_wager[0].decimalOdds : acceptedLegs.length === 1 ? firstLeg.decimalOdds : null;
  const decision = wager.from_AcceptanceDecision_wager[0];
  const cashOutParts = wager.from_WagerPart_wager;
  const cashOutState = projectCashOutState(wager.stakeMinor, wager.from_CashOutAcceptance_wager, cashOutParts.length ? cashOutParts : undefined);
  const reversedById = new Map(cashOutState.reversals.map(item => [item.reversalOfId, item.id]));
  // Offers and exposure share this screen's risk gate; tax is finance-only and is not read without it.
  const canSeeTax = operator.capabilities.canManageFinance;
  const [offers, exposure, taxAssessments, voidEvent] = await Promise.all([
    prisma.cashOutOffer.findMany({ where: { tenantId: operator.tenantId, wagerId: wager.id }, orderBy: [{ offeredAt: "desc" }, { createdAt: "desc" }], take: 50, include: { from_CashOutAcceptance_offer: { where: { tenantId: operator.tenantId }, select: { id: true, status: true, reversalOfId: true } } } }),
    prisma.wagerExposureAllocation.findMany({ where: { tenantId: operator.tenantId, wagerId: wager.id }, orderBy: { createdAt: "asc" }, take: 100, include: { market: { select: { line: true, definitionKey: true, definition: { select: { name: true } }, event: { select: { name: true } } } } } }),
    canSeeTax ? prisma.taxAssessment.findMany({ where: { tenantId: operator.tenantId, wagerId: wager.id }, orderBy: { createdAt: "desc" }, take: 50 }) : Promise.resolve([]),
    wager.status === "VOID" ? prisma.auditEvent.findFirst({ where: { tenantId: operator.tenantId, action: "wager.voided", targetType: "Wager", targetId: wager.id }, orderBy: { createdAt: "desc" }, select: { reason: true, createdAt: true } }) : Promise.resolve(null),
  ]);
  const offerAcceptance = (offer: any) => { const accepted = offer.from_CashOutAcceptance_offer.find((item: any) => !item.reversalOfId); return accepted ? (reversedById.has(accepted.id) ? "Accepted · reversed" : "Accepted") : "Not accepted"; };
  const portion = (numerator: string, denominator: string) => numerator && denominator && denominator !== "0" ? (numerator === denominator ? "Full" : `${numerator}/${denominator}`) : "—";
  const openDisputes = wager.from_Dispute_wager.filter((dispute: any) => ["OPEN", "INVESTIGATING"].includes(String(dispute.status))).length;
  return <OperatorShell active="Wagers" detail title={`Wager ${betReference(wager.id)}`} tone={statusDotTone(wager.status)} meta={`${statusText(wager.status)} · ${structureText(wager.structure || terms?.structure)} · ${plural(acceptedLegs.length, "leg")} · ${plural(openDisputes, "open dispute")}`} tenantName={operator.tenantName}>
    {wager.status === "VOID" ? <WorkflowNote title={`Voided${voidEvent ? ` ${dateTime(voidEvent.createdAt)}` : ""} · stake of ${money(wager.stakeMinor, wager.currency)} returned to the wallet`} tone="warning">{voidEvent?.reason ? <p className="mt-1">Reason: {voidEvent.reason}</p> : null}</WorkflowNote> : null}
    {decision && !decision.accepted ? <WorkflowNote title={`Rejected · ${decision.rejectionCode || "REJECTED"}`} tone="warning" /> : null}
    <DetailGrid items={[
      { label: "Status", value: <StatusBadge value={wager.status} /> },
      { label: "Player", value: <span className="break-all">{playerDisplay(wager.player, wager.playerId).primary}<span className="block text-xs text-muted-foreground">{playerDisplay(wager.player, wager.playerId).account}</span></span> },
      { label: "Stake", value: <Mono>{money(wager.stakeMinor, wager.currency)}</Mono> },
      { label: "Accepted odds", value: <Mono>{acceptedOdds || (acceptedLegs.length ? "per leg" : "—")}</Mono> },
      { label: "Potential return", value: <Mono>{money(wager.potentialReturnMinor, wager.currency)}</Mono> },
      { label: "Quoted odds", value: <Mono>{terms?.decimalOdds || "—"}</Mono> },
      { label: "Stake after net cash-outs", value: <Mono>{money(cashOutState.remainingStakeMinor, wager.currency)}</Mono> },
      { label: "Net cash-out", value: <Mono>{money(cashOutState.acceptedAmountMinor, wager.currency)} · {Number(cashOutState.closedMillionths) / 10_000}%</Mono> },
      { label: "Structure", value: <span>{structureText(wager.structure || terms?.structure)} · {plural(acceptedLegs.length, "leg")}{wager.from_WagerPart_wager.length > 1 ? ` · ${plural(wager.from_WagerPart_wager.length, "bet")}` : ""}</span> },
      { label: "Event (as quoted)", value: firstLegTerms?.eventName || terms?.eventName || "Terms snapshot unavailable" },
      { label: "Selection (as quoted)", value: firstLegTerms ? `${firstLegTerms.marketName} · ${firstLegTerms.selectionName}` : terms ? `${terms.marketName} · ${terms.selectionName}` : firstLeg?.selectionKey || "Terms snapshot unavailable" },
      { label: "Accepted", value: dateTime(wager.acceptedAt) },
      { label: "Created", value: dateTime(wager.createdAt) },
      { label: "Price record", value: firstLeg?.snapshotId ? "Kept with the bet" : "Unavailable" },
      { label: "Policy", value: <Mono className="break-all">{ruleVersionText(firstLeg?.ruleVersion || wager.quote?.policyVersion)}</Mono> },
      { label: "Terms", value: wager.termsHash ? "Sealed at placement" : "Not sealed" },
    ]} />
    <RecordList title="Legs" columns={["Leg", "Selection (as quoted)", "Odds / line", "Price record"]} rows={acceptedLegs.map((leg: any) => { const legTerm: any = legTermsByIndex.get(Number(leg.legIndex ?? 0)); return { id: leg.id, cells: [<span key="leg"><Mono>#{Number(leg.legIndex ?? 0) + 1}</Mono>{leg.live ? " · live" : ""}</span>, legTerm ? `${legTerm.eventName} · ${legTerm.marketName} · ${legTerm.selectionName}` : <Mono key="keys" className="break-all text-xs">{leg.eventKey} · {leg.marketKey} · {leg.selectionKey}</Mono>, <span key="odds"><Mono className="font-semibold text-foreground">{leg.decimalOdds}</Mono>{leg.line ? <Mono> · line {leg.line}</Mono> : null}{legTerm && legTerm.decimalOdds !== leg.decimalOdds ? <Mono className="block text-xs">quoted {legTerm.decimalOdds}</Mono> : null}</span>, <span key="snapshot" className="text-xs">{leg.snapshotId ? "Kept" : "—"}</span>] }; })} emptyTitle="No accepted legs" />
    {wager.from_WagerPart_wager.length ? <RecordList title="Parts" columns={["Part", "Combination", "Stake / odds", "Potential return"]} rows={wager.from_WagerPart_wager.map((part: any) => ({ id: part.id, status: part.status ?? undefined, cells: [<span key="part"><Mono>#{part.partIndex + 1}</Mono> · {statusText(part.status)}</span>, <span key="key">{combinationText(part.combinationKey)}</span>, <Mono key="stake">{money(part.stakeMinor, wager.currency)} @ {part.decimalOdds}</Mono>, <Mono key="return">{money(part.potentialReturnMinor, wager.currency)}</Mono>] }))} emptyTitle="No parts" /> : null}
    <RecordList title="Investigations" tone={openDisputes ? "wait" : undefined} columns={["Opened", "Category", "Resolution", "State"]} rows={wager.from_Dispute_wager.map((dispute: any) => ({ id: dispute.id, status: dispute.status ?? undefined, cells: [<Mono key="ref" className="text-xs">{dateTime(dispute.createdAt)}</Mono>, statusText(dispute.category), dispute.resolution || "No resolution", statusText(dispute.status)] }))} emptyTitle="No investigation" />
    {["ACCEPTED", "OPEN"].includes(String(wager.status)) && !wager.bonusAwardId && wager.from_Settlement_wager.length === 0 ? <MutationForm title="Void wager and return stake" description={`Returns ${money(wager.stakeMinor, wager.currency)} to the player's wallet`} mutation={voidMutation} fields={[{ name: "wagerId", label: "Wager", type: "hidden", defaultValue: wager.id }, { name: "reason", label: "Reason", type: "textarea", placeholder: "Why this wager is being voided." }]} submitLabel="Void wager" successMessage="Wager voided. The stake is back in the player's wallet." disabledReason={operator.capabilities.canManageRisk ? undefined : "Risk permission required."} requireReview /> : null}
    <MutationForm title="Open investigation" mutation={investigateMutation} fields={[{ name: "wagerId", label: "Wager", type: "hidden", defaultValue: wager.id }, { name: "category", label: "Category", type: "select", options: [{ label: "Terms dispute", value: "TERMS" }, { label: "Acceptance decision", value: "ACCEPTANCE" }, { label: "Settlement", value: "SETTLEMENT" }, { label: "Integrity review", value: "INTEGRITY" }] }, { name: "reason", label: "Evidence-based reason", type: "textarea", placeholder: "Describe the discrepancy and evidence to review." }]} submitLabel="Open investigation" successMessage="Investigation opened." disabledReason={operator.capabilities.canManageRisk ? undefined : "Risk permission required."} />
    <section aria-labelledby="wager-acceptance" className="min-w-0 overflow-hidden rounded-[4px] border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"><h2 id="wager-acceptance" className="text-sm font-semibold">Acceptance decision{wager.status === "VOID" ? " (at placement; since voided)" : ""}</h2>{decision ? <StatusBadge value={decision.accepted ? "ACCEPTED" : "REJECTED"} /> : null}</div>
      {decision ? <><ul className="divide-y text-sm">{gateRows(decision.gateResults).map((gate, index) => <li key={index} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"><span>{gate.label}</span><StatusBadge value={gate.passed ? "PASSED" : gate.code || "FAILED"} /></li>)}</ul><details className="border-t px-4 py-2 text-xs text-muted-foreground"><summary className="inline-flex min-h-11 cursor-pointer items-center md:min-h-0">Full record for auditors</summary><pre className="mt-2 max-h-80 overflow-auto tabular-nums text-foreground">{jsonText(decision.gateResults)}</pre></details></> : <p role="status" className="px-4 py-3 text-sm text-muted-foreground">No decision linked</p>}
    </section>
    <details className="rounded-[4px] border bg-card px-4 py-2 text-xs text-muted-foreground"><summary className="inline-flex min-h-11 cursor-pointer items-center md:min-h-0">Proof for auditors</summary><dl className="mt-2 grid gap-1 pb-2"><dt>Terms hash</dt><dd><code className="break-all tabular-nums text-foreground">{wager.termsHash || "—"}</code></dd>{acceptedLegs.map((leg: any) => <Fragment key={leg.id}><dt>Leg {Number(leg.legIndex ?? 0) + 1} price record</dt><dd><code className="break-all tabular-nums text-foreground">{leg.snapshotId || "—"}</code></dd></Fragment>)}</dl></details>
    <RecordList title="Settlement versions" columns={["Version", "Outcome", "Payout", "Created"]} rows={wager.from_Settlement_wager.map((settlement: any) => ({ id: settlement.id, cells: [<Mono key="v">v{settlement.version}</Mono>, statusText(displaySettlementOutcome(settlement.outcome, wager.stakeMinor, settlement.payoutMinor)), <Mono key="payout">{money(settlement.payoutMinor, wager.currency)}</Mono>, dateTime(settlement.createdAt)] }))} emptyTitle="Not settled" />
    <RecordList title="Cash-out offers" columns={["Offer", "Amount", "Portion / fee", "Offered", "Acceptance"]} rows={offers.map((offer: any) => ({ id: offer.id, status: offer.status ?? undefined, cells: [<span key="offer">{statusText(offer.status)}</span>, <Mono key="amount" className="text-foreground">{money(offer.amountMinor, offer.currency || wager.currency)}</Mono>, <Mono key="portion">{portion(offer.portionNumerator, offer.portionDenominator)} · fee {money(offer.feeMinor || "0", offer.currency || wager.currency)}</Mono>, <span key="offered">{dateTime(offer.offeredAt || offer.createdAt)}{offer.expiresAt ? <span className="block text-xs">expires {dateTime(offer.expiresAt)}</span> : null}</span>, offerAcceptance(offer)] }))} emptyTitle="No cash-out offers" />
    <RecordList title="Exposure" columns={["Market", "Stake", "Liability", "Remaining stake / liability"]} rows={exposure.map((item: any) => ({ id: item.id, status: item.status ?? undefined, cells: [<span key="market">{exposureMarketName(item, legTerms, acceptedLegs)}{item.market?.line ? <Mono> · {item.market.line}</Mono> : null}<span className="block text-xs font-normal text-muted-foreground">{item.market?.event?.name ? `${item.market.event.name} · ` : ""}{statusText(item.status)}</span></span>, <Mono key="stake">{money(item.stakeMinor, wager.currency)}</Mono>, <Mono key="liability">{money(item.liabilityMinor, wager.currency)}</Mono>, <Mono key="remaining">{money(item.remainingStakeMinor, wager.currency)} / {money(item.remainingLiabilityMinor, wager.currency)}</Mono>] }))} emptyTitle="No exposure allocated" />
    {canSeeTax ? <RecordList title="Tax" columns={["Rule version", "Basis", "Amount", "Assessed"]} rows={taxAssessments.map((item: any) => { const identity = /^(.*):v(\d+):[^:]+$/.exec(item.ruleVersion || ""); return { id: item.id, status: item.status ?? undefined, cells: [<span key="rule" className="break-all">{identity ? `${identity[1]} v${identity[2]}` : item.ruleVersion || "—"} · {statusText(item.status)}</span>, <Mono key="basis">{money(item.basisMinor, item.currency || wager.currency)}</Mono>, <Mono key="amount" className="text-foreground">{money(item.amountMinor, item.currency || wager.currency)}</Mono>, dateTime(item.createdAt)] }; })} emptyTitle="Not assessed" emptyAction={<Track><PillLink size="sm" href="/dashboard/platform/finance/tax">Open Tax</PillLink></Track>} /> : null}
    <RecordList title="Cash-outs" columns={["Record", "Amount", "Effect", "Created"]} rows={wager.from_CashOutAcceptance_wager.map((item: any) => ({ id: item.id, cells: [<span key="record">{item.reversalOfId ? "Reversal" : "Acceptance"}</span>, <Mono key="amount">{money(item.amountMinor, item.currency || wager.currency)}</Mono>, item.reversalOfId ? "Reversal posted" : reversedById.has(item.id) ? "Reversed" : "Effective", dateTime(item.acceptedAt)] }))} emptyTitle="No cash-outs" />
  </OperatorShell>;
}
