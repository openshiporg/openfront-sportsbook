import type { MutationField } from "../components/MutationForm";
import { platformPrisma as prisma } from "./operator";

export type OpenApproval = { id: string; action: string; status: string | null; requestPayload: any; expiresAt: Date | null };

/**
 * Requests a second person has approved (ready to switch on) or has not decided yet, for the given kinds of change.
 * Used, expired and refused requests are left out, so staff never pick a request by its id.
 */
export async function openApprovals(tenantId: string, kinds: string[]): Promise<{ approved: OpenApproval[]; pending: OpenApproval[] }> {
  const rows = (await prisma.approvalRequest.findMany({
    where: { tenantId, OR: kinds.map((kind) => ({ action: { startsWith: `${kind}:` } })), status: { in: ["PENDING", "APPROVED"] }, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    take: 60,
  })) as OpenApproval[];
  return { approved: rows.filter((row) => row.status === "APPROVED"), pending: rows.filter((row) => row.status === "PENDING") };
}

export const ofKind = (rows: OpenApproval[], kind: string) => rows.filter((row) => row.action.startsWith(`${kind}:`));

/**
 * The approved values, sent back unchanged when staff switch the change on. The server compares them with what was
 * approved, so nothing is retyped: whole numbers and yes/no values keep their type, lists and objects go as JSON.
 */
export function approvedFields(approval: OpenApproval, names: string[]): MutationField[] {
  const body = approval.requestPayload ?? {};
  return [
    ...names.map((name): MutationField => {
      const value = body[name];
      if (typeof value === "boolean") return { name, label: name, type: "hidden", transform: "boolean", defaultValue: String(value) };
      if (typeof value === "number") return { name, label: name, type: "hidden", transform: "int", defaultValue: String(value) };
      if (value && typeof value === "object") return { name, label: name, type: "hidden", defaultValue: JSON.stringify(value) };
      return { name, label: name, type: "hidden", defaultValue: String(value ?? "") };
    }),
    { name: "approvalId", label: "Approval", type: "hidden", defaultValue: approval.id },
  ];
}

export const waitingText = (count: number, what: string) => `${count} ${what}${count === 1 ? " is" : "s are"} waiting for a second person's approval`;
