import type { MetadataRoute } from 'next'
import { listPublishedSports } from '@/features/storefront/lib/data/catalog-route'
import { storefrontOrigin } from '@/features/storefront/lib/data/origin'

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await storefrontOrigin()
  const sports = await listPublishedSports().catch(() => [])
  const paths = ['/', '/sports', '/promotions', '/rules', ...sports.flatMap(sport => [`/sports/${encodeURIComponent(sport.key)}`, ...sport.competitions.map(item => `/sports/${encodeURIComponent(sport.key)}/${encodeURIComponent(item.slug)}`)])]
  return paths.map(path => ({ url: `${origin}${path}` }))
}
