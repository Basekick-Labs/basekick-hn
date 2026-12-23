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
  /** Answered from the 10-minute cache: the timings are from when it first ran. */
  cached?: boolean
}

export function normalize(q: string): string {
  return q.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY)
}

const cache = new Map<string, { at: number; p: Promise<SearchResult> }>()
const TTL = 10 * 60_000

/** True when this search is already answered (or being answered) from the cache. */
export function isCached(q: string, f: Filters): boolean {
  const hit = cache.get(cacheKey(q, f))
  return Boolean(hit && Date.now() - hit.at < TTL)
}
const cacheKey = (q: string, f: Filters) => `${q.toLowerCase()}|${f.days}|${f.minPoints}`

export function search(q: string, f: Filters): Promise<SearchResult> {
  const key = cacheKey(q, f)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.p.then((r) => ({ ...r, cached: true }))
  const p = (async () => {
    const { vectors, ms: embedMs } = await embed([q], 'search')
    const vector = toVector(vectors[0])
    const [s, k] = await Promise.all([semantic(vector, f), keyword(q, f)])
    return { q, filters: f, semantic: { ...s, embedMs }, keyword: k }
  })()
  cache.set(key, { at: Date.now(), p })
  if (cache.size > 500) cache.delete(cache.keys().next().value as string)
  p.catch(() => cache.delete(key))
  return p
}

// ---------- rate limits ----------

const seen = new Map<string, number[]>()
export const PER_MINUTE = 20
/** Searches that need the model (not cached), across everyone, per minute. */
export const GLOBAL_PER_MINUTE = 120
const fresh: number[] = []
const MAX_ADDRS = 5000

/** True when this address may search now (20 a minute). */
export function allow(addr: string): boolean {
  const now = Date.now()
  const recent = (seen.get(addr) ?? []).filter((t) => now - t < 60_000)
  if (recent.length >= PER_MINUTE) return false
  recent.push(now)
  seen.delete(addr) // re-insert: the map's order is least recently used first
  seen.set(addr, recent)
  while (seen.size > MAX_ADDRS) seen.delete(seen.keys().next().value as string)
  return true
}

/** True when another search that needs the model fits this minute, across everyone. */
export function allowFresh(): boolean {
  const now = Date.now()
  while (fresh.length && now - fresh[0] >= 60_000) fresh.shift()
  if (fresh.length >= GLOBAL_PER_MINUTE) return false
  fresh.push(now)
  return true
}

/**
 * The client's address, as the edge appends it to X-Forwarded-For (the
 * rightmost entry). IPv6 addresses count by their /64, the block one client
 * usually holds.
 */
export function clientAddr(req: Request): string {
  const xff = req.headers.get('x-forwarded-for') ?? ''
  const addr = xff.split(',').map((x) => x.trim()).filter(Boolean).at(-1) ?? 'unknown'
  if (!addr.includes(':')) return addr
  const full = addr.replace(/%.*$/, '')
  const [head, tail = ''] = full.split('::')
  const h = head ? head.split(':') : []
  const t = tail ? tail.split(':') : []
  const groups = [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t]
  return groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':') + '::/64'
}
