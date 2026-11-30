import Link from "next/link";
import { notFound } from "next/navigation";
import { Mono } from "../components/kit";
import { OperatorShell, TenantRequired } from "../components/OperatorShell";
import { DetailGrid, WorkflowNote } from "../components/WorkflowUI";
import { dateTime } from "../lib/format";
import { auditActionText, auditActorText, auditTargetHref, auditTargetReference, auditTargetType, auditReasonText } from "../lib/audit-words";
import { platformPrisma as prisma } from "../lib/operator";
import { getOperatorContext } from "../lib/operator";
import { ReadFailed } from "../components/ReadFailed";
import { getAuditEvent } from "./actions";

export async function AuditDetailScreen({ auditId }: { auditId: string }) {
  const operator = await getOperatorContext("canReadAudit");
  if (!operator) return <OperatorShell active="Audit" detail eyebrow="Audit detail" title="Audit event"><TenantRequired /></OperatorShell>;
  if (!operator.capabilities.canReadAudit) return <OperatorShell active="Audit" detail eyebrow="Audit detail" title="Audit event" tenantName={operator.tenantName}><WorkflowNote title="Audit access denied" tone="warning">No audit-read capability.</WorkflowNote></OperatorShell>;
  const result = await getAuditEvent(auditId);
  if (!result.success) return <OperatorShell active="Audit" detail eyebrow="Audit detail" title="Audit event" tenantName={operator.tenantName}><ReadFailed subject="this audit event" /></OperatorShell>;
  const { event, previous, next } = result.data;
  if (!event) notFound();
  const previousMissing = Boolean(event.previousHash) && !previous;
  const [staff, player] = await Promise.all([
    prisma.user.findMany({ where: { tenantId: operator.tenantId, id: { in: [event.actorId, event.targetId].filter(Boolean) as string[] } }, select: { id: true, name: true } }),
    event.actorId ? prisma.player.findFirst({ where: { tenantId: operator.tenantId, id: event.actorId }, select: { id: true } }) : null,
  ]);
  const staffNames = new Map<string, string>(staff.map((user: { id: string; name: string | null }) => [user.id, user.name || ""]));
  const targetHref = auditTargetHref(event.targetType, event.targetId);
  const targetRef = auditTargetReference(event.targetType, event.targetId, staffNames);
  const link = "inline-flex min-h-11 items-center underline-offset-4 hover:underline md:min-h-0";
  const hash = (value: string | null | undefined, fallback: string) => <code className="break-all tabular-nums text-xs">{value || fallback}</code>;
  return <OperatorShell active="Audit" detail eyebrow="Audit detail" title={auditActionText(event.action)} tone={previousMissing ? "alert" : "ok"} meta={`${dateTime(event.createdAt)} · ${previousMissing ? "predecessor missing" : event.previousHash ? "predecessor linked" : "genesis"}`} tenantName={operator.tenantName}>
    {previousMissing ? <WorkflowNote title="Chain gap found" tone="warning">Previous hash not found.</WorkflowNote> : null}
    <DetailGrid items={[
      { label: "What happened", value: auditActionText(event.action) },
      { label: "Who", value: auditActorText(event.actorId, staffNames, new Set(player ? [player.id] : [])) },
      { label: "When", value: <Mono>{dateTime(event.createdAt)}</Mono> },
      { label: "Record", value: targetHref ? <Link href={targetHref} className={link}>{[auditTargetType(event.targetType), targetRef].filter(Boolean).join(" · ") || "Open record"}</Link> : [auditTargetType(event.targetType), targetRef].filter(Boolean).join(" · ") },
      { label: "Reason", value: auditReasonText(event.reason) },
      { label: "Chain", value: <span className="flex flex-wrap gap-x-4">{event.previousHash ? (previous ? <Link href={`/dashboard/platform/audit/${previous.id}`} className={link}>Previous record</Link> : "Previous record not found") : "First record"}{next ? <Link href={`/dashboard/platform/audit/${next.id}`} className={link}>Next record</Link> : null}</span> },
    ]} />
    <details className="group rounded-[4px] border bg-card px-4 py-2" aria-labelledby="audit-proof">
      <summary id="audit-proof" className="inline-flex min-h-11 cursor-pointer items-center text-xs text-muted-foreground md:min-h-0">Proof for auditors</summary>
      <p className="mt-1 text-xs text-muted-foreground">The stored code, ids and hashes that tie this record into the tamper-evident chain.</p>
      <DetailGrid items={[
        { label: "Stored action", value: <Mono className="break-all">{event.action}</Mono> },
        { label: "Target", value: <Mono className="break-all">{event.targetType} {event.targetId}</Mono> },
        { label: "Event hash", value: hash(event.hash, "—") },
        { label: "Previous hash", value: hash(event.previousHash, "First record") },
        { label: "Payload hash", value: hash(event.payloadHash, "—") },
        { label: "Audit ID", value: <Mono className="break-all">{event.id}</Mono> },
      ]} />
    </details>
  </OperatorShell>;
}
