import 'server-only'
import { keyword, semantic, type Filters, type Hit } from './db'
import { embed, toVector } from './embed'

/**
 * A search: the query embedded in this process, then two queries on the same
 * table, by meaning (pgvector) and by keyword (full text), for comparison.
 * Answers are cached by normalized query and filters for 10 minutes; queries
 * are never logged or stored.
 */

export const MAX_QUERY = 120
export const DAYS = [1, 7, 30, 90] as const
export const MIN_POINTS = [0, 10, 100] as const

export type SearchResult = {
  q: string
  filters: Filters
  semantic: { hits: Hit[]; ms: number; embedMs: number }
  keyword: { hits: Hit[]; ms: number }
}

export function normalize(q: string): string {
  return q.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY)
}

const cache = new Map<string, { at: number; p: Promise<SearchResult> }>()
const TTL = 10 * 60_000

export function search(q: string, f: Filters): Promise<SearchResult> {
  const key = `${q.toLowerCase()}|${f.days}|${f.minPoints}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.p
  const p = (async () => {
    const t0 = performance.now()
    const [v] = await embed([q])
    const embedMs = Math.round(performance.now() - t0)
    const vector = toVector(v)
    const [s, k] = await Promise.all([semantic(vector, f), keyword(q, f)])
    return { q, filters: f, semantic: { ...s, embedMs }, keyword: k }
  })()
  cache.set(key, { at: Date.now(), p })
  if (cache.size > 500) cache.delete(cache.keys().next().value as string)
  p.catch(() => cache.delete(key))
  return p
}

// ---------- a rate limit per address ----------

const seen = new Map<string, number[]>()
export const PER_MINUTE = 20

/** True when this address may search now (20 a minute). */
export function allow(addr: string): boolean {
  const now = Date.now()
  const recent = (seen.get(addr) ?? []).filter((t) => now - t < 60_000)
  if (recent.length >= PER_MINUTE) {
    seen.set(addr, recent)
    return false
  }
  recent.push(now)
  seen.set(addr, recent)
  if (seen.size > 5000) for (const [k, v] of seen) if (!v.some((t) => now - t < 60_000)) seen.delete(k)
  return true
}

/** The client's address, as the edge appends it to X-Forwarded-For. */
export function clientAddr(req: Request): string {
  const xff = req.headers.get('x-forwarded-for') ?? ''
  const parts = xff.split(',').map((s) => s.trim()).filter(Boolean)
  return parts.at(-1) ?? 'unknown'
}
