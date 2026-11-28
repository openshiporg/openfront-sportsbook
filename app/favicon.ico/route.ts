import { readFile } from 'node:fs/promises'
import path from 'node:path'

/** Browsers ask for /favicon.ico whatever the page declares; answer with the same mark as /favicon.svg. */
export async function GET() {
  const svg = await readFile(path.join(process.cwd(), 'public', 'favicon.svg'))
  return new Response(new Uint8Array(svg), { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } })
}
