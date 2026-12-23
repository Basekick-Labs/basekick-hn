import 'server-only'
import { db, existingIds, getMeta, insertStories, prune, refreshCounts, setMeta } from './db'
import { embed, toVector } from './embed'
import { documentText, storiesBetween, WINDOW_S, type Story } from './hn'

/**
 * The ingest task, every 10 minutes, within the http task's time limit:
 *  1. the last 48 hours, newest window first: new stories are embedded and
 *     stored, stored ones get fresh points and comments;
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

async function ingestWindow(from: number, to: number, deadline: number, tally: { added: number; refreshed: number; embedMs: number; fetchMs: number; dbMs: number }): Promise<boolean> {
  let t = performance.now()
  const stories = await storiesBetween(from, to)
  tally.fetchMs += performance.now() - t
  t = performance.now()
  const have = await existingIds(stories.map((s) => s.id))
  tally.refreshed += await refreshCounts(stories.filter((s) => have.has(s.id)))
  tally.dbMs += performance.now() - t
  const fresh = stories.filter((s) => !have.has(s.id))
  for (let i = 0; i < fresh.length; i += BATCH) {
    if (Date.now() > deadline) return false
    const batch: Story[] = fresh.slice(i, i + BATCH)
    t = performance.now()
    const vectors = await embed(batch.map(documentText))
    tally.embedMs += performance.now() - t
    t = performance.now()
    await insertStories(batch.map((s, j) => ({ s, vector: toVector(vectors[j]) })))
    tally.dbMs += performance.now() - t
    tally.added += batch.length
  }
  return true
}

export async function ingest(budgetMs = 45_000): Promise<{ done: boolean; report: string[] }> {
  const deadline = Date.now() + budgetMs
  const report: string[] = []
  const lockClient = await (await db()).connect()
  try {
    const got = await lockClient.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK])
    if (!got.rows[0].ok) return { done: false, report: ['another run is in progress'] }
    try {
      const now = Math.floor(Date.now() / 1000)
      const tally = { added: 0, refreshed: 0, embedMs: 0, fetchMs: 0, dbMs: 0 }

      // 1. The last 48 hours, newest first.
      let recentDone = true
      for (let to = now; to > now - RECENT_S; to -= WINDOW_S) {
        if (Date.now() > deadline || !(await ingestWindow(to - WINDOW_S, to, deadline, tally))) {
          recentDone = false
          break
        }
      }
      report.push(`recent: ${tally.added} new, ${tally.refreshed} refreshed${recentDone ? '' : ' (out of time)'}`)

      // 2. Backfill, a window at a time, as far as time allows.
      const floor = now - BACKFILL_DAYS * 86400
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
