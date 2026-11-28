import { notFound } from 'next/navigation'
import { StorefrontLayout } from '@/features/storefront/customer/components/StorefrontLayout'
import { RulesScreen } from '@/features/storefront/sportsbook/screens/RulesScreen'
import { storefrontTitle } from '@/features/storefront/lib/data/brand'
import { getStorefrontRules } from '@/features/storefront/lib/data/rules'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  return { title: await storefrontTitle('House rules and terms') }
}

export default async function Page() {
  const rules = await getStorefrontRules()
  if (!rules) notFound()
  return <StorefrontLayout><RulesScreen rules={rules} /></StorefrontLayout>
}
