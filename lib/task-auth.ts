import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Verifies a Basekick http task call (docs: /docs/tasks, "Verifying a call"):
 * HMAC-SHA256 with BASEKICK_TASK_SECRET over v1, the app ID, POST, the path,
 * the run ID and the time, joined by newlines; at most 5 minutes off; a run
 * ID only once.
 */

const seen = new Map<string, number>() // run ID → when seen; kept 10 minutes

export function fromBasekick(req: Request, path: string): boolean {
  const secret = process.env.BASEKICK_TASK_SECRET
  const appId = process.env.BASEKICK_APP_ID
  if (!secret || !appId) return false
  const run = req.headers.get('basekick-task-run') ?? ''
  const time = req.headers.get('basekick-task-time') ?? ''
  const t = Number(time)
  if (!run || !/^[0-9]+$/.test(time) || !Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > 300) return false
  const msg = ['v1', appId, 'POST', path, run, time].join('\n')
  const want = Buffer.from('v1=' + createHmac('sha256', secret).update(msg).digest('hex'))
  const got = Buffer.from(req.headers.get('basekick-task-signature') ?? '')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return false
  const now = Date.now()
  for (const [id, at] of seen) if (now - at > 600_000) seen.delete(id)
  if (seen.has(run)) return false
  seen.set(run, now)
  return true
}
