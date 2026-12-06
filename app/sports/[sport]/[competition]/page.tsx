import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { storefrontTitle } from '@/features/storefront/lib/data/brand'
import { SportsbookHome } from '@/features/storefront/sportsbook/screens/SportsbookHome'
import { findPublishedCompetition, loadBoardCatalog } from '@/features/storefront/lib/data/catalog-route'

type Params = { params: Promise<{ sport: string; competition: string }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const value = await params
  const match = await findPublishedCompetition(value.sport, decodeURIComponent(value.competition))
  return { title: await storefrontTitle(match ? `${match.competition} · ${match.sport}` : 'Not found') }
}

export default async function Page({ params }: Params) {
  const value = await params
  const match = await findPublishedCompetition(value.sport, decodeURIComponent(value.competition))
  if (!match) notFound()
  // The board filters by the competition's display name; the URL carries its key.
  return <SportsbookHome initialCatalog={await loadBoardCatalog({ sport: value.sport, competition: match.competition })} initialSport={value.sport} initialCompetition={match.competition} />
}
