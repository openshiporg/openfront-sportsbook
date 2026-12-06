import { cache } from 'react'
import { keystoneContext } from '@/features/keystone/context'
import { runWithTenantScope } from '@/features/keystone/tenant-scope'
import { getStorefrontDisplayBrand } from './brand'
import { PUBLIC_EVENT_STATUSES } from '../../../sportsbook/customer/catalog'
import { pastStartScheduledExclusion } from '../../../sportsbook/domain/trading-eligibility'
import { getCustomerCatalog } from '../../../sportsbook/customer/catalog'
import { advanceOperatorClock } from '../../../sportsbook/adapters/catalog-rollover'
import type { CatalogFilters, CatalogResponse } from '../../../sportsbook/customer/contracts'

/**
 * The board's first read, done on the server with the page (the same read as GET /api/sportsbook/catalog), so
 * prices are in the first paint. Any refusal or failure returns null and the board asks the API itself.
 */
export async function loadBoardCatalog(filters: CatalogFilters = {}): Promise<CatalogResponse | null> {
  try {
    await advanceOperatorClock(keystoneContext.prisma)
    return await getCustomerCatalog(keystoneContext.prisma, filters)
  } catch {
    return null
  }
}

/**
 * Route lookups for the storefront's catalog pages: a slug only renders when it names a record the operator has
 * published (same published rules as the catalog read). No operator, or no match, is a 404.
 */
async function tenantId() {
  return (await getStorefrontDisplayBrand())?.tenantId ?? null
}

export const findPublishedCompetition = cache(async function (sportKey: string, competition: string) {
  const tenant = await tenantId()
  if (!tenant) return null
  return runWithTenantScope(tenant, async () => {
    const prisma: any = keystoneContext.prisma
    const match = await prisma.competition.findFirst({
      where: { tenantId: tenant, status: 'ACTIVE', OR: [{ key: competition }, { id: competition }, { name: competition }], sport: { is: { tenantId: tenant, active: true, key: sportKey } } },
      select: { name: true, sport: { select: { name: true } } },
    })
    return match ? { competition: match.name as string, sport: match.sport?.name as string } : null
  })
})

export const findPublishedEvent = cache(async function (eventId: string) {
  const tenant = await tenantId()
  if (!tenant) return null
  return runWithTenantScope(tenant, async () => {
    const prisma: any = keystoneContext.prisma
    const match = await prisma.event.findFirst({
      where: { id: eventId, tenantId: tenant, status: { in: [...PUBLIC_EVENT_STATUSES] }, ...pastStartScheduledExclusion(), competition: { is: { tenantId: tenant, status: 'ACTIVE', sport: { is: { tenantId: tenant, active: true } } } } },
      select: { name: true, competition: { select: { name: true } } },
    })
    return match ? { name: match.name as string, competition: (match.competition?.name ?? null) as string | null } : null
  })
})

/** Published sports with their published competitions and upcoming/live event counts, for the sports index. */
export const listPublishedSports = cache(async function () {
  const tenant = await tenantId()
  if (!tenant) return []
  return runWithTenantScope(tenant, async () => {
    const prisma: any = keystoneContext.prisma
    const sports = await prisma.sport.findMany({
      where: { tenantId: tenant, active: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 100,
      select: { key: true, name: true, from_Competition_sport: { where: { tenantId: tenant, status: 'ACTIVE' }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 100, select: { id: true, key: true, name: true } } },
    })
    const counts = await prisma.event.groupBy({
      by: ['competitionId'],
      where: { tenantId: tenant, status: { in: [...PUBLIC_EVENT_STATUSES] }, ...pastStartScheduledExclusion(), competition: { is: { tenantId: tenant, status: 'ACTIVE', sport: { is: { tenantId: tenant, active: true } } } } },
      _count: { _all: true },
    })
    const eventsByCompetition = new Map<string, number>(counts.map((row: any) => [row.competitionId, row._count._all]))
    return sports.map((sport: any) => {
      const competitions = sport.from_Competition_sport.map((competition: any) => ({ slug: (competition.key || competition.id) as string, name: competition.name as string, events: eventsByCompetition.get(competition.id) ?? 0 }))
      return { key: sport.key as string, name: sport.name as string, events: competitions.reduce((sum: number, item: { events: number }) => sum + item.events, 0), competitions }
    }) as Array<{ key: string; name: string; events: number; competitions: Array<{ slug: string; name: string; events: number }> }>
  })
})

export const findPublishedSport = cache(async function (sportKey: string) {
  const tenant = await tenantId()
  if (!tenant) return null
  return runWithTenantScope(tenant, async () => {
    const prisma: any = keystoneContext.prisma
    const match = await prisma.sport.findFirst({ where: { tenantId: tenant, active: true, key: sportKey }, select: { name: true } })
    return match ? { name: match.name as string } : null
  })
})
