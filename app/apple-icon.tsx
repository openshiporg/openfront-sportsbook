import { ImageResponse } from 'next/og'
import { getStorefrontBrand } from '@/features/storefront/lib/data/brand'

export const dynamic = 'force-dynamic'
export const size = { width: 180, height: 180 }
export const contentType = 'image/png'

/** Home-screen icon: the first letter of the operator's brand name. */
export default async function Icon() {
  const name = (await getStorefrontBrand().catch(() => null))?.name || 'Sportsbook'
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1f6b35', color: '#ffffff', fontSize: 110, fontWeight: 700 }}>{name.slice(0, 1).toUpperCase()}</div>
    ),
    size,
  )
}
