import type { MetadataRoute } from 'next'
import { getStorefrontBrand } from '@/features/storefront/lib/data/brand'

export const dynamic = 'force-dynamic'

/** Home-screen install details, named after the operator's own brand (Store Settings). */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const name = (await getStorefrontBrand().catch(() => null))?.name || 'Sportsbook'
  return {
    name,
    short_name: name,
    description: 'Live and upcoming prices, bet slip, wallet and safer-play controls.',
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#1f6b35',
    icons: [
      { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon', sizes: '180x180', type: 'image/png' },
    ],
  }
}
