// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: typing and new looks written into the paragraphs and runs a text body
// has (docs/spec/pptx-mapping.md, A changed shape keeps its own XML).
import type { TextElement } from '@gladoffice/artboard/model'
import {
  child,
  children,
  escapeText,
  insertChild,
  make,
  parse,
  removeEl,
  serialize,
  textOf,
  touch,
  walk,
  type El,
} from '@gladoffice/ooxml-repair/xml'
import { lcs } from '@gladoffice/platform/lcs'
import {
  generateParagraphXml,
  ommlToText,
  type Paragraph,
  type TextRun,
} from '@gladoffice/pptx-engine'
import { carry, insertedFirst, parseIn, put } from './carry'
import { effectXml } from './export-shapes'
import { paragraphs, withRunEffects } from './export-text'

/** the properties of a run or paragraph as the export writes them, and a run's link */
interface Look {
  key: string
  props?: El
  href?: string
}
/** One letter, soft break (`\v`) or end of a paragraph (`\n`) of a text, with its look. The end of
 * a paragraph has the look of its last letter, or of what is typed into an empty one. */
interface Letter {
  c: string
  look: Look
  /** on the end of a paragraph: the paragraph's own properties */
  own?: Look
}
/** The letters a text body has, each with the run, break or paragraph that holds it. */
type Held = { c: string; el: El }

/** Writes a run's link to `href` in the file, as `a:hlinkClick`. */
export type LinkXml = (href: string) => string | undefined

const lookOf = (paragraph: Paragraph, glow: string, tag: string): Look => {
  const xml = generateParagraphXml(paragraph)
  const root = parse(glow ? withRunEffects(xml, glow) : xml)!.root
  const props = child(tag === 'a:rPr' ? child(root, 'a:r')! : root, tag)
  return { key: props ? serialize(props) : '', ...(props ? { props } : {}) }
}

function lettersOf(el: TextElement): Letter[] {
  const glow = el.glow ? effectXml({ glow: el.glow }) : ''
  const out: Letter[] = []
  for (const p of paragraphs(el, (href) => href, false)) {
    let look: Look = { key: '' }
    for (const { text, hyperlink, ...run } of p.runs) {
      if (text === '\n') {
        out.push({ c: '\v', look })
        continue
      }
      look = lookOf({ runs: [{ ...run, text: '-' } as TextRun] }, glow, 'a:rPr')
      if (hyperlink) look = { ...look, key: `${look.key}\n${hyperlink}`, href: hyperlink }
      for (const c of text) out.push({ c, look })
    }
    out.push({ c: '\n', look, own: lookOf({ ...p, runs: [] }, '', 'a:pPr') })
  }
  return out
}

const heldBy = (el: El): string | null => {
  if (el.name === 'a:r' || el.name === 'a:fld') return children(el, 'a:t').map(textOf).join('')
  if (el.name === 'a:br') return '\v'
  // an equation reads as the engine reads it, and goes or stays as a whole
  const math = walk(el).find((k) => k.name === 'a14:m')
  if (!math) return null
  const fallback = walk(el).find((k) => k.name === 'mc:Fallback')
  const words = fallback && walk(fallback).filter((k) => k.name === 'a:t')
  return words?.map(textOf).join('') || ommlToText(serialize(math))
}
const PROPS = new Set(['a:pPr', 'a:endParaRPr'])

/** null when the body has something that is none of these */
function heldIn(body: El): Held[] | null {
  const out: Held[] = []
  for (const p of children(body, 'a:p')) {
    for (const el of children(p)) {
      if (PROPS.has(el.name)) continue
      const text = heldBy(el)
      if (text === null) return null
      for (const c of text) out.push({ c, el })
    }
    out.push({ c: '\n', el: p })
  }
  return out
}
const spelled = (letters: { c: string }[]) => letters.map(({ c }) => c).join('')

/** The text of a `p:txBody`: `\v` for a soft break, `\n` after every paragraph; null when it has
 * something that is not text. */
export const bodyText = (body: El) => {
  const held = heldIn(body)
  return held && spelled(held)
}

const alike = (a: Letter, b: Letter) =>
  a.c === b.c && a.look.key === b.look.key && a.own?.key === b.own?.key
const looksAlike = (a: Letter, b: Letter) =>
  a.own && b.own ? a.own.key === b.own.key : a.look.key === b.look.key

/** where each word and each other letter starts */
const words = (letters: Letter[]) =>
  letters.flatMap(({ c }, i) => (i && /\w/.test(c) && /\w/.test(letters[i - 1]!.c) ? [] : [i]))

/** Which letter of `was` each letter of `now` is, or, for a `fresh` one, which it takes its
 * formatting from (docs/spec/pptx-mapping.md, A changed shape keeps its own XML, Text). */
