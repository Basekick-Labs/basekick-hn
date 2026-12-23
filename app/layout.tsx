import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono, JetBrains_Mono } from 'next/font/google'
import Link from 'next/link'
import { Logo } from '@/components/logo'
import { requestOrigin } from '@/lib/origin'
import './globals.css'

const geist = Geist({ subsets: ['latin', 'latin-ext'], variable: '--font-geist', display: 'swap' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' })
const wordmark = JetBrains_Mono({ subsets: ['latin'], weight: '700', variable: '--font-jetbrains-wordmark', display: 'swap' })

const DESCRIPTION =
  'Search Hacker News by meaning: new stories every 10 minutes, embedded by a small model inside the app and searched with pgvector in Postgres. Keyword search beside it, for comparison. On Basekick.'

// Absolute URLs (og:image) use the host that served the page.
export async function generateMetadata(): Promise<Metadata> {
  return { ...metadata, metadataBase: await requestOrigin('https://basekick.ai') }
}

const metadata: Metadata = {
  title: { default: 'HN radar · Basekick demo', template: '%s · HN radar · Basekick demo' },
  description: DESCRIPTION,
  icons: { icon: '/brand/favicon.svg' },
  openGraph: { title: 'HN radar · Basekick demo', description: DESCRIPTION, siteName: 'Basekick', type: 'website', locale: 'en_US' },
  twitter: { card: 'summary_large_image', title: 'HN radar · Basekick demo', description: DESCRIPTION },
}

export const viewport: Viewport = { themeColor: '#f8faf7' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable} ${wordmark.variable}`}>
      <body className="flex min-h-screen flex-col overflow-x-clip">
          <header className="sticky top-0 z-40 border-b border-line bg-paper/85 backdrop-blur-md">
            <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
              <div className="flex items-center gap-3">
                <a href="https://basekick.ai" aria-label="Basekick" className="shrink-0 rounded-md">
                  <Logo className="text-[20px]" />
                </a>
                <Link
                  href="/"
                  className="rounded-full border border-line bg-tint/70 px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted hover:text-ink"
                >
                  HN radar
                </Link>
              </div>
              <nav aria-label="Main" className="flex items-center gap-1 text-sm">
                <Link href="/" className="rounded-full px-3 py-1.5 text-body hover:bg-tint hover:text-ink">
                  Search
                </Link>
                <a
                  href="https://github.com/Basekick-Labs/basekick-hn"
                  className="hidden rounded-full px-3 py-1.5 text-body hover:bg-tint hover:text-ink sm:inline"
                >
                  Source ↗
                </a>
              </nav>
            </div>
          </header>
          <main className="flex-1">{children}</main>
        <footer className="border-t border-white/[0.06] bg-night text-white">
          <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div>
              <Logo dark />
              <p className="mt-3 max-w-md text-sm leading-relaxed text-white/60">
                This demo runs on Basekick: one app, a Postgres database with pgvector and a scheduled task, $11 a month. Stories from
                the HN Search API by Algolia; embeddings by gte-small (MIT), inside the app. Not affiliated with Y Combinator.{' '}
                <a href="https://basekick.ai" className="text-mint hover:text-white">
                  Deploy yours
                </a>
                .
              </p>
            </div>
            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/60">
              <li>
                <a href="https://basekick.ai/docs" className="hover:text-white">
                  Docs
                </a>
              </li>
              <li>
                <a href="https://github.com/Basekick-Labs/basekick-hn" className="hover:text-white">
                  Source
                </a>
              </li>
              <li>
                <a href="https://status.basekick.ai" className="hover:text-white">
                  Status
                </a>
              </li>
            </ul>
          </div>
        </footer>
      </body>
    </html>
  )
}
