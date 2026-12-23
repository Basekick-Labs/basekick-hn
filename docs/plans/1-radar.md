# HN radar: search Hacker News by meaning

The owner asked for this on 2026-12-23 as the second pgvector demo. A task pulls new HN stories every 10 minutes and embeds them. The app searches them by meaning: "cheap hosting for AI agents" finds stories that never say "hosting".

## Decisions

- **Embeddings run inside the app,** not through an API (the owner's choice, 2026-12-23; free options first). It's $11 a month flat, with no key and no per-search bill.
- **Model: gte-small,** the ONNX conversion `Xenova/gte-small` of thenlper/gte-small (MIT). It's 384 dimensions, quantized to q8, 34 MB, pinned at revision `5927d17` with each file's SHA-256 checked at build.
  - **Picked on judged relevance,** not speed, over 7 days of real titles. Ten stories were marked relevant to "cheap hosting for AI agents".
  - **gte-small ranked one of them first,** with 3 in its top 10. It also led on "where to run my AI agents in the cloud" (4 in the top 10).
  - **The others did worse:** bge-small, MiniLM, arctic-embed xs and s, and bge-base (bigger and slower, but worst on the pitch query).
- **The embedded text** is the title, the site's domain, and the first 300 characters of an Ask or Show HN post.
- **Scores sit in a narrow band.** Gibberish scores about 0.83 against relevant results around 0.85–0.89. Matches under 0.85 are dimmed as weak, and the page says "nothing close" when every match is weak.
- **Keyword search runs beside it,** on the same table (Postgres full text, `websearch_to_tsquery`). The contrast is the point: the pitch query has 0 keyword matches.

## Facts measured

- **About 1,200 stories a day** (Algolia's HN Search API, no key). A query answers at most 1,000 hits.
  - So stories are read in 12-hour windows, and a window over a page is split in half.
  - Algolia's latency varies, up to about 3 seconds a request.
- **Embedding speed:** about 60 stories a second on one thread, on the Mac. One shared vCPU will be slower, so the 30-day backfill (about 36,000 stories) takes tens of task runs.
- **The container,** linux/amd64 on node:22-bookworm-slim (onnxruntime-node needs glibc):
  - **Image 165 MB,** once the CUDA and TensorRT providers (about 270 MB) and other platforms' binaries are left out.
  - **337 MiB of 512** with the model loaded and searching.
  - **Standalone tracing misses onnxruntime-node** (it's loaded dynamically): the Dockerfile copies it in.

## Shape

- **Project `hn-radar`:**
  - app `radar` (small);
  - Postgres `radar-pg` (small, pgvector);
  - task `ingest`, every 10 minutes, a 60-second http timeout.
- **Table `stories`:** id, title, url (http(s) only), domain, author, points, comments, created_at, body, `embedding vector(384)` (HNSW, cosine), and a generated `tsv` (GIN). Plus `meta`.
- **Task:** one run at a time (advisory lock), 45 seconds of work.
  1. Read the last 48 hours: embed and insert new stories, refresh points and comments.
  2. Backfill toward 30 days, a window at a time (`meta.backfill_until`).
  3. Delete stories older than 90 days.
  4. Answer `continue` until the backfill is complete.
- **Search:**
  - `GET /api/search?q=&days=1|7|30|90&min=0|10|100`.
  - The query is embedded in-process: one embedding at a time across the app, at most 8 waiting, then "busy".
  - Two queries: pgvector, with `hnsw.iterative_scan = relaxed_order` so the date and points filters still return enough rows; and full text. Each fetches 30, and resubmissions of the same link or title are merged before showing 15.
- **Radars:** six standing searches, the closest stories of the last 24 hours to each, computed once per 10 minutes for everyone.

## Rules

- **Input:** the query is NFKC-normalized, stripped of control characters and capped at 120 characters. It's only ever a bound parameter, never logged or stored, and is the cache key (10 minutes).
- **Limits:** 20 searches a minute per address (the rightmost `X-Forwarded-For` entry, the edge's hop).
- **Untrusted content:** HN titles are rendered as text, and links are http(s) only, checked when stored.
- **Outbound calls:** Algolia with a generic User-Agent. The model is never fetched at runtime (`allowRemoteModels = false`).
- **Labels:** "similarity", not "probability". Not affiliated with Y Combinator; data from the HN Search API by Algolia.

## Cost

App $5, Postgres small $5, task $1: $11 a month. No API bill.