function sources(was: Letter[], now: Letter[]): { at: number; fresh: boolean }[] {
  const out: { at: number; fresh: boolean }[] = []
  const keys = (letters: Letter[], starts: number[]) =>
    starts.map((a, i) =>
      letters
        .slice(a, starts[i + 1])
        .map((l) => `${l.c}${l.look.key}${l.own?.key ?? ''}`)
        .join('\0'),
    )
  const [a, b] = [words(was), words(now)]
  const isEnd = (l: Letter | undefined) => l?.c === '\n'
  /** a letter, or the end of an empty paragraph, which says how its text would look */
  const isText = (i: number) => (isEnd(was[i]) ? i === 0 || isEnd(was[i - 1]) : was[i]!.c !== '\v')
  const near = (at: number, fits: (i: number) => boolean) =>
    was.flatMap((_, i) => (fits(i) ? [i] : [])).sort((x, y) => Math.abs(x - at) - Math.abs(y - at))

  const gap = (lo: number, hi: number, from: number, to: number) => {
    for (const fits of [alike, (x: Letter, y: Letter) => x.c === y.c]) {
      while (lo < hi && from < to && fits(was[lo]!, now[from]!))
        out[from++] = { at: lo++, fresh: false }
      while (lo < hi && from < to && fits(was[hi - 1]!, now[to - 1]!))
        out[--to] = { at: --hi, fresh: false }
    }
    const gone = was.slice(lo, hi).map((_, i) => lo + i)
    for (let j = from; j < to; j++) {
      const letter = now[j]!
      const first = j === 0 || now[j - 1]!.c === '\n' || now[j - 1]!.c === '\v'
      if (!first && j > from && !isEnd(letter) && looksAlike(now[j - 1]!, letter)) {
        out[j] = out[j - 1]!
        continue
      }
      let of = near(lo, (i) => isEnd(was[i]))
      if (isEnd(letter)) {
        const added = now.slice(from, j).some(isEnd) || from === 0 || isEnd(now[from - 1])
        of = [...of.filter((i) => i < lo === added), ...of]
      } else
        of = [
          ...gone.filter(isText),
          ...(first ? [] : [out[j - 1]!.at]),
          ...(now.slice(j, to).some(isEnd) ? near(lo, (i) => i < lo && isText(i)) : []),
          ...(hi < was.length && isText(hi) ? [hi] : []),
          ...near(lo, isText),
        ]
      const at = of.find((i) => looksAlike(was[i]!, letter)) ?? of[0] ?? 0
      out[j] = { at, fresh: true }
    }
  }
  let [lo, from] = [0, 0]
  for (const [x, y] of lcs(keys(was, a), keys(now, b))) {
    gap(lo, a[x]!, from, b[y]!)
    ;[lo, from] = [a[x + 1] ?? was.length, b[y + 1] ?? now.length]
    for (let i = a[x]!, j = b[y]!; i < lo; i++, j++) out[j] = { at: i, fresh: false }
  }
  gap(lo, was.length, from, now.length)
  return out
}

const copyOf = (el: El, parent: El) => make(parent, serialize(el))
/** the properties of a run or of an empty paragraph, as those of another */
const propsAs = (tag: string, el: El | undefined) =>
  el
    ? serialize(el).replace(/^<[\w:]+|<\/[\w:]+>$/g, (m) =>
        m[1] === '/' ? `</${tag}>` : `<${tag}`,
      )
    : `<${tag}/>`

/** a stretch of letters that have one run and one look */
interface Piece {
  held: El
  was: Look
  now: Look
  text: string
  /** typed beside a field or an equation, whose look it takes: no letter of it */
  typed: boolean
}

/** The run, break or field a piece is: the one there is when nothing of it changed. */
function runOf(piece: Piece, parent: El, link: LinkXml): El | null {
  const { held, was, now, text, typed } = piece
  const whole = !typed && heldBy(held) === text
  if (whole && (was.key === now.key || text === '\v')) return held
  const run = held.name === 'a:r' || (held.name === 'a:fld' && whole)
  // an equation has no look of its own to take, and is not typed into
  if (!run && held.name !== 'a:fld' && held.name !== 'a:p') return whole ? held : null
  const props = child(held, held.name === 'a:p' ? 'a:endParaRPr' : 'a:rPr')
  const made = run
    ? copyOf(held, parent)
    : make(parent, `<a:r>${propsAs('a:rPr', props)}<a:t></a:t></a:r>`)
  const own = child(made, 'a:rPr') ?? insertedFirst(made, '<a:rPr/>')
  carry(own, was.props, now.props)
  if (was.href !== now.href || held.name === 'a:p') {
    const old = child(own, 'a:hlinkClick')
    if (old) removeEl(old)
    const markup = now.href && link(now.href)
    if (markup) put(own, markup)
  }
  if (run && !props && serialize(own) === '<a:rPr/>') removeEl(own)
  const t = child(made, 'a:t')!
  if (textOf(t) !== text) {
    t.kids = [escapeText(text)]
    if (t.open.endsWith('/>')) [t.open, t.close] = ['<a:t>', '</a:t>']
    touch(t)
  }
  return made
}

/** Writes the text and the looks of `el` into `body`, a `p:txBody` or a cell's `a:txBody` that
 * says what `was` does. False, with the body in any state, when it has no sure place there. */
