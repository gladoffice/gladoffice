// SPDX-License-Identifier: Apache-2.0
/**
 * Find and replace in a Word, Excel or PowerPoint file on the package itself, for a recipe's
 * `office-replace` (docs/spec/conversions.md, 10.9): over the runs of a paragraph or cell, each
 * run keeping its format. What is computed or bound stays, and is counted.
 */
import { calcOnLoad, type Kind } from '@gladoffice/ooxml-repair/hidden-data'
import { withoutFallbacks } from '@gladoffice/ooxml-repair/opc'
import { Pkg } from '@gladoffice/ooxml-repair/pkg'
import {
  attr,
  children,
  decode,
  escapeText,
  localName,
  removeEl,
  setAttr,
  textOf,
  touch,
  walk,
  type El,
} from '@gladoffice/ooxml-repair/xml'
import { decodeXlsxEscapes } from '@gladoffice/xlsx-gateway/gateway/xlsx-escapes'
import { isFallback, keepsItsText, LIST_FIELD, up, type OpenFields } from './office-texts'

/** elements around runs, whose words are the paragraph's own */
const AROUND = 'r|hyperlink|ins|moveTo|smartTag|customXml|sdt|sdtContent|dir|bdo'
/** elements that show nothing: a text goes on over them */
const UNSEEN =
  'rPr|pPr|sdtPr|sdtEndPr|smartTagPr|customXmlPr|rPh|phoneticPr|proofErr|bookmarkStart|bookmarkEnd|commentRangeStart|commentRangeEnd|permStart|permEnd|lastRenderedPageBreak|instrText|del|moveFrom'
const around = new RegExp(`^(?:${AROUND})$`)
const unseen = new RegExp(`^(?:${UNSEEN})$`)
const inLine = new RegExp(`^(?:t|${AROUND}|${UNSEEN})$`)

/** a text of a line, or null for a thing in it that no match goes over */
type Piece = { el: El; text: string } | null

/** the texts of a paragraph, or of a cell's string; `fields` are those open where it starts */
function piecesOf(parent: El, fields: OpenFields): Piece[] {
  return children(parent).flatMap((kid): Piece[] => {
    const name = localName(kid)
    const field = fields.at(-1)
    if (name === 'fldChar') {
      const type = attr(kid, 'w:fldCharType')
      if (type === 'begin') fields.push({ result: false, code: '' })
      else if (type === 'end') fields.pop()
      else if (field) field.result = true
      return [null]
    }
    if (name === 'instrText' && field && !field.result) field.code += textOf(kid)
    if (unseen.test(name)) return []
    if (around.test(name)) return keepsItsText(kid) ? [null] : piecesOf(kid, fields)
    if (name !== 't' || fields.some(({ result, code }) => !result || !LIST_FIELD.test(code)))
      return [null]
    const text = textOf(kid)
    // Word shows no spaces at the ends of a text that does not ask to keep them
    return [{ el: kid, text: kid.name === 'w:t' && !attr(kid, 'xml:space') ? text.trim() : text }]
  })
}

/** `_xHHHH_` is one character to Excel: no match may begin or end within it */
const ESCAPED = /_x[0-9a-f]{4}_/gi
const EXCEL_CELL_MAX = 32_767

/** Replaces in one line; how many. The first run of a match takes the new text. */
function replaceIn(pieces: Piece[], find: RegExp, replace: string, sheet: boolean): number {
  const line = pieces.map((piece) => piece?.text ?? '\n').join('')
  const safe = sheet ? line.replace(ESCAPED, (code) => '\n'.repeat(code.length)) : line
  const matches = [...safe.matchAll(find)]
  if (sheet && line.length + matches.length * replace.length > EXCEL_CELL_MAX) return 0
  for (const match of matches.reverse()) {
    const end = match.index + match[0].length
    let at = 0
    let words = replace
    for (const piece of pieces) {
      const from = at
      at += piece?.text.length ?? 1
      if (!piece || at <= match.index || from >= end) continue
      const { text } = piece
      const edited = text.slice(0, Math.max(0, match.index - from)) + words + text.slice(end - from)
      piece.el.kids = [escapeText(edited)]
      touch(piece.el)
      // the repair does not look at notes: a space at a run's end would go
      if (/^[wx]:t$/.test(piece.el.name) && edited !== edited.trim())
        setAttr(piece.el, 'xml:space', 'preserve')
      // `at` is counted before the text changes; the places of the matches before stay right
      piece.text = edited
      words = ''
    }
  }
  return matches.length
}

