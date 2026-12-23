'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

type Hit = { id: number; title: string; url: string | null; domain: string | null; points: number; comments: number; createdAt: string; score: number }
type Result = {
  q: string
  filters: { days: number; minPoints: number }
  semantic: { hits: Hit[]; ms: number; embedMs: number }
  keyword: { hits: Hit[]; ms: number }
  cached?: boolean
}
type Stats = { stories: number; oldest: string | null; newest: string | null; lastIngest: string | null }
type Radars = { stats: Stats; radars: { q: string; hits: Hit[] }[]; at: string }

/** Below this cosine similarity a match is shown as weak: a small model always returns something. */
export const WEAK = 0.85

const EXAMPLES = [
  'cheap hosting for AI agents',
  'burnout and quitting',
  'running language models on a laptop',
  'a database that scales to zero',
  'privacy problems with smart home devices',
]
const DAYS = [
  [1, '24 h'],
  [7, '7 days'],
  [30, '30 days'],
  [90, 'all'],
] as const
const POINTS = [
  [0, 'any'],
  [10, '10+'],
  [100, '100+'],
] as const

const STOP = new Set('a an and are as at be by for from has have how in is it its of on or that the this to was what when where which who why will with you your about into my our over than then they them their there these those i we'.split(' '))
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '')
/** True when the title shares none of the query's words (stemmed, stopwords dropped). */
function noSharedWords(q: string, title: string): boolean {
  const words = q.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 2 && !STOP.has(w)).map(stem) ?? []
  if (!words.length) return false
  const t = title.toLowerCase()
  return !words.some((w) => w.length > 1 && t.includes(w))
}

