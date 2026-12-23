import { hasDatabase } from '@/lib/db'
import { ingest } from '@/lib/ingest'
import { fromBasekick } from '@/lib/task-auth'

// The ingest task: POST /_basekick/ingest, signed by Basekick, every 10
// minutes. "continue" means the backfill isn't finished: the next run goes on.
export const maxDuration = 60

export async function POST(req: Request) {
  if (!fromBasekick(req, '/_basekick/ingest')) return new Response('forbidden\n', { status: 403 })
  if (!hasDatabase()) return new Response('no Postgres database configured\n', { status: 503 })
  try {
    const { done, report } = await ingest()
    report.push(done ? 'done' : 'continue')
    return new Response(report.join('\n') + '\n', { headers: { 'Content-Type': 'text/plain' } })
  } catch (err) {
    console.error('ingest:', (err as Error).message)
    return new Response(`failed: ${(err as Error).message.slice(0, 300)}\n`, { status: 500, headers: { 'Content-Type': 'text/plain' } })
  }
}
