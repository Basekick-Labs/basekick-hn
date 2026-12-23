import 'server-only'
import path from 'node:path'

/**
 * Embeddings, computed in this process: gte-small (MIT), 384 dimensions,
 * quantized, from ./models (scripts/fetch-model.mjs puts it there at build
 * time). No network at runtime, no API key, no per-query cost.
 *
 * One model instance and one embedding at a time: the app has one shared
 * vCPU, so searches queue behind each other (and the ingest task) instead of
 * fighting for it.
 */

export const MODEL = 'Xenova/gte-small'
export const DIMS = 384

type Extractor = (texts: string[], opts: { pooling: 'mean'; normalize: boolean }) => Promise<{ tolist(): number[][] }>

let loading: Promise<Extractor> | null = null

function load(): Promise<Extractor> {
  if (!loading) {
    loading = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers')
      env.allowRemoteModels = false
      env.allowLocalModels = true
      env.localModelPath = path.join(process.cwd(), 'models')
      if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.numThreads = 1
      const p = await pipeline('feature-extraction', MODEL, {
        dtype: 'q8',
        session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
      } as never)
      return p as unknown as Extractor
    })()
    loading.catch(() => (loading = null))
  }
  return loading
}

/** Starts loading the model (at boot, after the server listens). */
export function warmUp(): void {
  load().then(
    () => console.log('embed: model loaded'),
    (err) => console.error('embed: model failed to load:', (err as Error).message),
  )
}

// One at a time: a promise chain as a queue.
let tail: Promise<unknown> = Promise.resolve()
let waiting = 0
export const MAX_WAITING = 8

/** Embeds texts, one batch at a time across the process. Throws "busy" when too many wait. */
export async function embed(texts: string[]): Promise<number[][]> {
  if (waiting >= MAX_WAITING) throw new Error('busy')
  waiting++
  const run = tail.then(async () => {
    const model = await load()
    const out = await model(texts, { pooling: 'mean', normalize: true })
    return out.tolist()
  })
  tail = run.catch(() => {})
  try {
    return await run
  } finally {
    waiting--
  }
}

/** pgvector's text form, sent as a bound parameter and cast with ::vector. */
export function toVector(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(6) : '0')).join(',')}]`
}
