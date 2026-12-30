// SPDX-License-Identifier: Apache-2.0
// Clock times as subtitle files write them (docs/spec/subtitles.md, 2).

/** a clock time inside a pattern: `00:01:02,500`, `01:02.500`, `1:02:03.5`, `00:00:01:500` */
export const CLOCK = String.raw`\d+(?::\d{1,2}){1,2}(?:[.,:]\d{1,3})?`

/** a word's time in a cue's text (WebVTT, LRC): `<00:12.340>` */
export const INLINE_STAMP = /<(\d+(?::\d{1,2}){1,2}(?:[.:]\d{1,3})?)>/g

const PARTS = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:([.,:])(\d{1,3}))?$/

/** a clock time in ms, or NaN */
export function readTime(s: string): number {
  const m = PARTS.exec(s.trim())
  if (!m) return Number.NaN
  const [, h = '0', min = '0', sec = '0', , frac = '0'] = m
  return (
    Number(h) * 3_600_000 + Number(min) * 60_000 + Number(sec) * 1000 + Number(frac.padEnd(3, '0'))
  )
}

const two = (n: number) => String(n).padStart(2, '0')

/** `hh:mm:ss,mmm` (SRT) or `hh:mm:ss.mmm` (VTT) */
export function writeTime(ms: number, sep: ',' | '.'): string {
  const t = Math.max(0, Math.round(ms))
  const [h, m, s] = [t / 3_600_000, (t % 3_600_000) / 60_000, (t % 60_000) / 1000]
  return `${two(Math.floor(h))}:${two(Math.floor(m))}:${two(Math.floor(s))}${sep}${String(t % 1000).padStart(3, '0')}`
}

/**
 * `ms` written the way `token` is: its hours (added only when the time needs them), its
 * decimal mark and its number of decimals, three when that many are needed and `fixed` is off.
 */
export function timeLike(token: string, ms: number, fixed = false): string {
  const [, hours, , , sep = '.', frac = ''] = PARTS.exec(token.trim()) ?? []
  const unit = 10 ** (3 - frac.length)
  const t = fixed ? Math.round(ms / unit) * unit : ms
  const [h, rest] = writeTime(t, '.').split(/:(.*)/) as [string, string]
  const [clock, digits] = rest.split('.') as [string, string]
  const shown = t % unit === 0 ? frac.length : 3
  return (
    (hours !== undefined || Number(h) > 0
      ? `${String(Number(h)).padStart(hours?.length ?? 2, '0')}:`
      : '') +
    clock +
    (shown ? sep + digits.slice(0, shown) : '')
  )
}
