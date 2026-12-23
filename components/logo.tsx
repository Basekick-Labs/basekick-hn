/* eslint-disable @next/next/no-img-element */

/**
 * Basekick wordmark: LED mark + mono "basekick" + blinking cursor
 * (brand assets in public/brand). On light backgrounds the mark is the
 * lit-only version, since the full mark's "off" LEDs are dark forest dots
 * meant to sit on near-black.
 */
export function Logo({ dark = false, className = 'text-[19px]' }: { dark?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[0.55em] whitespace-nowrap ${className}`}>
      <img
        src={dark ? '/brand/basekick-mark.svg' : '/brand/basekick-mark-lit-only.svg'}
        alt=""
        width={129}
        height={81}
        className={dark ? 'h-[1.1em] w-auto' : 'h-[1.45em] w-auto'}
      />
      <span
        className={`font-wordmark font-bold leading-none tracking-[-0.02em] ${dark ? 'text-[#EEF3EF]' : 'text-ink'}`}
      >
        basekick
        <span
          aria-hidden="true"
          className={`ml-[0.08em] inline-block h-[1em] w-[0.48em] animate-blink align-[-0.12em] ${
            dark ? 'bg-mint' : 'bg-accent'
          }`}
        />
      </span>
    </span>
  )
}

/** The square app icon, for small placements (tiles, avatars). */
export function LogoIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return <img src="/brand/favicon.svg" alt="" width={32} height={32} className={className} />
}
