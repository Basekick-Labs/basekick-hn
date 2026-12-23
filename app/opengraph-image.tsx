import { OG_SIZE, renderOgImage } from '@/lib/og'

export const alt = 'HN radar: search Hacker News by meaning with pgvector on Basekick. A search for cheap hosting for AI agents finds stories that never say hosting.'
export const size = OG_SIZE
export const contentType = 'image/png'

export default function OpengraphImage() {
  return renderOgImage()
}
