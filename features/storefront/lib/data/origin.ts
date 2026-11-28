import { headers } from 'next/headers'

/** The storefront's public origin: PUBLIC_APP_URL when the deployment sets it, else the host being served. */
export async function storefrontOrigin() {
  const configured = process.env.PUBLIC_APP_URL
  if (configured) { try { return new URL(configured).origin } catch {} }
  const list = await headers()
  const host = list.get('x-forwarded-host') ?? list.get('host') ?? 'localhost'
  return `${list.get('x-forwarded-proto') ?? 'https'}://${host}`
}
