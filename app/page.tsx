import { Radar } from '@/components/radar'
import { KEYWORD_SQL, SEMANTIC_SQL } from '@/lib/db'

export default function Page() {
  return (
    <div className="relative">
      <div aria-hidden="true" className="sky-wash pointer-events-none absolute inset-x-0 top-0 h-80" />
      <div aria-hidden="true" className="dot-field pointer-events-none absolute inset-x-0 top-0 h-80" />
      <div className="relative mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6">
        <p className="mb-3 flex items-center gap-2.5 font-mono text-xs uppercase tracking-[0.16em] text-accent">
          <span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-accent" />
          Hacker News · pgvector demo
        </p>
        <h1 className="max-w-3xl text-balance text-3xl font-semibold tracking-[-0.03em] text-ink md:text-[2.4rem] md:leading-[1.1]">
          Search Hacker News by meaning.
        </h1>
        <p className="mb-8 mt-3 max-w-3xl text-pretty text-body">
          Every 10 minutes a task collects the newest stories, and a small model running inside this app turns each one into 384
          numbers. Postgres finds the stories whose numbers are closest to your question’s, so a search for “cheap hosting for AI
          agents” finds stories about where agents run and what that costs, even when they share none of its words. Keyword search on the
          same table sits beside it and finds nothing for that sentence. No AI API.
        </p>
        <Radar semanticSql={SEMANTIC_SQL} keywordSql={KEYWORD_SQL} />
        <HowItWorks />
      </div>
    </div>
  )
}

function HowItWorks() {
  const steps = [
    {
      t: 'A task collects',
      d: 'Every 10 minutes, a $1 scheduled task reads the newest stories from the public HN Search API, stores the new ones and refreshes points and comments. It started with the last 30 days and keeps up to 90.',
    },
    {
      t: 'A small model, in the app',
      d: 'gte-small (MIT, 384 dimensions) runs inside the app process: each title, its site and the start of an Ask HN post become one vector. No API key, no per-search bill.',
    },
    {
      t: 'pgvector finds the nearest',
      d: 'The vectors sit in Postgres with an HNSW index. One ORDER BY embedding <=> $1 finds the closest, filtered by date and points in the same query; resubmissions of the same link are merged.',
    },
  ]
  return (
    <section className="mt-14" aria-labelledby="how">
      <h2 id="how" className="text-xl font-semibold tracking-[-0.02em] text-ink">
        How it works
      </h2>
      <ol className="mt-4 grid gap-4 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.t} className="card p-5">
            <p className="font-mono text-xs text-accent">{i + 1}</p>
            <h3 className="mt-1 font-semibold text-ink">{s.t}</h3>
            <p className="mt-2 text-sm leading-relaxed text-body">{s.d}</p>
          </li>
        ))}
      </ol>
      <p className="mt-6 max-w-3xl text-sm text-muted">
        The percentage is cosine similarity between your search and a story, not a probability; matches below 85% are dimmed as weak.
        This app doesn’t log your searches or save them in its database; it keeps answers in memory for 10 minutes to serve
        repeats, and the search sits in the page’s address so you can share it. Stories come from the HN Search API by Algolia; this demo
        isn’t affiliated with Y Combinator.
      </p>
    </section>
  )
}
