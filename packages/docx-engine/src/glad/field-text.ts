// SPDX-License-Identifier: Apache-2.0
// The text of a paragraph the page shows by its fields (a caption, a line of a table of contents),
// which comes back as a plain string: what was typed goes to its side of the fields' marks
// (docs/spec/docs-source-roundtrip.md, An edited paragraph).
import { escapeXmlText } from '../xml-utils'
import {
  itemsOf,
  pairs,
  partsOf,
  spaceKept,
  TEXT,
  written,
  type Frame,
  type Item,
} from './paragraph-merge'
import { runSides } from './run-sides'
import { firstElement } from './values'

type Texts = { left?: string; right?: string }
/** the new texts; `opened`: the ones the paragraph was shown with */
export type FieldTextPatch = Texts & { opened?: Texts }

const ELEMENTS: Record<string, string> = {
  '\u2011': '<w:noBreakHyphen/>',
  '\u00ad': '<w:softHyphen/>',
  '\t': '<w:tab/>',
  '\n': '<w:br/>',
}
const isText = (frame: Frame | undefined) => !!frame && TEXT.test(frame.name)
const isTab = (item: Item) => item.key === 'char\t' && !isText(item.path.at(-1))
const shows = ({ key, path }: Item) =>
  (path.at(-1)?.name === 'w:t' ? key.startsWith('char') : /^char[\u2011\u00ad]/.test(key)) &&
  !path.some((frame) => frame.name === 'w:del')
const textOf = (items: readonly Item[]) => items.map(({ key }) => key.slice(4)).join('')
const itemsOfText = (text: string): Item[] =>
  [...text].map((char) => ({ xml: '', path: [], key: `char${char}` }))

/** the pairs of two page numbers, each number of them whole: 45 and 34 share no 4 */
function numberPairs(was: readonly Item[], is: readonly Item[]) {
  const wholes = (items: readonly Item[]) => {
    const parts: Item[][] = []
    items.forEach((item, i) => {
      const inNumber = i && /^[\p{L}\p{N}]{2}/u.test(textOf(items.slice(i - 1, i + 1)))
      if (inNumber) parts.at(-1)!.push(item)
      else parts.push([item])
    })
    return new Map(parts.map((part) => [{ ...part[0]!, key: textOf(part) }, part]))
  }
  const [from, to] = [wholes(was), wholes(is)]
  const same = pairs([...from.keys()], [...to.keys()], ({ key }) => key)
  return new Map(
    [...same].flatMap(([a, b]) => from.get(a)!.map((item, i) => [item, to.get(b)![i]!] as const)),
  )
}

const RTL_OFF = /<w:rPr\s*\/>|<w:rtl\s[^>]*"(?:0|false|off)"\s*\/>/g
/** a run for right-to-left letters; one of the file's own right-to-left runs takes the others too */
function rtlRun(run: Frame): Frame {
  const open = run.open.replace(RTL_OFF, '')
  if (open.includes('<w:rtl')) return run
  const next = /<w:(?:cs|em|lang|eastAsianLayout|specVanish|oMath|rPrChange)\b|<\/w:rPr>/
  return {
    ...run,
    open: next.test(open)
      ? open.replace(next, (tag) => `<w:rtl/>${tag}`)
      : `${open}<w:rPr><w:rtl/></w:rPr>`,
  }
}

/** for each place between the items how deep in fields it is, their code deepest; and the places
 * after the last field that does not end here and before the end of one that does not begin here */
function fieldsOf(items: readonly Item[]) {
  const depth: number[] = []
  const open: { at: number; code: boolean }[] = []
  let to = items.length
  items.forEach(({ key }, i) => {
    depth.push(open.reduce((n, { code }) => n + (code ? 100 : 1), 0))
    if (key === 'w:fldCharbegin') open.push({ at: i, code: true })
    else if (key === 'w:fldCharseparate' && open.length)
      open[open.length - 1] = { at: i, code: false }
    else if (key === 'w:fldCharend' && !open.pop()) to = Math.min(to, i)
  })
  depth.push(open.length)
  return { depth, from: (open.at(-1)?.at ?? -1) + 1, to }
}

/** `xml`: the paragraph, with the tags of the content control that its block begins or ends */
export function patchFieldParagraphXml(xml: string, patch: FieldTextPatch): string {
  const paragraph = firstElement(xml, 'w:p')
  return xml.replace(paragraph, () => patchedParagraph(paragraph, patch))
}

