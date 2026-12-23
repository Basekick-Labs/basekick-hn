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

// One embedding at a time. Two queues: the ingest task's batches go first,
// and searches wait behind them; only searches count toward "busy".
type Job = { texts: string[]; resolve: (r: Embedded) => void; reject: (e: unknown) => void }
const taskQueue: Job[] = []
const searchQueue: Job[] = []
let running = false
export const MAX_WAITING = 8

export type Embedded = { vectors: number[][]; ms: number }

async function drain(): Promise<void> {
  if (running) return
  running = true
  try {
    for (let job = taskQueue.shift() ?? searchQueue.shift(); job; job = taskQueue.shift() ?? searchQueue.shift()) {
      try {
        const model = await load()
        const t0 = performance.now()
        const out = await model(job.texts, { pooling: 'mean', normalize: true })
        job.resolve({ vectors: out.tolist(), ms: Math.round(performance.now() - t0) })
      } catch (err) {
        job.reject(err)
      }
    }
  } finally {
    running = false
  }
}

/**
 * Embeds texts. `ms` is the model's own time, queue wait excluded. A search
 * throws "busy" when MAX_WAITING searches already wait; the task never does.
 */
export function embed(texts: string[], who: 'task' | 'search'): Promise<Embedded> {
  if (who === 'search' && searchQueue.length >= MAX_WAITING) return Promise.reject(new Error('busy'))
  return new Promise<Embedded>((resolve, reject) => {
    ;(who === 'task' ? taskQueue : searchQueue).push({ texts, resolve, reject })
    void drain()
  })
}

/** pgvector's text form, sent as a bound parameter and cast with ::vector. */
export function toVector(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(6) : '0')).join(',')}]`
}
