import { displaySettlementOutcome } from '../domain/settlement-outcome'
import { createHash } from 'node:crypto'
import { accountNumber, betReference } from '../domain/references'

/** Staff data exports: a CSV built from the operator's own records for a fixed window. Built on request and again on each download; nothing is stored outside the database. */
export const EXPORT_TYPES = ['AUDIT', 'WAGERS', 'FINANCE', 'CUSTOMERS', 'REGULATORY', 'PRIVACY'] as const
export type ExportType = (typeof EXPORT_TYPES)[number]
export const EXPORT_ROW_LIMIT = 50_000

/** Sensitivity is a property of the data, not a choice on the form. Restricted classes need a second person's approval. */
export const EXPORT_CLASSIFICATION: Record<ExportType, string> = {
  AUDIT: 'INTERNAL', WAGERS: 'CONFIDENTIAL', FINANCE: 'RESTRICTED_FINANCIAL', CUSTOMERS: 'RESTRICTED_PII', REGULATORY: 'RESTRICTED_REGULATORY', PRIVACY: 'RESTRICTED_PII',
}
export const EXPORT_NAMES: Record<ExportType, string> = {
  AUDIT: 'Audit trail', WAGERS: 'Bets', FINANCE: 'Ledger journals', CUSTOMERS: 'Customers', REGULATORY: 'Settled bets', PRIVACY: 'Privacy requests',
}

const cell = (value: unknown) => { const text = value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value); return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text }
const words = (value: unknown) => String(value ?? '').replaceAll('_', ' ').toLowerCase()

export async function buildDataExport(prisma: any, tenantId: string, type: ExportType, from: Date, to: Date) {
  const window = { gte: from, lte: to }
  const currencies: any[] = await prisma.tenantCurrency.findMany({ where: { tenantId }, include: { currency: true }, take: 100 })
  const exponents = new Map<string, number>(currencies.filter(row => row.currency?.code).map(row => [String(row.currency.code), Number(row.currency.exponent ?? 2)]))
  const amount = (minor: unknown, currency: unknown) => {
    const digits = String(minor ?? '').trim(); if (!/^-?\d+$/.test(digits)) return ''
    const exponent = exponents.get(String(currency ?? '')) ?? 2, negative = digits.startsWith('-'), body = digits.replace('-', '').padStart(exponent + 1, '0')
    return `${negative ? '-' : ''}${exponent ? `${body.slice(0, -exponent)}.${body.slice(-exponent)}` : body}`
  }
  const take = EXPORT_ROW_LIMIT + 1
  let header: string[] = [], rows: unknown[][] = []
  if (type === 'AUDIT') {
    const [items, staff] = await Promise.all([prisma.auditEvent.findMany({ where: { tenantId, createdAt: window }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take }), prisma.user.findMany({ where: { tenantId }, select: { id: true, name: true } })])
    const names = new Map<string, string>(staff.map((user: any) => [user.id, user.name || '']))
    header = ['Recorded (UTC)', 'Action', 'Staff member', 'Record type', 'Record id', 'Reason', 'Record hash', 'Previous hash']
    rows = items.map((item: any) => [item.createdAt, item.action, names.get(item.actorId) || (item.actorId ? item.actorId : 'System'), item.targetType, item.targetId, item.reason, item.hash, item.previousHash])
  } else if (type === 'WAGERS' || type === 'REGULATORY') {
    const where = type === 'WAGERS' ? { tenantId, createdAt: window } : { tenantId, from_Settlement_wager: { some: { createdAt: window } } }
    const items = await prisma.wager.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, include: { from_Settlement_wager: { orderBy: { version: 'desc' }, take: 1 } } })
    header = ['Bet', 'Account', 'Placed (UTC)', 'Type', 'State', 'Currency', 'Stake', 'Possible return', 'Outcome', 'Paid', 'Tax', 'Settled (UTC)']
    rows = items.map((item: any) => { const settled = item.from_Settlement_wager[0]; return [betReference(item.id), accountNumber(item.playerId), item.createdAt, words(item.structure), words(item.status), item.currency, amount(item.stakeMinor, item.currency), amount(item.potentialReturnMinor, item.currency), settled ? words(displaySettlementOutcome(settled.outcome, item.stakeMinor, settled.payoutMinor)) : '', settled ? amount(settled.payoutMinor, item.currency) : '', settled ? amount(settled.taxMinor, item.currency) : '', settled?.createdAt ?? ''] })
  } else if (type === 'FINANCE') {
    const items = await prisma.journalEntry.findMany({ where: { tenantId, transaction: { is: { tenantId, effectiveAt: window } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, include: { transaction: true, account: true } })
    header = ['Effective (UTC)', 'Journal', 'Journal type', 'Journal state', 'Ledger account', 'Customer account', 'Side', 'Currency', 'Amount']
    rows = items.map((item: any) => [item.transaction?.effectiveAt, item.transactionId, words(item.transaction?.type), words(item.transaction?.status), words(item.account?.key), item.account?.playerId ? accountNumber(item.account.playerId) : '', words(item.side), item.currency, amount(item.amountMinor, item.currency)])
  } else if (type === 'CUSTOMERS') {
    const items = await prisma.player.findMany({ where: { tenantId, createdAt: window }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, include: { from_CustomerCredential_player: { select: { emailMasked: true }, orderBy: { createdAt: 'asc' }, take: 1 } } })
    header = ['Account', 'Sign-in email (masked)', 'Joined (UTC)', 'Account state', 'Identity check', 'Risk band', 'Language', 'Time zone', 'Marketing allowed']
    rows = items.map((item: any) => [accountNumber(item.id), item.from_CustomerCredential_player[0]?.emailMasked ?? '', item.createdAt, words(item.status), words(item.kycStatus), words(item.riskBand), item.locale, item.timezone, item.marketingAllowed ? 'yes' : 'no'])
  } else {
    const items = await prisma.customerPrivacyRequest.findMany({ where: { tenantId, requestedAt: window }, orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }], take })
    header = ['Account', 'Request', 'State', 'Requested (UTC)', 'Due (UTC)', 'Completed (UTC)', 'Decision']
    rows = items.map((item: any) => [accountNumber(item.playerId), words(item.type), words(item.status), item.requestedAt, item.dueAt, item.completedAt, item.decisionReason])
  }
  if (rows.length > EXPORT_ROW_LIMIT) throw new Error('EXPORT_TOO_LARGE')
  const csv = [header, ...rows].map(line => line.map(cell).join(',')).join('\r\n') + '\r\n'
  return { csv, rowCount: rows.length, contentHash: createHash('sha256').update(csv).digest('hex') }
}
