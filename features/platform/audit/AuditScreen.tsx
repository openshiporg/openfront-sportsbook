import { OperatorShell, TenantRequired } from "../components/OperatorShell";
import { ReadFailed } from "../components/ReadFailed";
import { WorkflowNote } from "../components/WorkflowUI";
import { dateTime, shortId } from "../lib/format";
import { getOperatorContext, notFoundWhenForbidden } from "../lib/operator";
import { pageFrom, PLATFORM_PAGE_SIZE, type PlatformSearchParams } from "../lib/paging";
import { getAuditAnchors, getAuditEvents } from "./actions";
import { AuditPageClient } from "./screens/AuditPageClient";
import { keystoneContext } from "@/features/keystone/context";
import { advanceAuditAnchor } from "@/features/sportsbook/operations/audit-anchor";

/** Server screen: authorizes audit read, loads one page of the trail through GraphQL and checks its hash links. */
export async function AuditScreen({ searchParams }: { searchParams?: PlatformSearchParams } = {}) {
  const page = pageFrom((await searchParams) ?? {});
  const operator = await getOperatorContext("canReadAudit");
  if (!operator) await notFoundWhenForbidden();
  if (!operator) return <OperatorShell active="Audit" eyebrow="Audit evidence" title="Audit trail"><TenantRequired /></OperatorShell>;
  if (!operator.capabilities.canReadAudit) return <OperatorShell active="Audit" eyebrow="Audit evidence" title="Audit trail" tenantName={operator.tenantName}><WorkflowNote title="Audit access denied" tone="warning">No audit-read capability.</WorkflowNote></OperatorShell>;
  // Opening the audit trail seals the current chain head off-database when it moved (idempotent; no worker).
  await advanceAuditAnchor(keystoneContext.prisma, operator.tenantId).catch(() => null);
  const [result, anchorResult] = await Promise.all([getAuditEvents({ page, pageSize: PLATFORM_PAGE_SIZE }), getAuditAnchors({ take: 20 })]);
  if (!result.success) return <OperatorShell active="Audit" eyebrow="Audit evidence" title="Audit trail" tenantName={operator.tenantName}><ReadFailed subject="audit events" /></OperatorShell>;
  const { events, total, operatorEvents, workerEvents } = result.data;
  // Follow each record's explicit previousHash link instead of assuming timestamp order is chain order
  // (several records can share one timestamp). Links leaving the loaded window were looked up before
  // being counted as missing; two records claiming the same predecessor are a fork.
  const loadedHashes = new Set(events.map((event) => event.hash));
  const resolvedOutside = new Set(result.data.resolvedOutside);
  const brokenPointers = events.filter((event) => event.previousHash && !loadedHashes.has(event.previousHash) && !resolvedOutside.has(event.previousHash)).length;
  const successors = new Map<string, number>();
  for (const event of events) successors.set(event.previousHash || "", (successors.get(event.previousHash || "") ?? 0) + 1);
  const forks = [...successors.values()].filter((count) => count > 1).length;
  const chainIssues = brokenPointers + forks;
  const latestAnchored = anchorResult.success ? anchorResult.data.latestAnchored : null;
  const anchors = anchorResult.success ? {
    rows: anchorResult.data.anchors.map((anchor) => ({ id: anchor.id, status: anchor.status || "UNKNOWN", chainHead: shortId(anchor.chainHeadHash || "") || "—", eventCount: anchor.eventCount, anchored: dateTime(anchor.anchoredAt), externalReference: anchor.externalReference || "—" })),
    total: anchorResult.data.total,
    latestAnchoredCount: latestAnchored?.eventCount ?? null,
    latestAnchoredAt: latestAnchored ? dateTime(latestAnchored.anchoredAt) : null,
    sinceLastAnchor: latestAnchored && latestAnchored.eventCount !== null ? Math.max(0, total - latestAnchored.eventCount) : null,
  } : null;
  // Staff read names and plain words; the stored action code and ids stay on the record's own page.
  const staffIds = [...new Set(events.flatMap((event) => [event.actorId, event.targetId]).filter((id): id is string => Boolean(id)))];
  const staff = staffIds.length ? await keystoneContext.prisma.user.findMany({ where: { tenantId: operator.tenantId, id: { in: staffIds } }, select: { id: true, name: true } }) : [];
  const staffNames = new Map<string, string>(staff.map((user: { id: string; name: string | null }) => [user.id, user.name || ""]));
  const actionText = (value: unknown) => { const words = String(value || "").split(".").pop()!.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/\bmfa\b/, "two-step code").replace(/\bkyc\b/, "identity check"); return words ? words[0].toUpperCase() + words.slice(1) : "—"; };
  const targetText = (value: string) => value === "User" ? "Staff member" : value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()).replace(/ ([A-Z])/g, (_m, c) => " " + c.toLowerCase());
  return <OperatorShell active="Audit" eyebrow="Audit evidence" title="Audit trail" tone={chainIssues ? "alert" : "ok"} meta={`${chainIssues ? `${chainIssues} chain issues` : "Chain intact"} · ${total} events · page ${page}`} tenantName={operator.tenantName}>
    <AuditPageClient data={{ rows: events.map((event) => ({ id: event.id, action: actionText(event.action), target: `${event.targetType ? targetText(event.targetType) : "—"}${staffNames.get(event.targetId || "") ? ` · ${staffNames.get(event.targetId || "")}` : event.targetId ? ` · ${shortId(event.targetId)}` : ""}`, actor: `${staffNames.get(event.actorId || "") || (event.actorId ? shortId(event.actorId) : "System")} · ${event.reason || "No reason given"}`, recorded: dateTime(event.createdAt) })), page, pageSize: PLATFORM_PAGE_SIZE, total, operatorEvents, workerEvents, brokenPointers, forks, anchors }} />
  </OperatorShell>;
}
