// Downloads the embedding model into ./models at a pinned revision and checks
// every file's SHA-256, so the image always carries exactly this model. Run by
// the Dockerfile at build time (and once for local development); the app never
// downloads anything at runtime.
//
// Model: Xenova/gte-small, the ONNX conversion of thenlper/gte-small (MIT),
// 384 dimensions, quantized (q8).
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const REPO = 'Xenova/gte-small'
const REVISION = '5927d1727bb12db490052a1b33265ad78058de08'
const FILES = {
  'config.json': '73f82cfb2bab7b9b7da090b2a71dac32f7ca79b12b2824d4caf9ecf0769b44ae',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'tokenizer_config.json': '73687f47b47aedc8bfa8712f7e6616450058f1f1bb3d5e5861f8a92964d6467a',
  'special_tokens_map.json': 'b6d346be366a7d1d48332dbc9fdf3bf8960b5d879522b7799ddba59e76237ee3',
  'onnx/model_quantized.onnx': '18dec105109b6004369799ca4761fb8fb413c64172c02147bcfac186b5c5f6cb',
}

const root = path.join(process.cwd(), 'models', REPO)
const sha = (b) => createHash('sha256').update(b).digest('hex')

for (const [file, want] of Object.entries(FILES)) {
  const dest = path.join(root, file)
  const have = await readFile(dest).catch(() => null)
  if (have && sha(have) === want) continue
  const res = await fetch(`https://huggingface.co/${REPO}/resolve/${REVISION}/${file}`, { headers: { 'User-Agent': 'basekick-hn-build' } })
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`)
  const body = Buffer.from(await res.arrayBuffer())
  if (sha(body) !== want) throw new Error(`${file}: checksum mismatch`)
  await mkdir(path.dirname(dest), { recursive: true })
  await writeFile(dest, body)
  console.log(`model: ${file} (${body.length} bytes) ok`)
}
console.log(`model: ${REPO}@${REVISION.slice(0, 7)} ready in ${root}`)
