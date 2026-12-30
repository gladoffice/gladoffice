// SPDX-License-Identifier: Apache-2.0
// What to look at before a subtitle file is published (docs/spec/subtitles.md, 7).
import { assFields } from './ass'
import { plainText, type Cue, type SubtitleDoc } from './document'

export const CUE_CHECKS = [
  /** the end is not after the start */
  'times',
  'empty',
  /** a cue starts before the one before it */
  'order',
  'overlap',
  /** a gap so short that it reads as a flash */
  'gap',
  /** too many characters a second */
  'speed',
  /** a line too long */
  'line',
] as const
export type CueCheck = (typeof CUE_CHECKS)[number]

export interface CueIssue {
  cue: number
  code: CueCheck
  /** what was measured and the limit it passes: characters a second, characters, ms */
  value?: number
  limit?: number
}

export interface CheckLimits {
  /** characters a second */
  speed: number
  /** the same for Chinese, Japanese and Korean */
  speedCjk: number
  /** characters in a line */
  line: number
  lineCjk: number
  /** ms */
  gap: number
}

/** the usual broadcast and streaming limits */
export const DEFAULT_LIMITS: Readonly<CheckLimits> = {
  speed: 20,
  speedCjk: 11,
  line: 42,
  lineCjk: 20,
  gap: 80,
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu

export interface CueMeasure {
  /** characters read, line breaks and combining marks left out */
  chars: number
  /** the longest line's */
  longest: number
  cjk: boolean
}

const measured = new WeakMap<Cue, CueMeasure>()

/** a cue's length as it is read; kept for as long as the cue is, which never changes */
export function measureCue(format: SubtitleDoc['format'], cue: Cue): CueMeasure {
  const hit = measured.get(cue)
  if (hit) return hit
  const lines = plainText(format, cue.text)
    .split('\n')
    .map((line) => line.trim().replace(/\p{M}/gu, ''))
  const lengths = lines.map((line) => [...line].length)
  const chars = lengths.reduce((sum, n) => sum + n, 0)
  const cjk = lines.join('').match(CJK)?.length ?? 0
  const measure = { chars, longest: Math.max(...lengths), cjk: cjk * 2 > chars }
  measured.set(cue, measure)
  return measure
}

/** characters a second, or undefined for a cue without a length */
export const cueSpeed = (format: SubtitleDoc['format'], cue: Cue): number | undefined =>
  cue.end > cue.start ? (measureCue(format, cue).chars * 1000) / (cue.end - cue.start) : undefined

/** the document's findings, in the order of its cues */
export function checkDocument(doc: SubtitleDoc, limits: Partial<CheckLimits> = {}): CueIssue[] {
  const max = { ...DEFAULT_LIMITS, ...limits }
  const { format } = doc
  const issues: CueIssue[] = []
  const ass = format === 'ass' || format === 'ssa'
  // a sign and a line of speech may show at once, each in its own style, and ASS lines have no order
  const track = ({ src }: Cue) =>
    (ass && src && assFields(src.block, doc.fields!)?.[doc.fields!.indexOf('style')]?.trim()) || ''
  const following = new Map<Cue, Cue>()
  const last = new Map<string, Cue>()
  for (const cue of ass ? [...doc.cues].sort((a, b) => a.start - b.start) : doc.cues) {
    const before = last.get(track(cue))
    if (before) following.set(before, cue)
    last.set(track(cue), cue)
  }
  doc.cues.forEach((cue, i) => {
    const add = (code: CueCheck, value?: number, limit?: number) =>
      issues.push({
        cue: cue.id,
        code,
        ...(value === undefined ? {} : { value }),
        ...(limit === undefined ? {} : { limit }),
      })
    const { chars, longest, cjk } = measureCue(format, cue)
    if (cue.end <= cue.start) add('times')
    if (!chars) add('empty')
    const before = doc.cues[i - 1]
    if (!ass && before && cue.start < before.start) add('order')
    const next = following.get(cue)
    if (next && next.start >= cue.start && cue.end > cue.start) {
      const gap = next.start - cue.end
      if (gap < 0) add('overlap', -gap)
      else if (gap > 0 && gap < max.gap) add('gap', gap, max.gap)
    }
    const speed = cueSpeed(format, cue)
    const fastest = cjk ? max.speedCjk : max.speed
    if (speed !== undefined && speed > fastest) add('speed', Math.round(speed * 10) / 10, fastest)
    const widest = cjk ? max.lineCjk : max.line
    if (longest > widest) add('line', longest, widest)
  })
  return issues
}
