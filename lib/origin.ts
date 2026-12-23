import 'server-only'
import { headers } from 'next/headers'

/**
 * The origin this request was served on, for absolute URLs in meta tags
 * (og:image above all): they must point at a host that answers, whichever
 * name the page was reached by. The edge sets X-Forwarded-Host and -Proto;
 * anything that doesn't look like a host falls back.
 */
export async function requestOrigin(fallback: string): Promise<URL> {
  const h = await headers()
  const host = (h.get('x-forwarded-host') ?? h.get('host') ?? '').split(',')[0].trim()
  const proto = (h.get('x-forwarded-proto') ?? 'https').split(',')[0].trim()
  if (!/^[a-z0-9.-]{1,253}(:[0-9]{1,5})?$/i.test(host) || !/^https?$/.test(proto)) return new URL(fallback)
  return new URL(`${proto}://${host}`)
}