export function carryText(body: El, el: TextElement, was: TextElement, link: LinkXml): boolean {
  const [before, after] = [lettersOf(was), lettersOf(el)]
  if (before.length === after.length && before.every((l, i) => alike(l, after[i]!))) return true
  const held = heldIn(body)
  // where no line has a look of its own, the model does not say which line ends are soft breaks
  const says = (l: Held, i: number) =>
    before[i]!.c === l.c || (l.c === '\v' && before[i]!.c === '\n')
  if (held?.length !== before.length || !held.every(says)) return false
  const propsIn = ({ el }: Held) => children(el, 'a:rPr').map(serialize).join('')
  const opened = held.map(propsIn)
  const from = sources(before, after)
  // such a break stays one while a line of its paragraph follows it, and the lines on both sides
  // look alike or as they did: a paragraph's space before is its first line's alone
  let next = after.length
  for (let j = after.length - 1; j >= 0; j--) {
    const { own, look } = after[j]!
    const { at, fresh } = from[j]!
    if (!own) continue
    const line = from.slice(j + 1, next + 1)
    const [key, below] = [own.key, after[next]?.own?.key]
    next = j
    if (fresh || held[at]!.c !== '\v') continue
    const end = held.findIndex((l, i) => i > at && l.c === '\n')
    const [was, wasBelow] = [before[at]!, before.find((l, i) => i > at && l.own)!].map(
      (l) => l.own!.key,
    )
    const alike = key === below && (was === wasBelow || below === wasBelow)
    // a line joined to the first one has that one's space
    const start = spelled(held.slice(0, at)).lastIndexOf('\n') + 1
    const first = before.find((l, i) => i >= start && l.own)!.own!.key
    const joined = !from.some((l, i) => after[i]!.own && !l.fresh && l.at >= start && l.at < at)
    const asOpened = (key === was || (joined && key === first)) && below === wasBelow
    if (line.some((l) => l.at > at && l.at <= end) && (alike || asOpened))
      after[j] = { c: '\v', look, own }
  }
  const made: El[] = []
  let pieces: Piece[] = []
  for (const [j, { c, look, own }] of after.entries()) {
    const { at, fresh } = from[j]!
    const [source, old] = [held[at]!, before[at]!]
    if (c !== '\n') {
      const last = pieces.at(-1)
      const el = c !== '\v' || source.c === c ? source.el : make(body, '<a:br/>')
      const typed = fresh && !['a:r', 'a:br'].includes(el.name)
      if (last?.held === el && last.now.key === look.key && last.typed === typed) last.text += c
      else pieces.push({ held: el, was: old.look, now: look, text: c, typed })
      continue
    }
    const p = source.c === '\n' ? source.el : source.el.parent!
    const runs = pieces.map((piece) => runOf(piece, body, link))
    pieces = []
    if (runs.some((r) => !r)) return false
    const there = children(p).filter((k) => !PROPS.has(k.name))
    const kept = runs.length === there.length && runs.every((r, i) => r === there[i])
    const sameProps = old.own!.key === own!.key
    if (kept && sameProps && old.look.key === look.key && !made.includes(p)) {
      made.push(p)
      continue
    }
    const copy = make(body, serialize(p).replace(/^(<[^>]*?)\/>$/, '$1></a:p>'))
    for (const k of children(copy)) if (!PROPS.has(k.name)) removeEl(k)
    if (!sameProps)
      carry(child(copy, 'a:pPr') ?? insertedFirst(copy, '<a:pPr/>'), old.own!.props, own!.props)
    let end = child(copy, 'a:endParaRPr')
    if (!runs.length && !end) {
      const last = there.filter((k) => child(k, 'a:rPr')).at(-1)
      end = make(copy, propsAs('a:endParaRPr', last && child(last, 'a:rPr')))
      insertChild(copy, end, copy.kids.length)
    }
    if (!runs.length && end)
      for (const prop of children(end))
        if (prop.name === 'a:hlinkClick' || prop.name === 'a:hlinkMouseOver') removeEl(prop)
    if (end) carry(end, old.look.props, look.props)
    const first = child(copy, 'a:pPr')
    const index = first ? copy.kids.indexOf(first) + 1 : 0
    for (const [i, r] of runs.entries()) insertChild(copy, r!, index + i)
    made.push(copy)
  }
  const place = body.kids.indexOf(children(body, 'a:p')[0]!)
  for (const p of children(body, 'a:p')) removeEl(p)
  for (const [i, p] of made.entries()) insertChild(body, p, place + i)

  // what was written reads back as asked, and every letter that did not change is as it was
  const names = [...body.scope].map(([p, ns]) => ` ${p ? `xmlns:${p}` : 'xmlns'}="${ns}"`)
  const again = heldIn(parseIn(`<part${names.join('')}>`, serialize(body))!)
  return (
    !!again &&
    spelled(again) === spelled(after) &&
    after.every((l, j) => {
      const { at, fresh } = from[j]!
      const text = l.c !== '\n' && !fresh && alike(l, before[at]!)
      return !text || propsIn(again[j]!) === opened[at]
    })
  )
}
