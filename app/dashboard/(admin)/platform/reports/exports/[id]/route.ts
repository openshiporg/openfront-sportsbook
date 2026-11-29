import { keystoneContext } from "@/features/keystone/context";
import { appendAudit } from "@/features/keystone/mutations/sportsbook";
import { getOperatorContext } from "@/features/platform/lib/operator";
import { buildDataExport, EXPORT_NAMES, type ExportType } from "@/features/sportsbook/operations/data-export";

export const dynamic = "force-dynamic";

/** Download of a ready staff export. The file is rebuilt from the saved window, and every download is written to the audit trail. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const operator = await getOperatorContext("canReadAudit");
  if (!operator) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const prisma = keystoneContext.prisma as any;
  const row = await prisma.dataExport.findFirst({ where: { id, tenantId: operator.tenantId, status: "READY" } });
  if (!row || new Date(row.expiresAt) <= new Date()) return new Response("This export is not available. Request a new one.", { status: 404 });
  const scope = row.scope as { from: string; to: string };
  const built = await buildDataExport(prisma, operator.tenantId, row.type as ExportType, new Date(scope.from), new Date(scope.to));
  await prisma.$transaction((tx: any) => appendAudit(tx, operator.tenantId, operator.userId, "export.downloaded", "DataExport", row.id, row.classification, { rowCount: built.rowCount, contentHash: built.contentHash }));
  const name = `${EXPORT_NAMES[row.type as ExportType].toLowerCase().replaceAll(" ", "-")}-${scope.from.slice(0, 10)}-to-${scope.to.slice(0, 10)}.csv`;
  return new Response(built.csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
}
