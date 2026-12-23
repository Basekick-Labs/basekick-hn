import 'server-only'
import { Pool, type PoolClient } from 'pg'
import { DIMS } from './embed'
import type { Story } from './hn'

/**
 * Postgres with pgvector: one row per HN story, with its embedding (HNSW) and
 * a full-text vector (GIN), so the same table answers both "by meaning" and
 * "by keyword". pgvector is already installed in every Basekick Postgres made
 * since 2026-12-22: CREATE EXTENSION IF NOT EXISTS does nothing there.
 */

let pool: Pool | null = null
let ready: Promise<void> | null = null

export function hasDatabase(): boolean {
  return Boolean(process.env.DATABASE_URL)
}

const SCHEMA = `
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS stories (
  id         bigint      PRIMARY KEY,
  title      text        NOT NULL,
  url        text,
  domain     text,
  author     text        NOT NULL DEFAULT '',
  points     integer     NOT NULL DEFAULT 0,
  comments   integer     NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL,
  body       text        NOT NULL DEFAULT '',
  embedding  vector(${DIMS}) NOT NULL,
  tsv        tsvector    GENERATED ALWAYS AS (to_tsvector('english', title || ' ' || body)) STORED,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stories_embedding ON stories USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS stories_tsv ON stories USING gin (tsv);
CREATE INDEX IF NOT EXISTS stories_created ON stories (created_at);
CREATE TABLE IF NOT EXISTS meta (
  key   text PRIMARY KEY,
  value text NOT NULL
);
`

export async function db(): Promise<Pool> {
  if (!pool) {
    // The attached URL carries sslmode and the CA, as db attach writes it.
    // Bounded waits: a request never queues for a connection or a statement without limit.
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000, statement_timeout: 15_000 })
    pool.on('error', (err) => console.error('pg pool:', err.message))
  }
  if (!ready) {
    ready = pool.query(SCHEMA).then(
      () => undefined,
      (err) => {
        ready = null
        throw err
      },
    )
  }
  await ready
  return pool
}

// ---------- search ----------

export type Hit = {
  id: number
  title: string
  url: string | null
  domain: string | null
  points: number
  comments: number
  createdAt: string
  score: number
}

export type Filters = { days: number; minPoints: number }
export const LIMIT = 15
/** Fetched before merging resubmissions of the same link, then cut to LIMIT. */
const FETCH = 30

/** By meaning: the nearest embeddings, within the filters. Shown on the page as it runs. */
export const SEMANTIC_SQL = `SELECT id, title, url, domain, points, comments, created_at,
       1 - (embedding <=> $1::vector) AS similarity
  FROM stories
 WHERE created_at > now() - make_interval(days => $2)
   AND points >= $3
 ORDER BY embedding <=> $1::vector
 LIMIT ${FETCH}`

/** By keyword: Postgres full-text search on the same table. */
export const KEYWORD_SQL = `SELECT id, title, url, domain, points, comments, created_at,
       ts_rank(tsv, q) AS rank
  FROM stories, websearch_to_tsquery('english', $1) AS q
 WHERE tsv @@ q
   AND created_at > now() - make_interval(days => $2)
   AND points >= $3
 ORDER BY rank DESC, created_at DESC
 LIMIT ${FETCH}`

const toHit = (r: Record<string, unknown>, score: unknown): Hit => ({
  id: Number(r.id),
  title: String(r.title),
  url: r.url === null ? null : String(r.url),
  domain: r.domain === null ? null : String(r.domain),
  points: Number(r.points),
  comments: Number(r.comments),
  createdAt: new Date(r.created_at as string).toISOString(),
  score: Number(score),
})

/** A link's identity: host lowercased, path and query kept as they are, no fragment or trailing slash. */
function linkKey(url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return 'u:' + u.hostname.replace(/^www\./, '').toLowerCase() + u.pathname.replace(/\/$/, '') + u.search
  } catch {
    return null
  }
}

/**
 * HN often has the same link, or the same title, submitted more than once:
 * keep the first (best-ranked) of each, and drop the rest.
 */
function dedupe(hits: Hit[]): Hit[] {
  const seen = new Set<string>()
  const out: Hit[] = []
  for (const h of hits) {
    const keys = [linkKey(h.url), 't:' + h.title.trim().toLowerCase()].filter((k): k is string => k !== null)
    const dup = keys.some((k) => seen.has(k))
    for (const k of keys) seen.add(k)
    if (!dup) out.push(h)
  }
  return out.slice(0, LIMIT)
}

