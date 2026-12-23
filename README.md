# HN radar: search Hacker News by meaning

Search Hacker News stories by what they're about, not the words they use, on [Basekick](https://basekick.ai) with Postgres and [pgvector](https://basekick.ai/docs/databases#vectors-pgvector). A search for "cheap hosting for AI agents" finds stories about where agents run and what that costs ("a free web host for AI agents", "prices of 105 AI agent sandboxes"), while keyword search on the same table finds nothing for that sentence.

- **A task collects:** every 10 minutes, a scheduled task reads the newest stories from the public [HN Search API](https://hn.algolia.com/api) by Algolia. It stores new and retitled stories and refreshes points and comments. It starts with the last 30 days and keeps up to 90.
- **A small model, inside the app:** [gte-small](https://huggingface.co/thenlper/gte-small) (MIT, 384 dimensions, quantized) turns each story's title, site and the start of an Ask HN post into one vector. It's baked into the image at a pinned revision and checked by SHA-256, and runs in the app's own process. No API key, no per-search bill, nothing fetched at runtime.
- **pgvector finds the nearest:** the vectors sit in Postgres with an HNSW index. `ORDER BY embedding <=> $1::vector LIMIT 30` finds the closest, with the date and points filters in the same query (an iterative index scan, so a filter doesn't cut the results short). Resubmissions of the same link or title are merged, and 15 are shown.
- **Radars:** six standing searches on the home page, showing the closest stories of the last 24 hours to each.

The percentage is cosine similarity, not a probability. A small model always returns something, so matches under 85% are dimmed and the page says when nothing is close. The app doesn't log searches or save them in its database: answers are kept in memory for 10 minutes to serve repeats, and the search sits in the page's address so it can be shared. Not affiliated with Y Combinator.

## Build yours on Basekick

This is one app, one Postgres database and one scheduled task: $11 a month, with no AI API bill. Your coding agent can ship the same on Basekick: apps, Postgres (with pgvector), Redis, Arc and scheduled tasks, from the CLI or its MCP server.

**[Get early access at basekick.ai](https://basekick.ai/#early-access)**, then read [the docs](https://basekick.ai/docs) to deploy your first app.

```sh
basekick app create radar --plan small --image nginxinc/nginx-unprivileged:alpine --port 8080
umask 077; basekick db create radar-pg --engine postgres > radar-pg.json
basekick db attach <db_…> --app <app_…>
basekick app deploy <app_…> --repo https://github.com/Basekick-Labs/basekick-hn --port 8080
basekick task create --app <app_…> --name ingest --schedule "*/10 * * * *" --path /_basekick/ingest --timeout-seconds 60
basekick task run <tsk_…>   # each run answers "continue" until the 30-day backfill is done
```

## Environment

| Variable | Set by |
|---|---|
| `DATABASE_URL` | `basekick db attach <db> --app <app>`: the Postgres database's internal URL |
| `BASEKICK_TASK_SECRET`, `BASEKICK_APP_ID` | Basekick: they verify the task's calls |

## Run locally

```sh
docker run -d --rm --name hn-pg -p 58013:5432 -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=hn pgvector/pgvector:1.0.0-pg19-trixie
npm ci && npm run model    # the model, pinned and checked, into ./models
DATABASE_URL=postgres://postgres:dev@localhost:58013/hn BASEKICK_TASK_SECRET=dev BASEKICK_APP_ID=app_local npm run dev
```

Then sign `POST /_basekick/ingest` calls with that secret (as `lib/task-auth.ts` checks) until one answers `done`.

The image is built on a glibc base (`node:22-bookworm-slim`), because the model runtime's binaries need it. It keeps only the linux/x64 CPU runtime: no CUDA, about 165 MB in all.

## Credits

- **Stories:** Hacker News, through the HN Search API by Algolia.
- **Model:** gte-small by Alibaba DAMO Academy (thenlper/gte-small, MIT), in the ONNX conversion by Xenova, run with [Transformers.js](https://github.com/huggingface/transformers.js).

## License

The code is MIT-licensed: see [LICENSE](LICENSE). Bundled data, fonts and models keep their own licences, which ship next to them.
