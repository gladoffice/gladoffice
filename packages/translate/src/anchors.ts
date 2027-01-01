// SPDX-License-Identifier: Apache-2.0
// The marks of a paragraph in Chinese, Japanese and Thai. The engine carries tags over word by word,
// and takes a sentence without spaces for one word, so one format would get all of it. Here the
// sentence goes without its formats, each format's words also go alone, and where these stand in the
// sentence the format is. A thing in the line goes as `[3]`, which the models leave in its place.
import type { Asked, EngineText } from './api'

interface Mark {
  n: number
  /** its words; absent: a thing in the line */
  text?: string
}
/** a stretch of the translated line: a mark, or (no `n`) words no mark claimed yet */
interface Stretch {
  n?: number
  text?: string
}

export const isUnspaced = (lang: string) => /^(?:zh|ja|th)/.test(lang)

/** punctuation and spaces around words, but the per cent sign of a number */
const EDGES = /^(?:\s|[^\P{P}%％])+|(?:\s|[^\P{P}%％])+$/gu
const plain = (text: string): EngineText => ({ text, html: false })

/** null: the text has numbers in brackets of its own, or no marks */
export function anchored(source: string): Asked | null {
  const marks = [...source.matchAll(/<(\d+)(?:\/>|>(.*?)<\/\1>)/g)].map((m): Mark =>
    m[2] === undefined ? { n: Number(m[1]) } : { n: Number(m[1]), text: m[2] },
  )
  if (!marks.length || /\[\s*\d+\s*\]/.test(source)) return null
  const spoken = marks.filter(({ text }) => /[\p{L}\p{N}]/u.test(text ?? ''))
  return {
    texts: [
      plain(marks.map(({ n, text }) => text ?? ` [${n}] `).join('')),
      ...spoken.map(({ text }) => plain(text!.trim())),
    ],
    join([line, ...alone]) {
      const words = new Map(spoken.map(({ n }, i) => [n, alone[i]!.replace(EDGES, '')]))
      return withMarks(line!, marks, words) ?? ''
    },
  }
}

/** null: a thing in the line was lost or doubled, so the text goes in pieces (device.ts) */
function withMarks(line: string, marks: readonly Mark[], words: Map<number, string>) {
  let stretches: Stretch[] = [{ text: line }]
  /** gives the first unclaimed place of `found` to a mark */
  const claim = (
    n: number,
    find: (text: string) => [at: number, length: number],
    thing = false,
  ) => {
    for (const [i, { n: taken, text }] of stretches.entries()) {
      if (taken !== undefined) continue
      const [at, length] = find(text!)
      if (at < 0) continue
      const rest = [text!.slice(0, at), text!.slice(at + length)].map((text) => ({ text }))
      const mark = thing ? { n } : { n, text: text!.slice(at, at + length) }
      stretches.splice(i, 1, rest[0]!, mark, rest[1]!)
      stretches = stretches.filter((each) => each.text !== '')
      return true
    }
    return false
  }

  for (const { n } of marks.filter(({ text }) => text === undefined)) {
    const place = new RegExp(` ?\\[ ?${n} ?\\] ?`)
    const find = (text: string): [number, number] => {
      const m = place.exec(text)
      return m ? [m.index, m[0].length] : [-1, 0]
    }
    if (!claim(n, find, true) || claim(n, find, true)) return null
  }
  // the longest first, so that a short one is not found inside it; a single letter says nothing
  const claimed = new Set<number>()
  for (const [n, found] of [...words].sort((a, b) => b[1].length - a[1].length))
    if (found.length > 1 && claim(n, (text) => [text.indexOf(found), found.length])) claimed.add(n)

  // Formats alternate: every second mark is the paragraph's own format, the one with more text that
  // was not found. What no mark claimed is given to those, in order, never to a lost bold word.
  const texts = marks.filter(({ text }) => text !== undefined)
  const lost = [0, 1].map((odd) => texts.filter(({ n }, i) => i % 2 === odd && !claimed.has(n)))
  const size = (list: readonly Mark[]) => list.reduce((sum, { text }) => sum + text!.length, 0)
  const free = (size(lost[1]!) > size(lost[0]!) ? lost[1]! : lost[0]!).map(({ n }) => n)
  for (const stretch of stretches)
    if (stretch.n === undefined && free.length) stretch.n = free.shift()!
  const missing = texts.filter(({ n }) => !stretches.some((stretch) => stretch.n === n))
  return [...stretches, ...missing.map(({ n }) => ({ n, text: '' }))]
    .map(({ n, text }) =>
      n === undefined ? text : text === undefined ? `<${n}/>` : `<${n}>${text}</${n}>`,
    )
    .join('')
}
