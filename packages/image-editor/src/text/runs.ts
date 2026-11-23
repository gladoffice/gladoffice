// SPDX-License-Identifier: Apache-2.0
// A text's runs (docs/spec/image-editor.md, Tools › Text: styles on selected characters):
// pieces of the text, each with its own font, size, bold, italic, underline and colour.
// Pure functions; offsets are UTF-16 indices of the plain text, "\n" separates lines.
// Loaded with the Text tool's box and options, and by the commit.

export interface RunStyle {
  font: string
  /** px */
  size: number
  bold: boolean
  italic: boolean
  underline: boolean
  /** `#rrggbb` */
  color: string
}
export interface Run {
  text: string
  style: RunStyle
}
/** fields to change in a style */
export type StylePatch = Partial<RunStyle>
/** the style of a range: a field its characters differ in is undefined */
export type MixedStyle = { [K in keyof RunStyle]: RunStyle[K] | undefined }

const FIELDS = ['font', 'size', 'bold', 'italic', 'underline', 'color'] as const

/** a text source's base style (`TextSpec`'s own fields; italic and underline default to off) */
export interface Styled {
  font: string
  size: number
  bold: boolean
  italic?: boolean
  underline?: boolean
  color: string
}
export const baseStyle = (s: Styled): RunStyle => ({
  font: s.font,
  size: s.size,
  bold: s.bold,
  italic: s.italic ?? false,
  underline: s.underline ?? false,
  color: s.color,
})

/** a text source's runs: its own, or one run of its whole text in its base style */
export const runsOf = (s: Styled & { value: string; runs?: readonly Run[] }): Run[] =>
  s.runs?.length ? s.runs.map((r) => ({ text: r.text, style: { ...r.style } })) : normalize([{ text: s.value, style: baseStyle(s) }])

export const sameStyle = (a: RunStyle, b: RunStyle): boolean => FIELDS.every((k) => a[k] === b[k])

/** the plain text of runs */
export const plain = (runs: readonly Run[]): string => runs.map((r) => r.text).join('')

/** no empty run, no two neighbours with the same style */
export function normalize(runs: readonly Run[]): Run[] {
  const out: Run[] = []
  for (const run of runs) {
    if (!run.text) continue
    const last = out.at(-1)
    if (last && sameStyle(last.style, run.style)) last.text += run.text
    else out.push({ text: run.text, style: { ...run.style } })
  }
  return out
}

/** the runs with a boundary at each offset (not normalized) */
export function splitAt(runs: readonly Run[], ...offsets: number[]): Run[] {
  let out = runs.map((r) => ({ text: r.text, style: r.style }))
  for (const at of offsets) {
    const next: Run[] = []
    let pos = 0
    for (const run of out) {
      const end = pos + run.text.length
      if (at > pos && at < end) next.push({ text: run.text.slice(0, at - pos), style: run.style }, { text: run.text.slice(at - pos), style: run.style })
      else next.push(run)
      pos = end
    }
    out = next
  }
  return out
}

/** the patch applied to the characters in [from, to) only */
export function applyStyle(runs: readonly Run[], from: number, to: number, patch: StylePatch): Run[] {
  let pos = 0
  return normalize(
    splitAt(runs, from, to).map((run) => {
      const at = pos
      pos += run.text.length
      return at >= from && at < to ? { text: run.text, style: { ...run.style, ...patch } } : run
    }),
  )
}

/** the style of the character at `index` (the last one past the end); `fallback` for no text */
function charStyle(runs: readonly Run[], index: number, fallback: RunStyle): RunStyle {
  let pos = 0
  for (const run of runs) {
    pos += run.text.length
    if (index < pos) return run.style
  }
  return runs.at(-1)?.style ?? fallback
}

/** the style typed at a caret: the character before it, at the start the first character's */
export const styleAt = (runs: readonly Run[], offset: number, fallback: RunStyle): RunStyle =>
  ({ ...charStyle(runs, Math.max(0, offset - 1), fallback) })

/** the style common to [from, to); a field the characters differ in is undefined; an empty range is the caret's style */
export function rangeStyle(runs: readonly Run[], from: number, to: number, fallback: RunStyle): MixedStyle {
  if (to <= from) return styleAt(runs, from, fallback)
  const styles: RunStyle[] = []
  let pos = 0
  for (const run of runs) {
    const end = pos + run.text.length
    if (end > from && pos < to) styles.push(run.style)
    pos = end
  }
  if (!styles.length) return styleAt(runs, from, fallback)
  const out = { ...styles[0]! } as MixedStyle
  for (const k of FIELDS) if (styles.some((s) => s[k] !== styles[0]![k])) (out as Record<string, unknown>)[k] = undefined
  return out
}

/** [from, to) replaced by `text` in `style` */
export function replaceRange(runs: readonly Run[], from: number, to: number, text: string, style: RunStyle): Run[] {
  const parts = splitAt(runs, from, to)
  const out: Run[] = []
  let pos = 0
  let placed = false
  for (const run of parts) {
    const at = pos
    pos += run.text.length
    if (!placed && at >= from) {
      out.push({ text, style })
      placed = true
    }
    if (at >= from && at < to) continue
    out.push(run)
  }
  if (!placed) out.push({ text, style })
  return normalize(out)
}

/** what changed from `before` to `after`: the replaced range [from, to) of `before` and the new text (common start and end) */
export function diffText(before: string, after: string): { from: number; to: number; text: string } {
  let start = 0
  const max = Math.min(before.length, after.length)
  while (start < max && before[start] === after[start]) start++
  let end = 0
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  return { from: start, to: before.length - end, text: after.slice(start, after.length - end) }
}

/**
 * What an input changed, given the caret after it (`caret`, in `after`): the text after the
 * caret is the unchanged end, so a letter typed in a run of equal letters lands where it was
 * typed. Without a caret, or when that does not hold, the common start and end decide.
 */
export function diffAt(before: string, after: string, caret: number | null): { from: number; to: number; text: string } {
  if (caret === null || caret > after.length) return diffText(before, after)
  const tail = after.length - caret
  const to = before.length - tail
  if (to < 0 || before.slice(to) !== after.slice(caret)) return diffText(before, after)
  let from = 0
  const limit = Math.min(caret, to)
  while (from < limit && before[from] === after[from]) from++
  return { from, to, text: after.slice(from, caret) }
}

/** the text's base style and runs as a text source keeps them: no runs when one style covers all */
export function fromRuns(runs: readonly Run[], fallback: RunStyle): RunStyle & { value: string; runs?: Run[] } {
  const list = normalize(runs)
  const base = list[0]?.style ?? fallback
  return { ...base, value: plain(list), ...(list.length > 1 ? { runs: list } : {}) }
}

/** the largest size in the runs */
export const largest = (runs: readonly Run[], fallback: number): number =>
  runs.length ? Math.max(...runs.map((r) => r.style.size)) : fallback