async function timed<T>(fn: (c: PoolClient) => Promise<T>): Promise<{ value: T; ms: number }> {
  const p = await db()
  const c = await p.connect()
  try {
    const t0 = performance.now()
    const value = await fn(c)
    return { value, ms: Math.round((performance.now() - t0) * 10) / 10 }
  } finally {
    c.release()
  }
}

export async function semantic(vector: string, f: Filters): Promise<{ hits: Hit[]; ms: number }> {
  const { value, ms } = await timed(async (c) => {
    await c.query('BEGIN')
    try {
      // A filtered HNSW scan keeps searching until it has LIMIT rows that pass the filters.
      await c.query("SET LOCAL hnsw.iterative_scan = 'relaxed_order'")
      await c.query('SET LOCAL hnsw.ef_search = 100')
      const r = await c.query(SEMANTIC_SQL, [vector, f.days, f.minPoints])
      await c.query('COMMIT')
      return r.rows
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {})
      throw err
    }
  })
  // relaxed_order can return rows slightly out of order: sort them.
  const hits = dedupe(value.map((r) => toHit(r, r.similarity)).sort((a, b) => b.score - a.score))
  return { hits, ms }
}

export async function keyword(q: string, f: Filters): Promise<{ hits: Hit[]; ms: number }> {
  const { value, ms } = await timed((c) => c.query(KEYWORD_SQL, [q, f.days, f.minPoints]))
  return { hits: dedupe(value.rows.map((r) => toHit(r, r.rank))), ms }
}

export type Stats = { stories: number; oldest: string | null; newest: string | null; lastIngest: string | null }

export async function stats(): Promise<Stats> {
  const p = await db()
  const [s, m] = await Promise.all([
    p.query('SELECT count(*)::int AS n, min(created_at) AS oldest, max(created_at) AS newest FROM stories'),
    p.query("SELECT value FROM meta WHERE key = 'last_ingest'"),
  ])
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
  return { stories: s.rows[0].n, oldest: iso(s.rows[0].oldest), newest: iso(s.rows[0].newest), lastIngest: m.rows[0]?.value ?? null }
}

// ---------- ingest ----------

/** Stored stories among these ids, with their stored title and body (a retitled story is embedded again). */
export async function existing(ids: number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map()
  const p = await db()
  const r = await p.query('SELECT id, title, body FROM stories WHERE id = ANY($1::bigint[])', [ids])
  return new Map(r.rows.map((x) => [Number(x.id), `${x.title}\u0000${x.body}`]))
}

/** Points and comments change: refresh them for stories already stored. */
export async function refreshCounts(stories: Story[]): Promise<number> {
  if (!stories.length) return 0
  const p = await db()
  const r = await p.query(
    `UPDATE stories s SET points = v.points, comments = v.comments, updated_at = now()
       FROM unnest($1::bigint[], $2::int[], $3::int[]) AS v(id, points, comments)
      WHERE s.id = v.id AND (s.points <> v.points OR s.comments <> v.comments)`,
    [stories.map((s) => s.id), stories.map((s) => s.points), stories.map((s) => s.comments)],
  )
  return r.rowCount ?? 0
}

export async function insertStories(rows: { s: Story; vector: string }[]): Promise<void> {
  if (!rows.length) return
  const p = await db()
  const vals: unknown[] = []
  const tuples = rows.map(({ s, vector }, i) => {
    const k = i * 10
    vals.push(s.id, s.title, s.url, s.domain, s.author, s.points, s.comments, new Date(s.createdAt * 1000), s.text, vector)
    return `($${k + 1}, $${k + 2}, $${k + 3}, $${k + 4}, $${k + 5}, $${k + 6}, $${k + 7}, $${k + 8}, $${k + 9}, $${k + 10}::vector)`
  })
  await p.query(
    `INSERT INTO stories (id, title, url, domain, author, points, comments, created_at, body, embedding)
     VALUES ${tuples.join(',')}
     ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, url = EXCLUDED.url, domain = EXCLUDED.domain, body = EXCLUDED.body,
       points = EXCLUDED.points, comments = EXCLUDED.comments, embedding = EXCLUDED.embedding, updated_at = now()`,
    vals,
  )
}

export async function getMeta(key: string): Promise<string | null> {
  const p = await db()
  const r = await p.query('SELECT value FROM meta WHERE key = $1', [key])
  return r.rows[0]?.value ?? null
}

export async function setMeta(key: string, value: string): Promise<void> {
  const p = await db()
  await p.query('INSERT INTO meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, value])
}

/** Keeps a rolling window: stories older than this many days are deleted. */
export const KEEP_DAYS = 90

export async function prune(): Promise<number> {
  const p = await db()
  const r = await p.query(`DELETE FROM stories WHERE created_at < now() - interval '${KEEP_DAYS} days'`)
  return r.rowCount ?? 0
}
