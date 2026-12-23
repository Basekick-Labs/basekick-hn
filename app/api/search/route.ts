import { connection } from 'next/server'
import { hasDatabase } from '@/lib/db'
import { allow, allowFresh, clientAddr, DAYS, isCached, MAX_QUERY, MIN_POINTS, normalize, search } from '@/lib/search'

// GET /api/search?q=…&days=30&min=0: by meaning and by keyword, side by side.
export async function GET(req: Request) {
  await connection()
  if (!hasDatabase()) return Response.json({ error: 'Not configured yet.' }, { status: 503 })
  const p = new URL(req.url).searchParams
  const q = normalize(p.get('q') ?? '')
  const days = Number(p.get('days') ?? 30)
  const min = Number(p.get('min') ?? 0)
  if (q.length < 2) return Response.json({ error: 'Type at least two characters.' }, { status: 400 })
  if ((p.get('q') ?? '').length > MAX_QUERY * 2) return Response.json({ error: `At most ${MAX_QUERY} characters.` }, { status: 400 })
  if (!(DAYS as readonly number[]).includes(days) || !(MIN_POINTS as readonly number[]).includes(min)) {
    return Response.json({ error: 'days is 1, 7, 30 or 90; min is 0, 10 or 100.' }, { status: 400 })
  }
  if (!allow(clientAddr(req))) {
    return Response.json({ error: 'Too many searches: try again in a minute.' }, { status: 429, headers: { 'Retry-After': '60' } })
  }
  if (!isCached(q, { days, minPoints: min }) && !allowFresh()) {
    return Response.json({ error: 'Lots of people are searching right now: try again in a minute.' }, { status: 429, headers: { 'Retry-After': '60' } })
  }
  try {
    const r = await search(q, { days, minPoints: min })
    return Response.json(r, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    const busy = (err as Error).message === 'busy'
    if (!busy) console.error('search failed:', (err as Error).message) // never the query itself
    return Response.json({ error: busy ? 'Busy: try again in a moment.' : 'Search is unavailable right now.' }, { status: 503 })
  }
}
