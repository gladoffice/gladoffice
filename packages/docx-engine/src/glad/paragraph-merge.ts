// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// An edited paragraph keeps its original XML (docs/spec/docs-source-roundtrip.md, An edited
// paragraph): the run writer writes it as opened and as it is now, and only where those two
// differ do the new bytes take the place of the original's.
import { lcs } from '@gladoffice/platform/lcs'
import { decodeEntities } from '../parse-xml-text'
import { decodeSymbolText, isSymbolFont, symbolGlyph } from '../symbol-fonts'
import { attrsOfTag, closeOf, splitElement, tokens } from './block-revision-xml'
import { withDropdownText } from './dropdown-text'
import { firstElement } from './values'

/** an element round some of the text: a tracked change, a link, a control, a run, its text */
export type Frame = { name: string; open: string; close: string; last: number }
/** a character, an object, or what shows nothing (`key` ''), as it stands in the file; `mark`:
 * the end of a range (a bookmark, a comment, a permission, a move) by its name */
export type Item = { xml: string; path: readonly Frame[]; key: string; mark?: string }

const HOLDER =
  /^w:(?:r|t|delText|instrText|delInstrText|ins|del|moveFrom|moveTo|hyperlink|smartTag|customXml|fldSimple|dir|bdo|sdt)$/
export const TEXT = /^w:(?:t|delText|instrText|delInstrText)$/
const MARK =
  /^w:(bookmark|comment|perm|move|commentReference)(?:(?:From|To)?(?:Range)?(Start|End))?$/
/** shows nothing, and the writer writes none */
const SILENT = /^w:(?:proofErr|lastRenderedPageBreak|\w+Pr)$/
const CHARS: Record<string, string> = {
  'w:tab': '\t',
  'w:cr': '\n',
  'w:noBreakHyphen': '\u2011',
  'w:softHyphen': '\u00ad',
}
const BREAKS: Record<string, string> = { page: '\f', column: '\v' }

/** a picture with an older copy of it, which the reader takes for the picture alone */
const SHOWN_CHOICE =
  /^<mc:AlternateContent\b[^>]*>\s*<mc:Choice\b[^>]*>\s*<w:drawing\b(?:(?!<\/mc:Choice>)[^])*?<a:blip\b/
const UNSEEN = /^(?:w:fldChar|code|w:drawing$|w:pict$|w:object$|mc:AlternateContent$)/

/** the spaces of a field's code, which the writer may write otherwise than the file */
const CODE_SPACE = 'code '
const codeKey = (char: string) => (/\s/.test(char) ? CODE_SPACE : `code${char}`)

