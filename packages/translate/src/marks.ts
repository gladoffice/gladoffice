// SPDX-License-Identifier: Apache-2.0
// A paragraph's marks (`<1>…</1>`, `<3/>`; docs/spec/translate-document.md, Keeping the formatting)
// as the tags the engine carries over to the words they belong to, and back: it may split, double
// or empty them, and the document takes each exactly once.
import type { EngineText } from './api'

const MARK = /<(\/?)(\d+)(\/?)>/g

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescape = (html: string) => html.replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all)

export function toEngine(text: string): EngineText {
  let html = ''
  let at = 0
  for (const mark of text.matchAll(MARK)) {
    html += escape(text.slice(at, mark.index))
    html += mark[1] ? '</b>' : `<${mark[3] ? 'img' : 'b'} i="${mark[2]}">`
    at = mark.index + mark[0].length
  }
  return at ? { text: html + escape(text.slice(at)), html: true } : { text, html: false }
}

/** what stands in a paragraph, in order: a mark's words, or (no `text`) a thing in the line */
interface Piece {
  /** the mark's number; 0: words outside the marks */
  n: number
  text?: string
}

/** The engine's answer with the marks of `source`, each once. */
export function fromEngine(source: string, html: string): string {
  const pieces = joined(read(html))
  const marks = [...source.matchAll(/<(\d+)(\/?)>/g)].map((m) => ({
    n: Number(m[1]),
    thing: !!m[2],
  }))
  // a mark that came back twice keeps its longest words
  const kept = new Map<number, Piece>()
  const length = (piece: Piece | undefined) => piece?.text?.trim().length ?? -1
  for (const piece of pieces)
    if (!kept.has(piece.n) || length(piece) > length(kept.get(piece.n))) kept.set(piece.n, piece)
  let line = joined(
    pieces.flatMap((piece): Piece[] =>
      kept.get(piece.n) === piece
        ? [piece]
        : piece.text === undefined
          ? []
          : [{ n: 0, text: piece.text }],
    ),
  )
  marks.forEach(({ n, thing }, i) => {
    if (line.some((piece) => piece.n === n)) return
    const before = i ? line.findIndex((piece) => piece.n === marks[i - 1]!.n) + 1 : 0
    line.splice(before, 0, thing ? { n } : { n, text: '' })
  })
  if (!/[\p{L}\p{N}]<\/\d+><\d+>[\p{L}\p{N}]/u.test(source)) line = wholeWords(line)
  return line
    .map(({ n, text }) => (text === undefined ? `<${n}/>` : n ? `<${n}>${text}</${n}>` : text))
    .join('')
}

function read(html: string): Piece[] {
  const pieces: Piece[] = []
  let open = 0
  for (const m of html.matchAll(/<b i="(\d+)">|<img i="(\d+)">|(<\/b>)|[^<]+/g)) {
    if (m[1]) open = Number(m[1])
    else if (m[2]) pieces.push({ n: Number(m[2]) })
    else if (m[3]) open = 0
    else pieces.push({ n: open, text: unescape(m[0]) })
  }
  return pieces
}

/** neighbours of one mark as one piece; what is between the marks goes to the words before it */
function joined(pieces: readonly Piece[]): Piece[] {
  const line: Piece[] = []
  for (const { n, text } of pieces) {
    const last = line.at(-1)
    if (text !== undefined && last?.text !== undefined && (n === 0 || n === last.n))
      last.text += text
    else line.push(text === undefined ? { n } : { n, text })
  }
  return line
}

const TAIL = /(?:[\p{L}\p{N}]|(?<=\p{N})[.,])+$/u
const HEAD = /^[\p{L}\p{N}](?:[\p{L}\p{N}%]|[.,](?=\p{N}))*/u
/** Chinese, Japanese and Thai have no spaces that would tell a word's ends */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u

/** A word whose parts got different marks goes to the one that holds more of it. */
function wholeWords(line: Piece[]): Piece[] {
  line.forEach((right, i) => {
    const left = line[i - 1]
    const tail = left?.text && TAIL.exec(left.text)?.[0]
    const head = right.text && HEAD.exec(right.text)?.[0]
    if (!tail || !head || UNSPACED.test(tail + head)) return
    const toLeft = tail.length >= head.length
    // no mark loses its last word
    if (toLeft ? !right.text!.slice(head.length).trim() : !left.text!.slice(0, -tail.length).trim())
      return
    if (toLeft) {
      left.text += head
      right.text = right.text!.slice(head.length)
    } else {
      right.text = tail + right.text!
      left.text = left.text!.slice(0, -tail.length)
    }
  })
  return line
}
