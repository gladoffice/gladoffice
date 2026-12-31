// SPDX-License-Identifier: Apache-2.0
// The ABC reader's constants and text helpers (abc-read.ts): tunes, comments, lengths, endings.
import { MAX_FORM } from '../file'
import type { ReportFn, VoiceBar } from './abc-read-types'

export const TICKS = 192
export const close = (a: number, b: number) => Math.abs(a - b) < 1e-6
export const BAR_FIELD_DECOS: Record<string, keyof VoiceBar['fields'] | 'jumpDc' | 'jumpDs'> = {
  segno: 'segno',
  coda: 'coda',
  'D.C.': 'jumpDc',
  dacapo: 'jumpDc',
  'D.S.': 'jumpDs',
  dalsegno: 'jumpDs',
  fine: 'fine',
  dacoda: 'toCoda',
  tocoda: 'toCoda',
}
/** A chord symbol (ABC 2.1 §4.18): root, quality, an optional bass. */
export const CHORD =
  /^[A-G][#b]?(?:maj|min|dim|aug|sus|add|alt|m|M|[°ø+\-#b()]|\d|6\/9)*(?:\/[A-G](?:##?|bb?)?)?$/
export const DEFAULT_SHORTHANDS: Record<string, string> = {
  '.': 'staccato',
  '~': 'roll',
  H: 'fermata',
  L: 'accent',
  M: 'lowermordent',
  O: 'coda',
  P: 'uppermordent',
  S: 'segno',
  T: 'trill',
  u: 'upbow',
  v: 'downbow',
}
export const INFORMATION: Record<string, string> = {
  A: 'area',
  B: 'book',
  D: 'discography',
  F: 'file URL',
  G: 'group',
  H: 'history',
  N: 'notes',
  O: 'origin',
  R: 'rhythm',
  S: 'source',
  Z: 'transcription',
  W: 'unaligned words',
}

/** Split a file into tunes: each starts at an X: line and ends at an empty line. */
export function splitTunes(text: string): { header: string[]; tunes: string[][] } {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
  const header: string[] = []
  const tunes: string[][] = []
  let current: string[] | undefined
  for (const line of lines) {
    if (/^X:/.test(line)) {
      current = [line]
      tunes.push(current)
    } else if (current) {
      if (!line.trim()) current = undefined
      else current.push(line)
    } else if (!tunes.length) header.push(line)
  }
  return { header, tunes }
}

/** A line without its comment (`%` outside quotes), an escaped `\%` read as the sign it is. */
export function stripComment(line: string): string {
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '\\') i++
    else if (c === '"') quoted = !quoted
    else if (c === '%' && !quoted) return line.slice(0, i).replaceAll('\\%', '%')
  }
  return line.replaceAll('\\%', '%')
}

export function lengthOf(text: string): number {
  if (!text) return 1
  const match = /^(\d*)((?:\/+)?)(\d*)$/.exec(text)
  if (!match) {
    // "a/2/2" and other chains: each slash halves unless a number follows
    let value = 1
    const head = /^(\d*)/.exec(text)![1]
    if (head) value = Number(head)
    for (const part of text.slice(head!.length).split('/').slice(1))
      value /= part ? Number(part) : 2
    return value
  }
  const num = match[1] ? Number(match[1]) : 1
  const slashes = match[2]!.length
  if (!slashes) return num
  if (match[3]) return num / Number(match[3]) / 2 ** (slashes - 1)
  return num / 2 ** slashes
}

export function endingNumbers(text: string): number[] {
  const out = new Set<number>()
  for (const part of text.split(',')) {
    const range = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part)
    if (!range) continue
    const from = Number(range[1])
    const to = range[2] ? Number(range[2]) : from
    for (let k = from; k <= to && k <= 16; k++) if (k >= 1) out.add(k)
  }
  return [...out].sort((a, b) => a - b)
}

/** A header P: play order: "AABB", "A2B", "(AB)3C", "A.B.A". */
export function expandOrder(text: string, report: ReportFn): string[] {
  let i = 0
  const s = text.replace(/[\s.]/g, '')
  const group = (): string[] => {
    const out: string[] = []
    while (i < s.length && s[i] !== ')') {
      let unit: string[]
      if (s[i] === '(') {
        i++
        unit = group()
        i++
      } else if (/[A-Za-z]/.test(s[i]!)) unit = [s[i++]!]
      else {
        report('dropped', `play order symbol "${s[i]}" in P:`)
        i++
        continue
      }
      const count = /^\d+/.exec(s.slice(i))
      const times = count ? Number(count[0]) : 1
      if (count) i += count[0].length
      if (!unit.length) continue
      if (out.length + times * unit.length > MAX_FORM)
        throw new Error(
          `ABC play order exceeds ${MAX_FORM} entries; split the tune before importing.`,
        )
      for (let k = 0; k < times; k++) out.push(...unit)
    }
    return out
  }
  return group()
}
