import 'server-only'
import { db, existing, getMeta, insertStories, prune, refreshCounts, setMeta } from './db'
import { embed, toVector } from './embed'
import { documentText, storiesBetween, WINDOW_S, type Story } from './hn'

/**
 * The ingest task, every 10 minutes, within the http task's time limit:
 *  1. everything since the last complete pass (at least the last 48 hours),
 *     newest window first: new or retitled stories are embedded and stored,
 *     stored ones get fresh points and comments;
 *  2. with the time left, the backfill walks back a window at a time, to 30
 *     days (meta 'backfill_until' remembers how far it got);
 *  3. stories past the rolling window are deleted.
 * One run at a time (a Postgres advisory lock), and every write is an upsert
 * by story id, so an overlapping or repeated window never duplicates a story.
 */

const RECENT_S = 48 * 3600
const BACKFILL_DAYS = 30
const BATCH = 16
const LOCK = 4_184_711

type Tally = { added: number; refreshed: number; embedMs: number; fetchMs: number; dbMs: number; windows: number; apiError: string | null }

async function ingestWindow(from: number, to: number, deadline: number, tally: Tally): Promise<boolean> {
  if (Date.now() > deadline || tally.apiError) return false
  let t = performance.now()
  let stories: Story[]
  try {
    stories = await storiesBetween(from, to)
  } catch (err) {
    // The HN API is slow or down: stop here, keep what's stored, and let the next run go on.
    // With nothing read at all this run, the error goes up and the run fails, so an outage shows.
    if (tally.windows === 0) throw err
    tally.apiError = (err as Error).message.slice(0, 120)
    return false
  } finally {
    tally.fetchMs += performance.now() - t
  }
  tally.windows++
  t = performance.now()
  const stored = await existing(stories.map((s) => s.id))
  const same = (s: Story) => stored.get(s.id) === `${s.title}\u0000${s.text}`
  tally.refreshed += await refreshCounts(stories.filter(same))
  tally.dbMs += performance.now() - t
  // New stories, and stored ones whose title or text changed: embedded (again).
  const fresh = stories.filter((s) => !same(s))
  for (let i = 0; i < fresh.length; i += BATCH) {
    if (Date.now() > deadline) return false
    const batch: Story[] = fresh.slice(i, i + BATCH)
    t = performance.now()
    const { vectors } = await embed(batch.map(documentText), 'task')
    tally.embedMs += performance.now() - t
    t = performance.now()
    await insertStories(batch.map((s, j) => ({ s, vector: toVector(vectors[j]) })))
    tally.dbMs += performance.now() - t
    tally.added += batch.length
  }
  return true
}

export async function ingest(budgetMs = 40_000): Promise<{ done: boolean; report: string[] }> {
  const deadline = Date.now() + budgetMs
  const report: string[] = []
  const lockClient = await (await db()).connect()
  try {
    const got = await lockClient.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK])
    if (!got.rows[0].ok) return { done: false, report: ['another run is in progress'] }
    try {
      const now = Math.floor(Date.now() / 1000)
      const tally: Tally = { added: 0, refreshed: 0, embedMs: 0, fetchMs: 0, dbMs: 0, windows: 0, apiError: null }
      const floor = now - BACKFILL_DAYS * 86400

      // 1. Since the last complete pass (an hour of overlap), and at least 48 hours, newest first.
      const lastOk = Number((await getMeta('recent_ok')) ?? now)
      const since = Math.max(floor, Math.min(now - RECENT_S, lastOk - 3600))
      let recentDone = true
      for (let to = now; to > since; to -= WINDOW_S) {
        if (!(await ingestWindow(Math.max(since, to - WINDOW_S), to, deadline, tally))) {
          recentDone = false
          break
        }
      }
      if (recentDone) await setMeta('recent_ok', String(now))
      report.push(`recent: ${tally.added} new, ${tally.refreshed} refreshed${recentDone ? '' : ' (out of time)'}`)

      // 2. Backfill, a window at a time, as far as time allows.
      let until = Number((await getMeta('backfill_until')) ?? now - RECENT_S)
      const before = tally.added
      while (recentDone && until > floor && Date.now() < deadline) {
        if (!(await ingestWindow(until - WINDOW_S, until, deadline, tally))) break
        until -= WINDOW_S
        await setMeta('backfill_until', String(until))
      }
      const backfillDone = until <= floor
      report.push(
        backfillDone
          ? 'backfill: complete (30 days)'
          : `backfill: +${tally.added - before}, back to ${new Date(until * 1000).toISOString().slice(0, 16)}Z`,
      )

      // 3. The rolling window.
      const pruned = await prune()
      if (pruned) report.push(`pruned: ${pruned}`)

      if (tally.apiError) report.push(`HN API: ${tally.apiError}; the next run continues`)
      const sec = (ms: number) => (ms / 1000).toFixed(1)
      report.push(`time: embedding ${sec(tally.embedMs)} s, HN API ${sec(tally.fetchMs)} s, Postgres ${sec(tally.dbMs)} s`)
      await setMeta('last_ingest', new Date().toISOString())
      return { done: recentDone && backfillDone, report }
    } finally {
      await lockClient.query('SELECT pg_advisory_unlock($1)', [LOCK])
    }
  } finally {
    lockClient.release()
  }
}
