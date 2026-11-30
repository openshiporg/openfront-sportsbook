import { ExternalGateNotice, OperatorShell, TenantRequired } from '../components/OperatorShell'
import { accountNumber, betReference } from "@/features/sportsbook/domain/references"
import { ReadFailed } from '../components/ReadFailed'
import { dateTime, statusText } from '../lib/format'
import { searchFrom } from '../lib/graphql'
import { getOperatorContext, notFoundWhenForbidden, platformPrisma as prisma } from '../lib/operator'
import { allowedParam, pageFrom, PLATFORM_PAGE_SIZE, type PlatformSearchParams } from '../lib/paging'
import { getSupportQueue } from './actions'
import { SupportPageClient } from './screens/SupportPageClient'

const caseStatuses = ['OPEN', 'TRIAGED', 'WAITING_CUSTOMER', 'WAITING_OPERATOR', 'RESOLVED', 'CLOSED'] as const
const disputeStatuses = ['OPEN', 'TRIAGED', 'INVESTIGATING', 'PROPOSED_RESOLUTION', 'RESOLVED', 'REJECTED', 'APPEALED'] as const

/**
 * Disputes (a risk list) and dispute-resolution approvals (a roles list) are part of the
 * compliance support workflow, but their Keystone list access doesn't include
 * canManageCompliance, so a GraphQL read would hide them from the operators this
 * screen is for. They stay a bounded, tenant-filtered server-only read here (never a
 * client-callable action) until the backend exposes a compliance-scoped projection.
 */
async function getDisputeRegister(tenantId: string, page: number, status?: string) {
  const where = { tenantId, ...(status ? { status } : {}) }
  const option = { select: { id: true, category: true, resolution: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }
  const [disputes, total, all, open, appeals, reviewable, proposed, approvals] = await Promise.all([
    prisma.dispute.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: PLATFORM_PAGE_SIZE, skip: (page - 1) * PLATFORM_PAGE_SIZE, select: { id: true, category: true, wagerId: true, resolution: true, status: true } }),
    prisma.dispute.count({ where }),
    prisma.dispute.count({ where: { tenantId } }),
    prisma.dispute.count({ where: { tenantId, status: { notIn: ['RESOLVED', 'REJECTED'] } } }),
    prisma.dispute.count({ where: { tenantId, status: 'APPEALED' } }),
    prisma.dispute.findMany({ where: { tenantId, status: { in: ['OPEN', 'TRIAGED', 'INVESTIGATING', 'APPEALED'] } }, ...option }),
    prisma.dispute.findMany({ where: { tenantId, status: 'PROPOSED_RESOLUTION' }, ...option }),
    prisma.approvalRequest.findMany({ where: { tenantId, action: { startsWith: 'DISPUTE_RESOLUTION:' }, status: 'APPROVED', consumedAt: null, expiresAt: { gt: new Date() } }, orderBy: [{ decidedAt: 'desc' }, { id: 'desc' }], take: 100, select: { id: true, action: true } }),
  ])
  return { disputes, total, all, open, appeals, reviewable, proposed, approvals }
}

/** Server screen: authorizes the operator, reads the support queue through GraphQL and hands formatted rows to the client screen. */
export async function SupportScreen({ searchParams }: { searchParams?: PlatformSearchParams } = {}) {
  const params = (await searchParams) ?? {}
  const casePage = pageFrom(params)
  const disputePage = pageFrom({ page: params.dpage })
  const caseStatus = allowedParam(params, 'status', caseStatuses)
  const disputeStatus = allowedParam(params, 'dstatus', disputeStatuses)
  const search = searchFrom(params)
  const operator = await getOperatorContext('canManageCompliance')
  if (!operator) await notFoundWhenForbidden();
  if (!operator) return <OperatorShell active="Support" title="Support & disputes"><TenantRequired /></OperatorShell>
  const [queue, register] = await Promise.all([getSupportQueue({ page: casePage, pageSize: PLATFORM_PAGE_SIZE, search, status: caseStatus }), getDisputeRegister(operator.tenantId, disputePage, disputeStatus)])
  const disputeOption = (item: any) => ({ label: `${statusText(item.category)} · opened ${dateTime(item.createdAt)}`, value: item.id })
  const meta = queue.success ? `${queue.data.openCases} open cases · ${register.open} open disputes · ${register.appeals} appeals` : undefined
  const tone = !queue.success ? 'alert' : queue.data.openCases || register.open ? 'wait' : 'ok'
  return <OperatorShell active="Support" title="Support & disputes" tenantName={operator.tenantName} tone={tone} meta={meta}>
    {queue.success ? <SupportPageClient data={{
      cases: queue.data.cases.map((item) => ({ id: item.id, subject: item.subject || 'Support case', reference: dateTime(item.openedAt), category: item.category || '—', player: item.player ? accountNumber(item.player.id) : 'Restricted', openedAt: dateTime(item.openedAt), slaDueAt: dateTime(item.slaDueAt), status: item.status })),
      casesTotal: queue.data.total, allCases: queue.data.allCases, openCases: queue.data.openCases, customerVisibleEvents: queue.data.customerVisibleEvents, casePage, caseStatus, search,
      disputes: register.disputes.map((item: any) => ({ id: item.id, category: item.category, reference: dateTime(item.openedAt), wager: item.wagerId ? betReference(item.wagerId) : 'No wager', resolution: item.resolution || 'No proposal', status: item.status })),
      disputesTotal: register.total, allDisputes: register.all, openDisputes: register.open, appeals: register.appeals, disputePage, disputeStatus,
      pageSize: PLATFORM_PAGE_SIZE, caseStatuses, disputeStatuses,
      openCaseOptions: queue.data.openCasePicker.map((item) => ({ label: item.subject || 'Support case', value: item.id })),
      reviewableDisputeOptions: register.reviewable.map(disputeOption),
      proposedDisputeOptions: register.proposed.map(disputeOption),
      proposedDisputeWithResolutionOptions: register.proposed.map((item: any) => ({ label: `${statusText(item.category)} · ${item.resolution || 'proposal'}`, value: item.id })),
      approvalOptions: register.approvals.map((item: any) => ({ label: `Approved ${dateTime(item.updatedAt)}`, value: item.id })),
    }} /> : <ReadFailed subject="support cases" />}
    <ExternalGateNotice />
  </OperatorShell>
}
