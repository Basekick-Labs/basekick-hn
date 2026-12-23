import 'server-only'
import { stats, type Hit, type Stats } from './db'
import { search } from './search'

/**
 * The radars on the home page: standing searches, the closest stories of the
 * last 24 hours to each. Computed once per 10 minutes for everyone.
 */
export const RADARS = [
  'cheap hosting for AI agents',
  'running language models on your own hardware',
  'people leaving big tech jobs',
  'databases and SQL performance',
  'security breaches and leaked data',
  'tiny side projects that make money',
] as const

export type Radars = { stats: Stats; radars: { q: string; hits: Hit[] }[]; at: string }

let cached: { at: number; p: Promise<Radars> } | null = null

export function radars(): Promise<Radars> {
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.p
  const p = (async () => {
    const out: Radars['radars'] = []
    for (const q of RADARS) {
      try {
        const r = await search(q, { days: 1, minPoints: 0 })
        out.push({ q, hits: r.semantic.hits.slice(0, 3) })
      } catch {
        // busy or failing: that radar sits this round out
      }
    }
    if (!out.length) throw new Error('no radar could be computed')
    return { stats: await stats(), radars: out, at: new Date().toISOString() }
  })()
  cached = { at: Date.now(), p }
  p.catch(() => (cached = null))
  return p
}