/** what a run or paragraph looks like, and a word's reading */
const FORMAT = /<((?:\w+:)?(?:rPr|pPr|rPh))\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\1>)/g
const TAG = /<(?:!--[\s\S]*?--|[^>]*)>/g
/** numbers that are places and sizes, not text */
const MEASURE = /<(?:wp|wp14|xdr):\w+>-?\d+(?=<\/)/g
const SHARED_CELL =
  /<(?:\w+:)?c\b[^>]*\st\s*=\s*["']s["'][^>]*>\s*<(?:\w+:)?v>\d+(?=<\/(?:\w+:)?v>)/g

/** all that a part says, its lines apart, for counting */
const plain = (xml: string): string =>
  decode(
    withoutFallbacks(xml)
      .replace(FORMAT, '')
      .replace(MEASURE, '')
      .replace(SHARED_CELL, '')
      .replace(TAG, (tag) => (inLine.test(/^<\/?(?:\w+:)?(\w+)/.exec(tag)?.[1] ?? '') ? '' : '\n')),
  )

/** a line break is `_x000a_` in a column's name and itself in its cell */
const columnName = (text: string) => decodeXlsxEscapes(text).replace(/\r\n?/g, '\n').toLowerCase()

/** The names of the tables' columns: Excel calls a file damaged whose header cells differ. */
const columnNames = (pkg: Pkg): Set<string> =>
  new Set(
    pkg
      .parts()
      .filter((part) => /^xl\/tables\//i.test(part))
      .flatMap((part) => pkg.xml(part) ?? [])
      .flatMap(walk)
      .filter((el) => localName(el) === 'tableColumn')
      .map((el) => columnName(decode(attr(el, 'name') ?? ''))),
  )

const hasMention = (comment: El) => children(comment).some((kid) => localName(kid) === 'mentions')

/** The authors that the old copies of threads with a mention have: `tc=` and the first comment's id. */
const mentionAuthors = (pkg: Pkg): Set<string> =>
  new Set(
    pkg
      .parts()
      .filter((part) => /^xl\/threadedComments\//i.test(part))
      .flatMap((part) => pkg.xml(part) ?? [])
      .flatMap(walk)
      .filter((el) => localName(el) === 'threadedComment' && hasMention(el))
      .map((el) => `tc=${attr(el, 'parentId') ?? attr(el, 'id')}`.toLowerCase()),
  )

/** the author of an Excel note's `text` */
function noteAuthor(text: El, root: El): string | undefined {
  const at = attr(text.parent!, 'authorId')
  const authors = children(root).find((el) => localName(el) === 'authors')
  const author = at && authors && children(authors)[Number(at)]
  return author ? textOf(author).toLowerCase() : undefined
}

const isLine = (el: El, kind: Kind): boolean =>
  /^(?:[wa]:p|p:text)$/.test(el.name) ||
  (kind === 'xlsx' &&
    (/^(?:x:)?(?:si|is|text)$/.test(el.name) ||
      (/^(?:x:)?c$/.test(el.name) && attr(el, 't') === 'str')))

/** The file with `find` replaced (its own bytes when nothing was), and how many places stay. */
export async function replaceOfficeText(
  bytes: Uint8Array,
  kind: Kind,
  { find, replace, matchCase }: { find: string; replace: string; matchCase: boolean },
): Promise<{ bytes: Uint8Array; replaced: number; left: number }> {
  const pattern = new RegExp(find.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'), matchCase ? 'gu' : 'giu')
  // eslint-disable-next-line no-control-regex -- the characters XML 1.0 does not allow
  const allowed = replace.replace(/[\0-\x08\v\f\x0e-\x1f]/g, '')
  const words = kind === 'xlsx' ? allowed.replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_') : allowed
  const pkg = Pkg.open(bytes)
  const columns = columnNames(pkg)
  const mentions = mentionAuthors(pkg)
  const count = (text: string) => text.match(pattern)?.length ?? 0
  let replaced = 0
  let left = pkg.allRels().filter(([, rel]) => rel.external && count(decode(rel.target)) > 0).length
  for (const part of pkg.parts()) {
    if (!/\.xml$/i.test(part) || /^(?:customXml|docProps|_rels|\[Content_Types\])/i.test(part))
      continue
    const said = count(plain(new TextDecoder().decode(pkg.bytesOf(part))))
    // a large sheet is not made a tree for nothing
    if (kind === 'xlsx' && !said) continue
    const root = pkg.xml(part)
    if (!root) continue
    let here = 0
    const fields = new Map<El, OpenFields>()
    for (const el of walk(root)) {
      if (!isLine(el, kind) || up(el, keepsItsText)) continue
      const story = up(el, (each) => each.name === 'w:txbxContent') ?? root
      if (!fields.has(story)) fields.set(story, [])
      // a computed cell's value, and the comments that are one text: Excel's threads, old PowerPoint's
      const whole =
        localName(el) === 'c'
          ? children(el).filter((kid) => localName(kid) === 'v')
          : localName(el) === 'text' && !children(el).length
            ? [el]
            : undefined
      // a mention names its place in the text; the thread's old copy stays with it
      if (whole?.[0] === el && hasMention(el.parent!)) continue
      if (mentions.size && localName(el) === 'text' && mentions.has(noteAuthor(el, root) ?? ''))
        continue
      const pieces =
        whole?.map((one) => ({ el: one, text: textOf(one) })) ?? piecesOf(el, fields.get(story)!)
      const text = pieces.map((piece) => piece?.text ?? '').join('')
      if (columns.has(columnName(text))) continue
      const done = replaceIn(pieces, pattern, words, kind === 'xlsx')
      if (!done) continue
      replaced += done
      if (!up(el, isFallback)) here += done
      // the reading of the old text
      for (const kid of children(el)) if (localName(kid) === 'rPh') removeEl(kid)
    }
    left += Math.max(0, said - here)
  }
  if (!replaced) return { bytes, replaced, left }
  if (kind === 'xlsx') calcOnLoad(pkg)
  return { bytes: await pkg.save(kind), replaced, left }
}
