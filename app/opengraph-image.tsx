import { ImageResponse } from 'next/og'
import { getStorefrontBrand } from '@/features/storefront/lib/data/brand'

export const dynamic = 'force-dynamic'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const alt = 'Sportsbook'

/** Share image drawn from the operator's brand name, so links to the site carry a picture in chats and feeds. */
export default async function Image() {
  const name = (await getStorefrontBrand().catch(() => null))?.name || 'Sportsbook'
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#1f6b35', color: '#ffffff', padding: 80 }}>
        <div style={{ display: 'flex', fontSize: 34, color: '#d6ecdc', letterSpacing: 2 }}>SPORTSBOOK</div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 112, fontWeight: 700, lineHeight: 1.05 }}>{name}</div>
          <div style={{ display: 'flex', marginTop: 24, fontSize: 40, color: '#e6f2e9' }}>Live and upcoming prices. Bet slip, wallet and safer-play controls.</div>
        </div>
      </div>
    ),
    size,
  )
}