function patchedParagraph(xml: string, patch: FieldTextPatch): string {
  const [open, pPr, inner] = partsOf(xml)
  const own = itemsOf(inner)
  if (written(own) !== inner) return xml
  const fields = fieldsOf(own)
  const gone = new Set<Item>()
  const put = new Map<number, Item[]>()
  /** the letters of the new texts that stand in right-to-left runs */
  const rtl = new Set<Item>()

  /** where text typed between the shown items `prev` and `next` goes, and what stands round it */
  const placeOf = (
    start: number,
    end: number,
    prev: number,
    next: number,
    isNumber?: boolean,
  ): [number, Frame[]] => {
    const cut = own.slice(prev < 0 ? start : prev, next < 0 ? end : next).filter((i) => gone.has(i))
    const depthOf = (i: number) => fields.depth[i]!
    if (cut.length) {
      const at = cut
        .map((item) => own.indexOf(item))
        .reduce((a, b) => ((isNumber ? depthOf(b) > depthOf(a) : depthOf(b) < depthOf(a)) ? b : a))
      return [at, [...own[at]!.path]]
    }
    const lo =
      prev >= 0
        ? prev + 1
        : fields.from <= (next < 0 ? end : next)
          ? Math.max(start, fields.from)
          : start
    const hi = next >= 0 ? next : fields.to >= lo ? Math.min(end, fields.to) : end
    const least = Math.min(...fields.depth.slice(lo, hi + 1))
    if (prev >= 0 && depthOf(lo) === least) return [lo, [...own[prev]!.path]]
    if (next >= 0 && depthOf(hi) === least) return [hi, [...own[next]!.path]]
    const at = fields.depth.indexOf(least, lo)
    // a run of its own beside the field, with the look of its mark, as in Word
    const [before, after] = [own[at - 1]?.path ?? [], own[at]?.path ?? []]
    const round = before.filter(
      (frame, i) => frame === after[i] && frame.name !== 'w:r' && !isText(frame),
    )
    const run = [before, after, own[prev]?.path ?? [], own[next]?.path ?? []]
      .flat()
      .find((frame) => frame.name === 'w:r')
    return [at, [...round, { name: 'w:r', open: '<w:r>', close: '</w:r>', last: 0, ...run }]]
  }

  const type = (typed: readonly Item[], [at, path]: [number, Frame[]]) => {
    const text = isText(path.at(-1))
      ? path.pop()!
      : { name: 'w:t', open: '<w:t>', close: '</w:t>', last: 0 }
    const rtlPath = path.map((frame) => (frame.name === 'w:r' ? rtlRun(frame) : frame))
    const items = typed.map((item) => {
      const { key } = item
      const element = ELEMENTS[key.slice(4)]
      const own = rtl.has(item) ? rtlPath : path
      return element
        ? { key, xml: element, path: own }
        : { key, xml: escapeXmlText(key.slice(4)), path: [...own, text] }
    })
    put.set(at, [...(put.get(at) ?? []), ...items])
  }

  const edit = (start: number, end: number, now: string, opened?: string, isNumber?: boolean) => {
    const shown = own.slice(start, end).filter(shows)
    const [was, is] = [opened === undefined ? shown : itemsOfText(opened), itemsOfText(now)]
    const sides = runSides(now, /<w:bidi\b(?![^>]*"(?:0|false|off)")/.test(pPr))
    let offset = 0
    for (const item of is) {
      if (sides[offset] === 'r') rtl.add(item)
      offset += item.key.length - 4
    }
    const wasOf = pairs(shown, was, (item) => item.key)
    const isOf = isNumber ? numberPairs(was, is) : pairs(was, is, (item) => item.key)
    const ownOf = new Map([...wasOf].map(([item, from]) => [isOf.get(from), item]))
    const before = new Set(isOf.values())
    for (const [item, from] of wasOf) if (!isOf.has(from)) gone.add(item)
    if (!shown.length && is.length) {
      // an empty text element is where the text goes
      const at = own.findIndex(
        ({ key, path }, i) =>
          i >= start && i < end && (key === 'w:t' || path.at(-1)?.name === 'w:t'),
      )
      if (at >= 0) {
        const { key, xml: empty, path } = own[at]!
        const text = { name: 'w:t', open: empty.replace(/\s*\/>$/, '>'), close: '</w:t>', last: 0 }
        if (key) gone.add(own[at]!)
        type(is, [at, key ? [...path, text] : [...path]])
        return
      }
    }
    let prev = -1
    let typed: Item[] = []
    for (const item of [...is, undefined]) {
      const mine = item && ownOf.get(item)
      if (item && !mine) {
        if (!before.has(item)) typed.push(item)
        continue
      }
      const next = mine ? own.indexOf(mine, prev + 1) : -1
      if (typed.length) type(typed, placeOf(start, end, prev, next, isNumber))
      typed = []
      prev = next
    }
  }

  // as the reader shows a line of a table of contents: the page number stands after the last tab,
  // and a short text before the first of several is the line's own number
  const tabs = own.flatMap((item, i) => (isTab(item) ? [i] : []))
  const isWhole = patch.opened?.left === textOf(own.filter(shows)).trim()
  const end = isWhole ? own.length : (tabs.at(-1) ?? own.length)
  const hasNumber =
    tabs.length > 1 && /^\S{1,15}$/.test(textOf(own.slice(0, tabs[0]).filter(shows)).trim())
  if (patch.left !== undefined)
    edit(hasNumber && !isWhole ? tabs[0]! + 1 : 0, end, patch.left, patch.opened?.left)
  if (patch.right !== undefined && tabs.length)
    edit(tabs.at(-1)! + 1, own.length, patch.right, patch.opened?.right, true)

  const out = [...own, undefined].flatMap((item, i) => [
    ...(put.get(i) ?? []),
    ...(item && !gone.has(item) ? [item] : []),
  ])
  return `${open}${pPr}${written(spaceKept(out, /^char[\s\u200b]/)) ?? inner}</w:p>`
}
