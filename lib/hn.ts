import 'server-only'

/**
 * Hacker News stories, from Algolia's public HN Search API (no key). A query
 * answers at most 1,000 hits, and HN gets about 1,200 stories a day, so
 * stories are read in time windows small enough to stay under that.
 */

export type Story = {
  id: number
  title: string
  url: string | null
  domain: string | null
  author: string
  points: number
  comments: number
  createdAt: number // unix seconds
  text: string // Ask/Show HN body, as plain text, trimmed
}

const API = 'https://hn.algolia.com/api/v1/search_by_date'
export const WINDOW_S = 12 * 3600

function domainOf(url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.replace(/^www\./, '') : null
  } catch {
    return null
  }
}

/** Only http(s) links leave this module: anything else is dropped. */
function safeUrl(url: unknown): string | null {
  return typeof url === 'string' && domainOf(url) ? url : null
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#x2F;': '/', '&#39;': "'" }
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#x27|#x2F|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/\s+/g, ' ')
    .trim()
}

type Hit = {
  objectID: string
  title?: string
  url?: string | null
  author?: string
  points?: number | null
  num_comments?: number | null
  created_at_i?: number
  story_text?: string | null
}

/** Stories created in (from, to], unix seconds; a window with more than one page is read in halves. */
export async function storiesBetween(from: number, to: number): Promise<Story[]> {
  try {
    return await onePage(from, to)
  } catch (err) {
    if (!(err instanceof TooMany) || to - from < 600) throw err
    const mid = Math.floor((from + to) / 2)
    return [...(await storiesBetween(from, mid)), ...(await storiesBetween(mid, to))]
  }
}

class TooMany extends Error {}

async function onePage(from: number, to: number): Promise<Story[]> {
  const q = new URLSearchParams({
    tags: 'story',
    hitsPerPage: '1000',
    numericFilters: `created_at_i>${from},created_at_i<=${to}`,
  })
  const res = await fetch(`${API}?${q}`, { headers: { 'User-Agent': 'basekick-hn-radar' }, signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`Algolia answered ${res.status}`)
  const body = (await res.json()) as { hits: Hit[]; nbHits: number }
  if (body.nbHits > body.hits.length) throw new TooMany(`window ${from}–${to} has ${body.nbHits} stories`)
  return body.hits
    .filter((h) => h.title && Number.isInteger(Number(h.objectID)) && h.created_at_i)
    .map((h) => {
      const url = safeUrl(h.url)
      return {
        id: Number(h.objectID),
        title: String(h.title).slice(0, 300),
        url,
        domain: domainOf(url),
        author: String(h.author ?? '').slice(0, 64),
        points: Math.max(0, Number(h.points ?? 0) || 0),
        comments: Math.max(0, Number(h.num_comments ?? 0) || 0),
        createdAt: Number(h.created_at_i),
        text: h.story_text ? plainText(h.story_text).slice(0, 400) : '',
      }
    })
}

/** What gets embedded: the title, the site, and the start of an Ask/Show HN post. */
export function documentText(s: Pick<Story, 'title' | 'domain' | 'text'>): string {
  return s.title + (s.domain ? ` (${s.domain})` : '') + (s.text ? ` — ${s.text.slice(0, 300)}` : '')
}