const ago = (iso: string | null) => {
  if (!iso) return '–'
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

export function Radar({ semanticSql, keywordSql }: { semanticSql: string; keywordSql: string }) {
  const [q, setQ] = useState('')
  const [days, setDays] = useState(30)
  const [min, setMin] = useState(0)
  const [res, setRes] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [radars, setRadars] = useState<Radars | null>(null)
  const gen = useRef(0)

  const run = useCallback(async (query: string, d: number, m: number) => {
    const text = query.trim()
    if (text.length < 2) return
    const g = ++gen.current
    setBusy(true)
    setError(null)
    const url = new URL(window.location.href)
    url.searchParams.set('q', text)
    url.searchParams.set('days', String(d))
    url.searchParams.set('min', String(m))
    window.history.replaceState(null, '', url)
    try {
      const r = await fetch(`/api/search?${new URLSearchParams({ q: text, days: String(d), min: String(m) })}`, { cache: 'no-store' })
      const body = await r.json().catch(() => ({ error: `Search is unavailable right now (HTTP ${r.status}).` }))
      if (g !== gen.current) return
      if (!r.ok) throw new Error(body.error ?? 'Search failed.')
      setRes(body)
    } catch (e) {
      if (g === gen.current) setError((e as Error).message)
    } finally {
      if (g === gen.current) setBusy(false)
    }
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const initial = params.get('q')
    const d0 = Number(params.get('days'))
    const m0 = Number(params.get('min'))
    const d = DAYS.some(([v]) => v === d0) ? d0 : 30
    const m = POINTS.some(([v]) => v === m0) ? m0 : 0
    setDays(d)
    setMin(m)
    if (initial) {
      setQ(initial)
      run(initial, d, m)
    }
    fetch('/api/radars', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => b && setRadars(b))
      .catch(() => {})
  }, [run])

  const pick = (text: string) => {
    setQ(text)
    run(text, days, min)
    document.getElementById('results')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const s = radars?.stats
  return (
    <div className="space-y-6">
      {s && (
        <p className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-xs text-muted">
          <span>
            <strong className="text-ink">{s.stories.toLocaleString('en-US')}</strong> stories indexed
          </span>
          <span>newest {ago(s.newest)}</span>
          <span>last collected {ago(s.lastIngest)}</span>
          <span>a task collects new ones every 10 min</span>
        </p>
      )}

      <form
        className="card space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault()
          run(q, days, min)
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <label htmlFor="q" className="sr-only">
            Search Hacker News by meaning
          </label>
          <input
            id="q"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={120}
            placeholder="Describe what you’re looking for, in your own words"
            className="w-full rounded-xl border border-line-strong bg-white px-4 py-3 text-[16px] text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            autoComplete="off"
          />
          <button
            type="submit"
            disabled={busy || q.trim().length < 2}
            className="shrink-0 rounded-full bg-accent px-6 py-3 text-[15px] font-medium text-white hover:bg-accent-strong disabled:opacity-50"
          >
            {busy ? 'Searching…' : 'Search'}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          <Seg label="Posted in the last" value={days} options={DAYS} onChange={(d) => (setDays(d), res && run(res.q, d, min))} />
          <Seg label="Points" value={min} options={POINTS} onChange={(m) => (setMin(m), res && run(res.q, days, m))} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">Try</span>
          {EXAMPLES.map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => pick(x)}
              className="rounded-full border border-line px-3 py-1 text-sm text-body hover:border-accent/50 hover:text-ink"
            >
              {x}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <p className="rounded-xl border border-down/40 bg-down-soft/60 px-4 py-2 text-sm text-ink" role="alert">
          {error}
        </p>
      )}

      <div id="results" className="scroll-mt-24">
        {res && (
          <div className="grid gap-5 lg:grid-cols-2">
            <Column
              title="By meaning"
              sub="pgvector: the nearest embeddings"
              meta={res.cached ? 'cached answer (repeat searches are kept 10 min)' : `embedded in ${res.semantic.embedMs} ms · ${res.semantic.ms} ms in Postgres`}
              hits={res.semantic.hits}
              q={res.q}
              kind="semantic"
            />
            <Column
              title="By keyword"
              sub="Postgres full-text search, the same table"
              meta={`${res.cached ? 'cached' : `${res.keyword.ms} ms in Postgres`} · ${res.keyword.hits.length} match${res.keyword.hits.length === 1 ? '' : 'es'}`}
              hits={res.keyword.hits}
              q={res.q}
              kind="keyword"
            />
          </div>
        )}
        {res && (
          <details className="card mt-5 p-5">
            <summary className="cursor-pointer text-sm font-medium text-ink">The two queries</summary>
            <p className="mt-3 text-xs text-muted">
              By meaning: your words become 384 numbers inside the app (gte-small, no API), sent as <code>$1</code>.
            </p>
            <pre className="mt-2 overflow-x-auto rounded-xl bg-[#0c1f15] p-4 font-mono text-xs leading-relaxed text-[#d7e6d8]">{semanticSql}</pre>
            <p className="mt-4 text-xs text-muted">By keyword: the same words, as Postgres full text.</p>
            <pre className="mt-2 overflow-x-auto rounded-xl bg-[#0c1f15] p-4 font-mono text-xs leading-relaxed text-[#d7e6d8]">{keywordSql}</pre>
          </details>
        )}
      </div>

      {radars && radars.radars.length > 0 && (
        <section aria-labelledby="radars" className="pt-6">
          <h2 id="radars" className="text-xl font-semibold tracking-[-0.02em] text-ink">
            Radars: the last 24 hours
          </h2>
          <p className="mt-1 text-sm text-muted">Standing searches by meaning, refreshed every 10 minutes. Click one to search it.</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {radars.radars.map((r) => (
              <div key={r.q} className="card p-4">
                <button type="button" onClick={() => pick(r.q)} className="text-left font-medium text-ink hover:text-accent">
                  “{r.q}”
                </button>
                <ul className="mt-3 space-y-2">
                  {r.hits.map((h) => (
                    <li key={h.id} className={`text-sm ${h.score < WEAK ? 'opacity-50' : ''}`}>
                      <StoryLink h={h} />
                      <p className="font-mono text-[11px] text-muted">
                        {(h.score * 100).toFixed(0)}% · {h.points} pts · {ago(h.createdAt)}
                      </p>
                    </li>
                  ))}
                  {r.hits.length === 0 && <li className="text-sm text-muted">Nothing in the last 24 hours yet.</li>}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function Seg<T extends number>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <span className="text-muted">{label}</span>
      <div className="flex rounded-full border border-line p-0.5">
        {options.map(([v, l]) => (
          <button
            key={v}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={`rounded-full px-3 py-1 font-mono text-xs ${value === v ? 'bg-accent text-white' : 'text-body hover:text-ink'}`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

function StoryLink({ h }: { h: Hit }) {
  // Titles are rendered as text, and links are http(s) only (checked when stored).
  const href = h.url ?? `https://news.ycombinator.com/item?id=${h.id}`
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-ink hover:text-accent">
      {h.title}
    </a>
  )
}

function Column({ title, sub, meta, hits, q, kind }: { title: string; sub: string; meta: string; hits: Hit[]; q: string; kind: 'semantic' | 'keyword' }) {
  const strong = kind === 'semantic' ? hits.filter((h) => h.score >= WEAK).length : hits.length
  return (
    <section className="card p-5" aria-label={title}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        <span className="font-mono text-[11px] text-muted">{meta}</span>
      </div>
      <p className="text-xs text-muted">{sub}</p>
      {kind === 'semantic' && hits.length > 0 && strong === 0 && (
        <p className="mt-3 rounded-lg bg-warn-soft/60 px-3 py-2 text-xs text-ink">
          Nothing close: these are the nearest stories, but none is a strong match. A small model always returns something.
        </p>
      )}
      {hits.length === 0 ? (
        <p className="mt-4 text-sm text-muted">
          {kind === 'keyword' ? 'No story contains these words.' : 'No stories in this window yet.'}
        </p>
      ) : (
        <ol className="mt-4 space-y-3">
          {hits.map((h) => {
            const weak = kind === 'semantic' && h.score < WEAK
            return (
              <li key={h.id} className={weak ? 'opacity-50' : ''}>
                <StoryLink h={h} />
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-muted">
                  {kind === 'semantic' && <span className="text-ink">{(h.score * 100).toFixed(1)}%</span>}
                  {h.domain && <span>{h.domain}</span>}
                  <span>{h.points} pts</span>
                  <a href={`https://news.ycombinator.com/item?id=${h.id}`} target="_blank" rel="noopener noreferrer nofollow" className="hover:text-accent">
                    {h.comments} comments
                  </a>
                  <span>{ago(h.createdAt)}</span>
                  {kind === 'semantic' && !weak && noSharedWords(q, h.title) && (
                    <span className="rounded bg-accent-soft px-1.5 py-0.5 text-accent">no words in common</span>
                  )}
                </p>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
