import { MutationForm } from '../components/MutationForm'
import { OperatorShell, TenantRequired } from '../components/OperatorShell'
import { MetricGrid, RecordList, StatusBadge, statusDotTone } from '../components/WorkflowUI'
import { Mono, type Tone } from '../components/kit'
import { dateTime, displayTimeZone, shortId, statusText } from '../lib/format'
import { getOperatorContext, notFoundWhenForbidden, platformPrisma as prisma } from '../lib/operator'
import { retentionUnsupportedReason } from '../../sportsbook/domain/retention'
import { EXPORT_CLASSIFICATION, EXPORT_NAMES, EXPORT_TYPES, type ExportType } from '../../sportsbook/operations/data-export'


const reportMutation = `mutation Report($type:String!,$periodStart:String!,$periodEnd:String!){generateComplianceReport(type:$type,periodStart:$periodStart,periodEnd:$periodEnd)}`

export async function ReportsScreen() {
  // Compliance reporting/retention and audit-only export are separate duties: either opens the screen, and each
  // action keeps its own server-checked capability.
  const context = await getOperatorContext()
  const operator = context && (context.capabilities.canManageCompliance || context.capabilities.canReadAudit) ? context : null
  if (!operator) await notFoundWhenForbidden();
  if (!operator) return <OperatorShell active="Reports" eyebrow="Regulatory evidence" title="Reports"><TenantRequired /></OperatorShell>
  const complianceOnly = operator.capabilities.canManageCompliance ? undefined : 'Your role lacks compliance capability.'
  const tenantId = operator.tenantId
  const [reports, queued, artifacts, exports, retentionPolicies, retentionRuns, retentionApprovals, exportApprovals] = await Promise.all([
    prisma.complianceReport.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 100 }),
    Promise.resolve(0),
    prisma.reportArtifact.findMany({ where: { tenantId }, orderBy: { generatedAt: 'desc' }, take: 100 }),
    prisma.dataExport.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.retentionPolicyVersion.findMany({ where: { tenantId, status: 'ACTIVE' }, orderBy: { version: 'desc' }, take: 100 }),
    prisma.retentionExecution.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.approvalRequest.findMany({where:{tenantId,action:{startsWith:'RETENTION_EXECUTION:'}},orderBy:{createdAt:'desc'},take:100}),
    prisma.approvalRequest.findMany({where:{tenantId,action:{startsWith:'DATA_EXPORT:'}},orderBy:{createdAt:'desc'},take:100,select:{id:true,status:true}}),
  ])
  // Display order only: generating/pending first, then failed, then neutral and done.
  const toneRank: Record<Tone, number> = { wait: 0, live: 0, alert: 1, info: 2, off: 3, ok: 4 }
  const dueFirst = <T,>(rows: T[], status: (row: T) => string | null | undefined) => rows.map((row, index) => ({ row, index })).sort((a, b) => toneRank[statusDotTone(status(a.row))] - toneRank[statusDotTone(status(b.row))] || a.index - b.index).map(({ row }) => row)
  const formNow = new Date()
  const artifactState = (status: string) => status
  const artifactRows = artifacts.map((item: any) => ({ id: `artifact:${item.id}`, status: artifactState(item.status), cells: [<span key="id">{statusText(item.type)}</span>, <Mono key="format">{String(item.format || '')}</Mono>, <Mono key="rows">{String(item.rowCount)}</Mono>, <StatusBadge key="state" value={artifactState(item.status)} />] }))
  const exportName = (item: any) => EXPORT_NAMES[item.type as ExportType] ?? statusText(item.type)
  const exportWindow = (item: any) => item.scope?.from && item.scope?.to ? `${dateTime(item.scope.from)} to ${dateTime(item.scope.to)}` : 'Period not recorded'
  const exportOpen = (item: any) => item.status === 'READY' && new Date(item.expiresAt) > formNow
  const exportRows = exports.map((item: any) => ({ id: `export:${item.id}`, status: item.status, cells: [<span key="id"><span>{exportName(item)}</span><span className="block text-xs font-normal text-muted-foreground">{exportWindow(item)}</span></span>, statusText(item.classification), <Mono key="rows">{String(item.rowCount)}</Mono>, <span key="state" className="flex flex-wrap items-center gap-x-3 gap-y-1"><StatusBadge value={item.status === 'PENDING' ? 'PENDING_APPROVAL' : exportOpen(item) ? 'READY' : item.status === 'READY' ? 'EXPIRED' : item.status} />{exportOpen(item) && operator.capabilities.canReadAudit ? <a className="font-medium underline underline-offset-4" href={`/dashboard/platform/reports/exports/${item.id}`} download>Download CSV</a> : null}</span>] }))
  const approvedExports = exports.filter((item: any) => item.status === 'PENDING' && exportApprovals.some((approval: any) => approval.id === item.approvalRequestId && approval.status === 'APPROVED'))
  const localInput = (value: Date) => { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: displayTimeZone(), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(value); const part = (type: string) => parts.find(entry => entry.type === type)?.value; return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}` }
  const inProgress = reports.filter((report: any) => statusDotTone(report.status) === 'wait').length
  const failedReports = reports.filter((report: any) => statusDotTone(report.status) === 'alert').length
  const awaitingRetention = retentionRuns.filter((item: any) => item.status === 'PENDING_APPROVAL').length
  const unsupportedPolicies = retentionPolicies.filter((item: any) => retentionUnsupportedReason(item))
  const reportsTone: Tone | undefined = failedReports ? 'alert' : inProgress || queued ? 'wait' : undefined
  return <OperatorShell
    active="Reports"
    eyebrow="Records"
    title="Reports, exports & retention"
    tone={failedReports ? 'alert' : inProgress || queued || awaitingRetention ? 'wait' : 'ok'}
    meta={`${reports.length} reports · ${exports.length} exports · ${awaitingRetention} retention runs awaiting approval`}
    tenantName={operator.tenantName}
  >
    <MetricGrid items={[
      { label: 'Reports', value: reports.length, detail: failedReports ? `${failedReports} failed` : inProgress ? `${inProgress} in progress` : undefined, tone: failedReports ? 'alert' : inProgress ? 'wait' : undefined },
      { label: 'Retention', value: retentionRuns.length, detail: `${retentionPolicies.length} policies · ${awaitingRetention} awaiting`, tone: awaitingRetention ? 'wait' : undefined },
      { label: 'Exports', value: exports.length, detail: `${exports.filter(exportOpen).length} ready to download` },
    ]} />
    <RecordList title="Reports" tone={reportsTone} columns={['Report', 'Period', 'Fingerprint', 'State']} rows={dueFirst(reports, (report: any) => report.status).map((report: any) => ({ id: report.id, status: report.status, cells: [<span key="type"><span>{statusText(report.type)}</span><span className="block tabular-nums text-xs font-normal text-muted-foreground">v{report.version}</span></span>, <Mono key="period">{`${dateTime(report.periodStart)} to ${dateTime(report.periodEnd)}`}</Mono>, <code key="artifact" title={report.artifactHash} className="tabular-nums text-xs text-muted-foreground">{String(report.artifactHash || '').slice(0, 8)}</code>, <StatusBadge key="state" value={report.status} />] }))} emptyTitle="No reports" />
    <RecordList title="Retention runs" tone={awaitingRetention ? 'wait' : undefined} columns={['Run', 'Period', 'Counts', 'State']} rows={dueFirst(retentionRuns, (item: any) => item.status).map((item: any) => ({ id: item.id, status: item.status, cells: [<Mono key="id">{shortId(item.id)}</Mono>, <Mono key="window">{`${dateTime(item.windowFrom)} to ${dateTime(item.windowTo)}`}</Mono>, <Mono key="counts">{`${item.candidateCount} found · ${item.heldCount} on legal hold · ${item.deletedCount} removed · ${item.archivedCount ?? 0} anonymised`}</Mono>, <StatusBadge key="state" value={item.status} />] }))} emptyTitle="No retention runs" />
    <RecordList title="Exports" columns={['Export', 'Sensitivity', 'Rows', 'State']} rows={dueFirst([...exportRows, ...artifactRows], (row) => row.status)} emptyTitle="No exports yet" emptyDescription="Request one below." />
    <section className="space-y-3">
      <h2 className="text-sm font-semibold">New report</h2>
      <MutationForm disabledReason={complianceOnly} title="Record a report" description="Saves the period with its count of bets, payments and audit events, fingerprinted so later changes show." mutation={reportMutation} fields={[{ name: 'type', label: 'Report type', type: 'select', options: ['WAGER_ACTIVITY', 'CUSTOMER_FUNDS', 'INTEGRITY_MONITORING', 'RESPONSIBLE_GAMING'].map(value => ({ label: statusText(value), value })) }, { name: 'periodStart', label: `Period start (${displayTimeZone()})`, type: 'datetime-local' }, { name: 'periodEnd', label: `Period end (${displayTimeZone()})`, type: 'datetime-local',  }]} submitLabel="Record report" successMessage="Report recorded." />
    </section>
    <section className="space-y-3">
      <h2 className="text-sm font-semibold">Exports</h2>
      <div className="grid gap-4 xl:grid-cols-2">
        <MutationForm compact title="Request data export" description="A CSV file of your own records. Bets and the audit trail are ready at once; customer, ledger and settled-bet files need a second person's approval first." mutation={`mutation($type:String!,$scope:String!){requestDataExport(type:$type,classification:"",scope:$scope,expiresAt:"")}`} fields={[{ name: 'type', label: 'What to export', type: 'select', options: EXPORT_TYPES.map(value => ({ label: `${EXPORT_NAMES[value]}${EXPORT_CLASSIFICATION[value].startsWith('RESTRICTED_') ? ' (needs approval)' : ''}`, value })) }, { name: 'from', jsonPath: 'scope.from', label: `From (${displayTimeZone()})`, type: 'datetime-local', defaultValue: localInput(new Date(formNow.getTime() - 30 * 86_400_000)) }, { name: 'to', jsonPath: 'scope.to', label: `To (${displayTimeZone()})`, type: 'datetime-local', defaultValue: localInput(formNow) }]} submitLabel="Request export" successMessage="Export requested. It is in the Exports list above." disabledReason={operator.capabilities.canReadAudit ? undefined : 'Your role cannot export data.'} />
        <div className="space-y-4">{approvedExports.length ? approvedExports.map((item: any) => <MutationForm key={item.id} compact title={`Build approved export: ${exportName(item)}`} description={exportWindow(item)} mutation={`mutation($exportId:ID!,$approvalId:ID!){applyApprovedDataExport(exportId:$exportId,approvalId:$approvalId)}`} fields={[{ name: 'exportId', label: 'Export', type: 'hidden', defaultValue: item.id }, { name: 'approvalId', label: 'Approval', type: 'hidden', defaultValue: item.approvalRequestId }]} submitLabel="Build file" successMessage="File ready. Download it from the Exports list above." disabledReason={operator.capabilities.canReadAudit ? undefined : 'Your role cannot export data.'} />) : <p className="rounded-[4px] border px-4 py-3 text-sm text-muted-foreground">Exports that need approval appear here once a second person has approved them.</p>}</div>
      </div>
    </section>
    <section className="space-y-3">
      <h2 className="text-sm font-semibold">Retention</h2>
      <div className="grid gap-4 xl:grid-cols-3">
        <MutationForm compact disabledReason={complianceOnly} title="Preview a retention run" description={unsupportedPolicies.length ? `Kept, never removed: ${unsupportedPolicies.map((item: any) => statusText(item.recordClass).toLowerCase()).join(', ')} records.` : "Counts what a run would remove. Nothing is removed."} mutation={`mutation($policyId:ID!,$windowFrom:String!,$windowTo:String!){runRetentionDryRun(policyId:$policyId,windowFrom:$windowFrom,windowTo:$windowTo)}`} fields={[{ name: 'policyId', label: 'Active policy', type: 'select', options: retentionPolicies.filter((item: any) => !retentionUnsupportedReason(item)).map((item: any) => ({ label: `${statusText(item.recordClass)} v${item.version} · ${statusText(item.deletionMode).toLowerCase()} after ${item.retentionDays} days`, value: item.id })) }, { name: 'windowFrom', label: `From (${displayTimeZone()})`, type: 'datetime-local', defaultValue: '2020-01-01T00:00' }, { name: 'windowTo', label: `To (${displayTimeZone()})`, type: 'datetime-local', defaultValue: localInput(new Date(formNow.getTime() - 31 * 86_400_000)) }]} submitLabel="Preview" successMessage="Preview saved. See Retention runs above." />
        <MutationForm compact disabledReason={complianceOnly} title="Request a retention run" mutation={`mutation($executionId:ID!,$reason:String!){requestRetentionExecution(executionId:$executionId,reason:$reason)}`} fields={[{ name: 'executionId', label: 'Preview', type: 'select', options: retentionRuns.filter((item: any) => item.status === 'DRY_RUN').map((item: any) => ({ label: `${shortId(item.id)} · ${item.candidateCount} found`, value: item.id })) }, { name: 'reason', label: 'Reason', placeholder: 'Why these records should be removed now' }]} submitLabel="Request approval" successMessage="Retention approval requested." />
        <MutationForm compact disabledReason={complianceOnly} title="Apply approved retention" mutation={`mutation($executionId:ID!,$approvalId:ID!){applyRetentionExecution(executionId:$executionId,approvalId:$approvalId)}`} fields={[{ name: 'executionId', label: 'Run', type: 'select', options: retentionRuns.filter((item: any) => item.status === 'PENDING_APPROVAL').map((item: any) => ({ label: shortId(item.id), value: item.id })) }, { name: 'approvalId', label: 'Approved request', type: 'select', options: retentionApprovals.filter((item: any) => item.status === 'APPROVED').map((item: any) => ({ label: shortId(item.id), value: item.id })) }]} submitLabel="Run now" successMessage="Retention run completed." />
      </div>
    </section>
  </OperatorShell>
}