/** the pieces of a paragraph's XML in order; written out again they are the same bytes */
export function itemsOf(xml: string): Item[] {
  const items: Item[] = []
  let path: readonly Frame[] = []
  const names = new Map<string, string>()
  /** the begin of each field open here, '' once its separate has come */
  const fields: string[] = []
  const add = (text: string, key = '', mark?: string) => items.push({ xml: text, path, key, mark })
  const toks = tokens(xml)
  for (let i = 0; i < toks.length; i++) {
    const { kind, name, start, end } = toks[i]!
    const tag = xml.slice(start, end)
    const top = path.at(-1)
    if (kind === 'text' && top && TEXT.test(top.name)) {
      const code = top.name.endsWith('nstrText')
      const all = code || top.open.includes('xml:space="preserve"')
      const from = all ? 0 : tag.search(/[^ \t\r\n]|$/)
      const to = all ? tag.length : tag.search(/[ \t\r\n]*$/)
      for (const c of tag.matchAll(/&[^;]+;|[^]/gu)) {
        const char = decodeEntities(c[0])
        if (code) add(c[0], codeKey(char))
        else add(c[0], c.index >= from && c.index < to ? `char${char}` : '')
      }
      continue
    }
    if (kind === 'text' || kind === 'misc') {
      add(tag)
      continue
    }
    if (kind === 'close') {
      if (!top) return []
      if (top.name === 'w:fldSimple') add('', 'w:fldCharend')
      if (!items.at(-1)?.path.includes(top)) add('')
      path = path.slice(0, -1)
      i = top.last
      continue
    }
    const last = closeOf(toks, i)
    // not XML; every other element ends at or after `i`, so the reading only goes forward
    if (last < i) return []
    const attrs = attrsOfTag(tag)
    // a run opens with its properties, a control with all that stands before its content
    let child = i + 1
    while (toks[child] && /^#/.test(toks[child]!.name)) child++
    const first =
      name === 'w:sdt'
        ? toks.findIndex((tok, at) => at > i && at < last && tok.name === 'w:sdtContent')
        : name === 'w:r' && toks[child]?.name === 'w:rPr'
          ? closeOf(toks, child)
          : i
    if (kind === 'open' && HOLDER.test(name) && first >= i && toks[first]!.kind !== 'empty') {
      const close = xml.slice(
        toks[name === 'w:sdt' ? closeOf(toks, first) : last]!.start,
        toks[last]!.end,
      )
      path = [...path, { name, open: xml.slice(start, toks[first]!.end), close, last }]
      i = first
      if (name !== 'w:fldSimple') continue
      // the same pieces as the complex field the writer makes of it, with no bytes of their own
      add('', 'w:fldCharbegin')
      for (const char of attrs['w:instr'] ?? '') add('', codeKey(char))
      add('', 'w:fldCharseparate')
      continue
    }
    const whole = xml.slice(start, toks[last]!.end)
    const id = attrs['w:id'] ?? ''
    const [, range, side = ''] = MARK.exec(name) ?? []
    if (range) {
      const own = attrs['w:name'] ?? names.get(range + id) ?? id
      if (side === 'Start') names.set(range + id, own)
      add(whole, '', `${name}:${own}`)
    } else if (name === 'w:br')
      add(whole, `char${BREAKS[attrs['w:type']!] ?? (attrs['w:clear'] ? '\u001e' : '\n')}`)
    else if (CHARS[name]) add(whole, `char${CHARS[name]}`)
    else if (SHOWN_CHOICE.test(whole)) add(whole, 'w:drawing')
    else {
      const type = attrs['w:fldCharType']
      if (type === 'begin') fields.push(whole)
      else if (type === 'separate') fields.splice(-1, 1, '')
      const begin = type === 'end' && fields.pop()
      // Word leaves out the separate of a form field and a list's chosen entry, the writer does not
      if (begin) {
        add('', 'w:fldCharseparate')
        const [, chosen = ''] = /<w:t>([^<]*)/.exec(withDropdownText(begin)) ?? []
        for (const char of decodeEntities(chosen)) add('', `char${char}`)
      }
      add(whole, SILENT.test(name) ? '' : name + (type ?? ''))
    }
    i = last
  }
  return items
}

/** `items` as XML; null when a control or a simple field, one element, would become two */
export function written(items: readonly Item[]): string | null {
  let xml = ''
  const stack: Frame[] = []
  const opened = new Set<Frame>()
  for (const { xml: own, path } of [...items, { xml: '', path: [] }]) {
    let same = 0
    while (same < stack.length && stack[same] === path[same]) same++
    while (stack.length > same) xml += stack.pop()!.close
    for (const frame of path.slice(same)) {
      if (/^w:(?:sdt|fldSimple)$/.test(frame.name) && opened.has(frame)) return null
      opened.add(frame)
      stack.push(frame)
      xml += frame.open
    }
    xml += own
  }
  return xml
}

/** `items` with `xml:space` on each text that has come to begin or end with a `space`: else it
 * does not show */
export function spaceKept(items: readonly Item[], space: RegExp): Item[] {
  const shown = keyed(items)
  const spaced = new Set<Frame>()
  shown.forEach(({ key, path }, i) => {
    const top = path.at(-1)
    if (!space.test(key) || !top || !TEXT.test(top.name) || top.open.includes('xml:space=')) return
    if ([shown[i - 1], shown[i + 1]].some((item) => item?.path.at(-1) !== top)) spaced.add(top)
  })
  for (const frame of spaced) frame.open = frame.open.replace(/>$/, ' xml:space="preserve">')
  return items.filter(({ key, mark, path }) => key || mark || !path.some((f) => spaced.has(f)))
}

/** where a stretch begins that stands once in `x` and once in `y`, one amid them */
function landmark(x: readonly number[], y: readonly number[]) {
  const once = (ids: readonly number[]) => {
    const at = new Map<string, number>()
    for (let i = 0; i + 24 <= ids.length; i++) {
      const key = ids.slice(i, i + 24).join()
      at.set(key, at.has(key) ? -1 : i)
    }
    return at
  }
  const inY = once(y)
  const both = [...once(x)].map(([key, i]) => ({ i, j: inY.get(key) ?? -1 }))
  const marks = both.filter(({ i, j }) => i >= 0 && j >= 0)
  return marks[marks.length >> 1]
}

/** each of `a` with its like in `b`, in order: the longest common sequence by `keyOf` */
export function pairs(a: readonly Item[], b: readonly Item[], keyOf: (item: Item) => string) {
  const ids = new Map<string, number>()
  const idOf = (item: Item) => {
    const key = keyOf(item)
    if (!ids.has(key)) ids.set(key, ids.size)
    return ids.get(key)!
  }
  const [x, y] = [a.map(idOf), b.map(idOf)]
  const out = new Map<Item, Item>()
  const stretch = (p: number, q: number, n: number, m: number): void => {
    for (; n && m && x[p] === y[q]; n--, m--) out.set(a[p++]!, b[q++]!)
    while (n && m && x[p + n - 1] === y[q + m - 1]) out.set(a[p + --n]!, b[q + --m]!)
    if (n * m > 4e6) {
      const left = x.slice(p, p + n)
      const right = y.slice(q, q + m)
      const mark = landmark(left, right)
      if (!mark) {
        // Myers stores about 2d² integers and scans O(d × length) for d edits.
        const budget = Math.min(1400, Math.floor(4e6 / Math.max(n, m)))
        for (const [i, j] of lcs(left.map(String), right.map(String), budget))
          out.set(a[p + i]!, b[q + j]!)
        return
      }
      stretch(p, q, mark.i, mark.j)
      return stretch(p + mark.i, q + mark.j, n - mark.i, m - mark.j)
    }
    const w = m + 1
    const longest = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        longest[i * w + j] =
          x[p + i] === y[q + j]
            ? longest[(i + 1) * w + j + 1]! + 1
            : Math.max(longest[(i + 1) * w + j]!, longest[i * w + j + 1]!)
    for (let i = 0, j = 0; i < n && j < m;)
      if (x[p + i] === y[q + j]) out.set(a[p + i++]!, b[q + j++]!)
      else if (longest[(i + 1) * w + j]! >= longest[i * w + j + 1]!) i++
      else j++
  }
  stretch(0, 0, x.length, y.length)
  return new Map(a.flatMap((item) => (out.has(item) ? [[item, out.get(item)!]] : [])))
}

/** a frame as the writer writes it, without the number a tracked change is given */
const frameKey = ({ name, open }: Frame) =>
  TEXT.test(name)
    ? name
    : /^w:(?:ins|del|move)/.test(name)
      ? open.replace(/ w:id="[^"]*"/, '')
      : open
const kindOf = (item: Item) => item.key
const lookOf = ({ key, xml, path }: Item) =>
  [key, /^(?:char|code)/.test(key) ? '' : xml, ...path.map(frameKey)].join('\n')
const keyed = (items: readonly Item[]) => items.filter(kindOf)
/** what both sides must have */
const objects = (items: readonly Item[]) =>
  items.filter((item) => item.key && !item.mark && item.key !== CODE_SPACE)

/** the frames of the original beside the writer's, outermost first */
function framePairs(own: readonly Frame[], was: readonly Frame[]): { own?: Frame; was?: Frame }[] {
  const out: { own?: Frame; was?: Frame }[] = own.map((frame) => ({ own: frame }))
  let from = 0
  for (const frame of was) {
    const at = out.findIndex((pair, i) => i >= from && pair.own?.name === frame.name)
    if (at < 0) out.splice(from++, 0, { was: frame })
    else {
      out[at]!.was = frame
      from = at + 1
    }
  }
  return out
}

const sortOf = (item: Item) => /^(?:char|code)/.exec(item.key)?.[0]
const runOf = (item: Item) => item.path.find((frame) => frame.name === 'w:r')

/** whether text and the parts of a field stand in runs, no run in a run and no element in a text */
const isInRuns = (items: readonly Item[]) =>
  items.every(
    ({ xml, key, path }) =>
      !xml ||
      !/^(?:char|code|w:fldChar)/.test(key) ||
      (!(xml.startsWith('<') && TEXT.test(path.at(-1)?.name ?? '')) &&
        /^(?:w:(?!r )\w+ )*w:r (?:w:(?:t|\w+Text) )?$/.test(
          path.map((f) => `${f.name} `).join(''),
        )),
  )

/** the fields `items` begin and do not end */
const openFields = (items: readonly Item[]) =>
  items.reduce((n, { key }) => n + +(key === 'w:fldCharbegin') - +(key === 'w:fldCharend'), 0)

/** the marks of `items`, each with the number of pieces before it */
function marksOf(items: readonly Item[]): Map<string, number> {
  let n = 0
  return new Map(items.flatMap(({ key, mark }) => (key && n++, mark ? [[mark, n]] : [])))
}

/** whether the bookmark of this end has all that shows in the paragraph between its two ends */
function isRound(items: readonly Item[], mark: string): boolean {
  const marks = marksOf(items)
  const name = mark.replace(/^w:bookmark(?:Start|End):/, '')
  return (
    marks.get(`w:bookmarkStart:${name}`) === 0 &&
    marks.get(`w:bookmarkEnd:${name}`) === items.filter(({ key }) => key).length
  )
}

function keepComment(mark: string, was: Item[], carried: ReadonlySet<string>) {
  const id = mark.replace(/.*:/, '')
  const ref = `w:commentReference:${id}`
  return (
    !carried.has(id) &&
    !was.some((item) => item.mark === ref && item.path.some((f) => f.name === 'w:del'))
  )
}

/** a paragraph's own tag, its properties and the rest */
export function partsOf(pXml: string): [open: string, pPr: string, inner: string] {
  const { open, inner } = splitElement(pXml) ?? { open: pXml.replace(/\s*\/>$/, '>'), inner: '' }
  const lead = /^(\s*)<w:pPr[\s/>]/.exec(inner)?.[1]
  const pPr = lead === undefined ? '' : lead + firstElement(inner, 'w:pPr')
  return [open, pPr, inner.slice(pPr.length)]
}

/** the parts of a field that `items` ends without beginning it */
function strayParts(items: readonly Item[]): Item[] {
  let depth = 0
  return items.filter(({ key }) => {
    if (key === 'w:fldCharbegin') depth++
    else if (depth) depth -= key === 'w:fldCharend' ? 1 : 0
    else return /^(?:w:fldChar|code)/.test(key)
    return false
  })
}

/** each piece of the original with what the writer made of it: a drawing by its kind, as a chart is
 * not in the editor's model, and by its number where the writer kept those */
function readPairs(own: readonly Item[], was: readonly Item[]) {
  const nameOf = ({ key, xml }: Item, re: RegExp) =>
    /^(?:w:drawing|mc:AlternateContent)$/.test(key) ? `${key} ${re.exec(xml)?.[0]}` : key
  const kind = (item: Item) => nameOf(item, /<a:graphicData\b[^>]*/)
  const number = (item: Item) =>
    kind(item) + nameOf(item, /<wp:docPr\b[^>]*?\bid="[^"]*"/).replace(/^.*\s/, ' ')
  const numbers = new Set(own.map(number))
  return pairs(
    keyed(own),
    keyed(was),
    was.every((item) => numbers.has(number(item))) ? number : kind,
  )
}

/** each piece of the original by the one the writer made of it; null when they cannot be told */
function reading(inner: string, own: readonly Item[], was: readonly Item[]) {
  const wasOf = readPairs(own, was)
  const read = new Set(wasOf.values())
  const told =
    written(own) === inner &&
    objects(was).every((item) => read.has(item)) &&
    !own.some(
      (item) => (item.key.startsWith('char') && !wasOf.has(item)) || item.xml.startsWith('<w:pPr'),
    )
  return told ? wasOf : null
}

/** whether `opened`, as the writer writes it, has each character of the paragraph `original` */
export function isReadAs(original: string, opened: string): boolean {
  const inner = partsOf(original)[2]
  return !!reading(inner, itemsOf(inner), itemsOf(partsOf(opened)[2]))
}

/** the paragraph `original` with the edit that made `now` of `opened` */
export const editedParagraph = (
  original: string,
  opened: string | undefined,
  now: string,
  carried?: ReadonlySet<string>,
): string => {
  const merged = opened === undefined ? null : mergeParagraph(original, opened, now, carried)
  if (merged !== null) return merged
  const over = overParagraph(original, opened, now, carried)
  return isInRuns(itemsOf(partsOf(over)[2])) ? over : now
}

/**
 * `now` for an `original` that cannot be merged: written whole, and at its ends, starts first,
 * what only the original has: its ranges with their ids, its part of a field of another
 * paragraph, its empty controls and the objects the reader does not show. As in the merge, a
 * range the person took away, one `opened` had, does not come back; without `opened`, none does.
 */
export function overParagraph(
  original: string,
  opened: string | undefined,
  now: string,
  carried: ReadonlySet<string> = new Set(),
): string {
  const [open, , inner] = partsOf(original)
  const [, pPr, isInner] = partsOf(now)
  const [own, was, is] = [itemsOf(inner), itemsOf(partsOf(opened ?? now)[2]), itemsOf(isInner)]
  const [wasMarks, isMarks] = [marksOf(was), marksOf(is)]
  const wasOf = readPairs(own, was)
  const read = new Set(wasOf.values())
  const seen = objects(was).every((item) => read.has(item))
  const stray = new Set(strayParts(own))
  const held = pairs([...stray], strayParts(is), kindOf)
  const full = new Set(own.flatMap((item) => (item.key || item.mark ? item.path : [])))
  // a bookmark keeps the original's ids: its other end may be in another paragraph
  const bookmark = (item: Item) => /^w:bookmark\w+:(.*)/.exec(item.mark ?? '')?.[1]
  const names = new Set(own.map(bookmark))
  const ownXml = new Map(own.map((item) => [item.mark, item.xml]))
  const rest = is.flatMap((item) => {
    if (bookmark(item) === undefined || !names.has(bookmark(item)) || item.xml.includes('w:id=""'))
      return [item]
    return ownXml.has(item.mark) ? [{ ...item, xml: ownXml.get(item.mark)! }] : []
  })
  const extra = own.flatMap((item): Item[] => {
    const { key, mark, path } = item
    if (!key && !mark) {
      const empty = path.findIndex((frame) => frame.name === 'w:sdt' && !full.has(frame))
      const lost = empty >= 0 && !isInner.includes(path[empty]!.open)
      return lost ? [{ ...item, path: path.slice(empty) }] : []
    }
    const stays = mark
      ? !isMarks.has(mark) &&
        (mark.startsWith('w:comment')
          ? keepComment(mark, was, carried)
          : opened !== undefined && !wasMarks.has(mark))
      : stray.has(item)
        ? !held.has(item)
        : seen && !wasOf.has(item) && !/^(?:char|code|w:fldChar)/.test(key)
    return stays
      ? [{ ...item, path: path.filter((f) => f.name === 'w:r' || TEXT.test(f.name)) }]
      : []
  })
  const first = ({ key, mark = '' }: Item) =>
    /^w:\w+Start:/.test(mark) || /^(?:code|w:fldCharseparate)/.test(key)
  const [starts, ends] = [extra.filter(first), extra.filter((item) => !first(item))]
  return `${open}${pPr}${written(starts) ?? ''}${written(rest) ?? isInner}${written(ends) ?? ''}</w:p>`
}

const isChar = ({ key, path }: Item) =>
  key.startsWith('char') && !path.some((frame) => /^w:(?:del|moveFrom)$/.test(frame.name))
const FONTS = /<w:rFonts\b[^>]*\/>/
/** the symbol font of a run with these properties */
function symbolFontOf(rPr: string): string | undefined {
  const fonts = attrsOfTag(FONTS.exec(rPr)?.[0] ?? '')
  const font = fonts['w:ascii'] ?? fonts['w:hAnsi'] ?? fonts['w:eastAsia']
  return isSymbolFont(font) ? font : undefined
}
/** typed text is no symbol: in the font of one, Word would draw it as dingbats */
export const withoutSymbolFont = (rPr: string) => (symbolFontOf(rPr) ? rPr.replace(FONTS, '') : rPr)

/** the pieces of a paragraph for plain text, in which a symbol is the character the page shows */
function textItems(inner: string): Item[] {
  const items = itemsOf(inner)
  const decoded = (font: string, { key }: Item) =>
    decodeSymbolText(font, key.slice(4), { textGlyphsOnly: true })
  // the symbol font of each run; the reader shows its letters as symbols only when it can show all
  const fonts = new Map<Frame | undefined, string | undefined>()
  for (const item of items) {
    const run = item.key.startsWith('char') ? runOf(item) : undefined
    if (run && !fonts.has(run)) fonts.set(run, symbolFontOf(run.open))
    const font = fonts.get(run)
    if (font && decoded(font, item) === null) fonts.set(run, undefined)
  }
  return items.map((item) => {
    if (item.key === 'w:sym') {
      const { 'w:font': font = '', 'w:char': char = '' } = attrsOfTag(item.xml)
      const glyph = symbolGlyph(decodeEntities(font), char)
      return glyph === null ? item : { ...item, key: `char${glyph}` }
    }
    const font = item.key.startsWith('char') && fonts.get(runOf(item))
    return font ? { ...item, key: `char${decoded(font, item)}` } : item
  })
}
/** the text of a paragraph, less what is deleted in Track Changes */
export const textOf = (pXml: string) =>
  textItems(partsOf(pXml)[2])
    .flatMap((item) => (isChar(item) ? item.key.slice(4) : []))
    .join('')

/**
 * The paragraph `original` with the plain `text` typed in it: what stands beside the text stays,
 * the text of a field or control in the line becomes text alone. `write` makes a paragraph of a
 * text: all there is for an original that cannot be read piece by piece.
 */
export function typedParagraph(
  original: string,
  text: string,
  write: (text: string) => string,
  /** the comments that go */
  cut: ReadonlySet<string> = new Set(),
): string {
  const [open, pPr, inner] = partsOf(original)
  const own = textItems(inner)
  if (written(own) !== inner) return write(text)
  if (textOf(original) === text) return original
  // a field that begins or ends in another paragraph keeps its parts
  const isWhole = !openFields(own) && !strayParts(own).length
  const stays = (key: string) =>
    /^(?:$|char)/.test(key) || (UNSEEN.test(key) && !(isWhole && /^(?:code|w:fldChar)/.test(key)))
  const texts = new Set(own.filter(isChar).flatMap((item) => item.path))
  const held = (frame: Frame) => /^w:(?:sdt|fldSimple)$/.test(frame.name) && texts.has(frame)
  const isCut = ({ mark = '' }: Item) =>
    mark.startsWith('w:comment') && cut.has(mark.replace(/.*:/, ''))
  const items: Item[] = own.flatMap((item) =>
    stays(item.key) && !isCut(item)
      ? [{ ...item, path: item.path.filter((frame) => !held(frame)) }]
      : [],
  )
  const [chars, now] = [items.filter(isChar), [...text]]
  let [from, tail] = [0, 0]
  const more = () => Math.min(chars.length, now.length) - from - tail
  while (more() > 0 && chars[from]!.key === `char${now[from]}`) from++
  while (more() > 0 && chars.at(-1 - tail)!.key === `char${now.at(-1 - tail)}`) tail++
  const gone = chars.slice(from, chars.length - tail)
  // typed text looks like what it replaces, else like the text before it
  const near = chars[gone.length ? from : from - 1] ?? chars[from]
  const end = items.findIndex((item) => /^w:\w+End:/.test(item.mark ?? ''))
  const at = near ? items.indexOf(near) + +(near === chars[from - 1]) : end < 0 ? items.length : end
  const run = near?.path.flatMap((frame) => {
    const open = withoutSymbolFont(frame.open)
    return TEXT.test(frame.name) ? [] : open === frame.open ? [frame] : [{ ...frame, open }]
  })
  const holder = near?.path.find((frame) => TEXT.test(frame.name))
  // spaces at the ends of a text that did not show before it was typed in do not come to show
  const hidden = (item: Item) => !item.key && !item.mark && item.path.includes(holder!)
  if (holder && !holder.open.includes('xml:space='))
    holder.open = holder.open.replace(/>$/, ' xml:space="preserve">')
  const pathOf = (frame: Frame) => (TEXT.test(frame.name) ? holder : run) ?? frame
  const typed = keyed(itemsOf(partsOf(write(now.slice(from, now.length - tail).join('')))[2]))
  for (const item of typed) item.path = item.path.flatMap(pathOf)
  const all = [...items.slice(0, at), ...typed, ...items.slice(at)]
  const out = all.filter((item) => !gone.includes(item) && !hidden(item))
  const alive = new Set(out.flatMap((item) => (item.key || item.mark ? item.path : [])))
  const dead = new Set(keyed(own).flatMap((item) => item.path.filter((f) => !alive.has(f))))
  const rest = out.filter((item) => !item.path.some((frame) => dead.has(frame)))
  const result = written(spaceKept(rest, /^char $/))
  return result === null ? write(text) : `${open}${pPr}${result}</w:p>`
}

/** paragraphs as one, with the properties of the one at `at` */
export function joinedParagraph(paragraphs: readonly string[], at: number): string {
  if (paragraphs.length === 1) return paragraphs[0]!
  const [open, pPr] = partsOf(paragraphs[at]!)
  return `${open}${pPr}${paragraphs.map((xml) => partsOf(xml)[2]).join('')}</w:p>`
}

/**
 * The paragraph `original` with what differs between `opened` and `now`, the two as the writer
 * writes them. Null when the original cannot be told from `opened` piece by piece, or the edit
 * would cut a control or a simple field in two or change a link the original has as a field.
 * A comment whose text went stays unless another paragraph has it or its deletion was accepted.
 */
export function mergeParagraph(
  original: string,
  opened: string,
  now: string,
  carried: ReadonlySet<string> = new Set(),
): string | null {
  if (opened === now) return original
  const [pTag, pPr, inner] = partsOf(original)
  const [, wasPPr, wasInner] = partsOf(opened)
  const [, isPPr, isInner] = partsOf(now)
  const [own, was, is] = [itemsOf(inner), itemsOf(wasInner), itemsOf(isInner)]
  // Text bookmarks and comments move with edits. Paragraph anchors stay where Word put them.
  const [ownMarks, wasMarks, isMarks] = [marksOf(own), marksOf(was), marksOf(is)]
  const kept = ({ mark = '' }: Item) =>
    mark.startsWith('w:comment') && !isMarks.has(mark) && keepComment(mark, was, carried)
  // the writer puts an anchor at a point or in a field of a cell round the whole paragraph
  const isAnchor = (mark: string) =>
    ownMarks.has(mark) && isRound(was, mark) && isRound(is, mark) && !isRound(own, mark)
  const inline = new Set(
    [...was, ...is].flatMap((item) =>
      item.xml.startsWith('<w:bookmark') && item.xml.includes('w:id=""') && !isAnchor(item.mark!)
        ? item.mark!
        : [],
    ),
  )
  for (const item of [...own, ...was, ...is]) {
    const { mark } = item
    if (!mark) continue
    if (
      inline.has(mark) ||
      (mark.startsWith('w:comment') && ownMarks.get(mark) === wasMarks.get(mark) && !kept(item))
    )
      item.key = mark
  }

  // each piece of the original by the one the writer made of it, and that by what it is now
  const wasOf = reading(inner, own, was)
  if (!wasOf || written(is) !== isInner) return null
  const readFrames = new Set([...wasOf.keys()].flatMap((item) => item.path))
  for (const item of own)
    if (item.key === CODE_SPACE && !wasOf.has(item) && readFrames.has(item.path.at(-1)!))
      item.key = ''
  const isOf = pairs(keyed(was), keyed(is), lookOf)
  let [a, b] = [0, 0]
  for (const [from, to] of [...isOf, []]) {
    // between two pieces that stayed as they were: the same character with another look
    const [i, j] = [from ? was.indexOf(from, a) : was.length, to ? is.indexOf(to, b) : is.length]
    for (const pair of pairs(keyed(was.slice(a, i)), keyed(is.slice(b, j)), kindOf))
      isOf.set(...pair)
    ;[a, b] = [i + 1, j + 1]
  }
  for (const [mine, from] of wasOf)
    for (const { own: frame, was: link } of framePairs(mine.path, from.path))
      if (!frame && link!.name === 'w:hyperlink')
        if (!isOf.get(from)?.path.some((f) => frameKey(f) === frameKey(link!))) return null

  // what each run holds, when it is only text, tabs and breaks, or only a field's code
  const held = new Map<Frame | undefined, string | undefined>()
  for (const [run, sort] of keyed(own).map((item) => [runOf(item), sortOf(item)] as const))
    held.set(run, held.has(run) && held.get(run) !== sort ? '' : sort)
  /** the path of `item`, of now, beside `mine`: the original's frames as far as they are the same.
   * `typed` text joins only a run of text, and code one of code: all else has a run of its own */
  const pathBy = (mine: Item, item: Item, other: Item | undefined, typed = true) => {
    const path: Frame[] = []
    let extra: Frame[] = []
    let shared = 0
    const apart = typed && (!sortOf(item) || held.get(runOf(mine)) !== sortOf(item))
    for (const { own: frame, was: from } of framePairs(mine.path, wasOf.get(mine)!.path)) {
      if (apart && (frame ?? from)!.name === 'w:r') break
      if (!from) extra.push(frame!)
      else if (item.path[shared] && frameKey(item.path[shared]!) === frameKey(from)) {
        shared++
        if (frame) path.push(...extra.splice(0), frame)
      } else break
    }
    // a tab that stands in the file as a character has a text round it that the writer's has not
    extra = extra.filter(
      (frame) => other?.path.includes(frame) && !(typed && TEXT.test(frame.name)),
    )
    return { shared, path: [...path, ...extra, ...item.path.slice(shared)] }
  }

  const out: Item[] = []
  const lost: Item[] = []
  let fresh: Item[] = []
  let cursor = 0
  let last: Item | undefined
  // a simple field cannot begin or end inside itself
  let parted = false
  const upTo = (next: Item | undefined) => {
    const to = next ? own.indexOf(next, cursor) : own.length
    const between = own.slice(cursor, to)
    cursor = to + 1
    const gone = between.map((item) => wasOf.has(item))
    const [first, end] = [gone.indexOf(true), gone.lastIndexOf(true)]
    // typed text goes in place of what it replaces, or with the side whose look it has
    let withLast = 0
    const made = fresh.map((item, i) => {
      let best = { shared: -1, path: item.path }
      for (const mine of [between[first], last, next]) {
        if (!mine) continue
        const by = pathBy(mine, item, mine === last ? next : mine === next ? last : mine)
        if (by.shared <= best.shared) continue
        best = by
        if (mine === last && by.shared && first < 0) withLast = i + 1
      }
      if (item.key.startsWith('w:fldChar'))
        parted ||= best.path.some((frame) => frame.name === 'w:fldSimple')
      return { ...item, path: best.path }
    })
    fresh = []
    while (openFields(made.slice(0, withLast)) > 0 && withLast < made.length) withLast++
    out.push(...made.splice(0, withLast))
    between.forEach((item, i) => {
      if (i === first) out.push(...made.splice(0))
      // in deleted text only the ends of ranges, the parts of a field and a picture nobody saw stay
      const stays = item.mark || UNSEEN.test(item.key)
      const inside = i > first && i < end && !stays
      // An unmatched text marker has moved with its run or gone with it.
      const cut =
        item.mark &&
        (inline.has(item.mark) ||
          (wasMarks.has(item.mark) && !isMarks.has(item.mark) && !kept(item)))
      ;(gone[i] || inside || cut ? lost : out).push(item)
    })
    out.push(...made)
    last = next
    if (!next) return
    const from = wasOf.get(next)!
    const item = isOf.get(from)!
    const xml = from.xml === item.xml ? next.xml : item.xml
    // the separate Word left out only pairs with the writer's: what stood round it may be gone
    if (!xml && !next.path.some((frame) => frame.name === 'w:fldSimple')) return
    // a piece of a simple field writes nothing, so nothing goes round it
    out.push({ ...next, xml, path: next.xml ? pathBy(next, item, next, false).path : next.path })
  }
  const ownOf = new Map([...wasOf].map(([mine, from]) => [isOf.get(from), mine]))
  const before = new Set(isOf.values())
  for (const item of is)
    if (ownOf.has(item)) upTo(ownOf.get(item))
    else if (item.mark && inline.has(item.mark)) fresh.push(item)
    else if (item.mark ? !ownMarks.has(item.mark) && !wasMarks.has(item.mark) : item.key)
      if (!before.has(item)) fresh.push(item)
  upTo(undefined)
  if (parted) return null

  // a run, a link or a tracked change whose text went goes too, and a field without its begin; a
  // range's end in it stays
  const alive = new Set(out.flatMap((item) => (item.key || item.mark ? item.path : [])))
  const dead = new Set(
    own.flatMap((item) => (item.key ? item.path.filter((frame) => !alive.has(frame)) : [])),
  )
  for (const { xml, key, path } of lost)
    if (!xml && key === 'w:fldCharbegin') dead.add(path.at(-1)!)
  const result = written(
    spaceKept(out, /^char $/).flatMap((item) => {
      if (item.key || item.mark) return [{ ...item, path: item.path.filter((f) => !dead.has(f)) }]
      return item.path.some((frame) => dead.has(frame)) ? [] : [item]
    }),
  )
  if (result === null) return null
  const unread = (items: readonly Item[]) =>
    objects(items).filter((item) => !wasOf.has(item)).length
  const made = itemsOf(result)
  const [has, wants] = [objects(made), objects(is)]
  if (
    pairs(wants, has, kindOf).size < wants.length ||
    openFields(made) - openFields(is) !== openFields(own) - openFields(was) ||
    !isInRuns(made) ||
    has.length !== wants.length + unread(own) - unread(lost)
  )
    return null
  return `${pTag}${wasPPr === isPPr ? pPr : isPPr}${result}</w:p>`
}
