import type { MetadataRoute } from 'next'
import { storefrontOrigin } from '@/features/storefront/lib/data/origin'

export const dynamic = 'force-dynamic'

export default async function robots(): Promise<MetadataRoute.Robots> {
  return { rules: [{ userAgent: '*', allow: '/', disallow: ['/dashboard', '/account', '/api', '/betslip'] }], sitemap: `${await storefrontOrigin()}/sitemap.xml` }
}
