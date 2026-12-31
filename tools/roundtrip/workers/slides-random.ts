// SPDX-License-Identifier: Apache-2.0
// Random ordinary edits of a deck (tools/roundtrip/README.md, Random edits), as the Slides
// editor leaves them in its document. What must hold: the saved file imports as the deck the
// editor showed, a slide the edits left with not a value changed.
import type { ArtboardDocument, CanvasElement, Page } from '@gladoffice/artboard/model'
import type { Random } from './random'

/* eslint-disable @typescript-eslint/no-explicit-any -- the checked checkout's modules are loaded by path */
type Any = any

const id = (r: Random) => `rt${r.int(1e9).toString(36)}`
const editable = (el: CanvasElement) => !el.locked && !el.master && !el.hidden
const own = (page: Page) => page.elements.filter(editable)
const one = (
  doc: ArtboardDocument,
  r: Random,
  wants: (el: CanvasElement) => boolean = () => true,
) => {
  const page = r.pick(doc.pages)
  const found = page && own(page).filter(wants)
  return found?.length ? { page, el: r.pick(found) as Any } : null
}
const typable = (el: CanvasElement) => el.type === 'text' && !el.field && !(el as Any).calc
const renamed = (el: CanvasElement, r: Random): CanvasElement => ({
  ...el,
  id: id(r),
  ...(el.type === 'group' ? { children: el.children.map((child) => renamed(child, r)) } : {}),
})
const paragraphsOf = (el: Any): Any[] =>
  el.paragraphs?.length
    ? el.paragraphs
    : el.text.split('\n').map((text: string) => ({ runs: [{ text }] }))

type Edit = (doc: ArtboardDocument, r: Random, text: Any) => boolean

const EDITS: Record<string, Edit> = {
  move: (doc, r) => {
    const at = one(doc, r)
    if (!at) return false
    at.el.x += 7 + r.int(40)
    at.el.y += 5 + r.int(40)
    return true
  },
  resize: (doc, r) => {
    const at = one(doc, r, (el) => ['image', 'shape'].includes(el.type))
    if (!at) return false
    at.el.width = Math.round(at.el.width * 1.25) + 3
    at.el.height = Math.round(at.el.height * 0.75) + 3
    return true
  },
  rotate: (doc, r) => {
    // a PowerPoint chart has no rotation
    const at = one(
      doc,
      r,
      (el) => ['image', 'shape', 'text'].includes(el.type) && !(el as Any).chart,
    )
    if (at) at.el.rotation = r.pick([15, 90, 200])
    return !!at
  },
  type: (doc, r, text) => {
    const at = one(doc, r, typable)
    if (!at) return false
    const paragraphs = structuredClone(paragraphsOf(at.el))
    const run = r.pick(r.pick(paragraphs).runs as Any[])
    // whole characters: a caret never stands inside an emoji
    const chars = [...run.text]
    chars.splice(r.int(chars.length + 1), 0, r.pick([' new ', '漢字', 'a & <b>', 'é']))
    run.text = chars.join('')
    text.setParagraphs(at.el, paragraphs)
    return true
  },
  bold: (doc, r, text) => {
    const at = one(doc, r, (el) => typable(el) && !!(el as Any).text)
    if (!at) return false
    const paragraphs = structuredClone(paragraphsOf(at.el))
    Object.assign(
      r.pick(r.pick(paragraphs).runs as Any[]),
      r.pick<Any>([{ fontWeight: 700 }, { italic: true }, { color: '#c00000' }, { fontSize: 40 }]),
    )
    text.setParagraphs(at.el, paragraphs)
    return true
  },
  newParagraph: (doc, r, text) => {
    const at = one(doc, r, typable)
    if (!at) return false
    const paragraphs = structuredClone(paragraphsOf(at.el))
    paragraphs.splice(r.int(paragraphs.length + 1), 0, { runs: [{ text: 'A new line' }] })
    text.setParagraphs(at.el, paragraphs)
    return true
  },
  cell: (doc, r) => {
    const at = one(doc, r, (el) => el.type === 'table')
    if (!at) return false
    const cell = r.pick(r.pick(at.el.rows as Any[]).cells as Any[])
    if (cell.merged) return false
    cell.text = 'Cell text'
    delete cell.paragraphs
    return true
  },
  fill: (doc, r) => {
    const at = one(doc, r, (el) => el.type === 'shape')
    if (!at) return false
    at.el.fill = r.pick(['#00aa55', 'transparent'])
    delete at.el.fillImage
    delete at.el.fillPattern
    return true
  },
  remove: (doc, r) => {
    const at = one(doc, r)
    if (at) at.page.elements = at.page.elements.filter((el) => el !== at.el)
    return !!at
  },
  duplicate: (doc, r) => {
    const at = one(doc, r, (el) => ['text', 'shape', 'image', 'table'].includes(el.type))
    if (!at) return false
    const copy = renamed(structuredClone(at.el), r)
    delete copy.animation
    delete (copy as Any).animations
    // a second title is a plain text box
    delete (copy as Any).placeholder
    copy.x += 20
    copy.y += 20
    at.page.elements.push(copy)
    return true
  },
  toFront: (doc, r) => {
    const at = one(doc, r)
    if (!at || at.page.elements.at(-1) === at.el) return false
    at.page.elements = [...at.page.elements.filter((el) => el !== at.el), at.el]
    return true
  },
  background: (doc, r) => {
    const page = r.pick(doc.pages)
    if (page) page.background = r.pick<Any>(['#112233', '#ffeecc'])
    return !!page
  },
  removeSlide: (doc, r) => {
    if (doc.pages.length < 2) return false
    const at = r.int(doc.pages.length)
    // a link to a deleted slide goes when the deck is saved
    if (JSON.stringify(doc.pages).includes(`"page:${doc.pages[at]!.id}"`)) return false
    doc.pages.splice(at, 1)
    return true
  },
  moveSlide: (doc, r) => {
    if (doc.pages.length < 2) return false
    const [page] = doc.pages.splice(r.int(doc.pages.length), 1)
    doc.pages.splice(r.int(doc.pages.length + 1), 0, page!)
    return true
  },
  duplicateSlide: (doc, r) => {
    const at = r.int(doc.pages.length)
    const page = doc.pages[at]
    if (!page) return false
    const copy = structuredClone(page)
    copy.id = id(r)
    copy.elements = copy.elements.map((el) => renamed(el, r))
    delete (copy as Any).comments
    doc.pages.splice(at + 1, 0, copy)
    return true
  },
}

/** One to three edits of `doc`; what was done. */
export function editAtRandom(doc: ArtboardDocument, r: Random, text: Any): string[] {
  const did: string[] = []
  const wanted = 1 + r.int(3)
  for (let tries = 0; did.length < wanted && tries < 12; tries++) {
    const name = r.pick(Object.keys(EDITS))
    const before = JSON.stringify(doc)
    if (EDITS[name]!(doc, r, text) && JSON.stringify(doc) !== before) did.push(name)
  }
  return did
}

/** numbers as far as a .pptx holds them (EMU, 1/1000 of a percent, 1/100 of a point) */
const rounded = (value: Any): Any =>
  typeof value === 'number'
    ? Math.round(value * 10) / 10
    : Array.isArray(value)
      ? value.map(rounded)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([key, each]) => [key, rounded(each)]))
        : value

/** the values too, for a person reading a kept run: a report names no content */
const values = (a: Any, b: Any) =>
  process.env.RT_KEEP ? ` ⟨${JSON.stringify(a)} → ${JSON.stringify(b)}⟩` : ''

/** read from the layout, the theme or the file's own XML, or made up by the import */
const DERIVED = new Set(['inherited', 'name', 'pptxStyle', 'bulletColor', 'stretch'])
/** no paragraphs, or ones that say no more than the text beside them */
const bare = (el: Any) =>
  el.paragraphs?.every(
    (p: Any) =>
      Object.keys(p).every((key) => ['runs', 'inherited'].includes(key)) &&
      p.runs.every((run: Any) => Object.keys(run).join() === 'text'),
  ) ?? true
/** what of an element is not compared: a chart's picture is drawn anew at its size and PowerPoint
 * turns no chart, a row is at least as high as its text */
const drawn = (el: Any, key: string) =>
  DERIVED.has(key) ||
  (key === 'src' && !!el.chart) ||
  (key === 'paragraphs' && bare(el)) ||
  (key === 'rotation' && !!el.chart) ||
  (key === 'height' && (el.type === 'table' || !!el.cells))

/** Where two values differ, by the names of the fields. */
function fields(a: Any, b: Any, path: string): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return []
  const objects = a && b && typeof a === 'object' && typeof b === 'object'
  if (!objects) return [path + values(a, b)]
  if (Array.isArray(a)) {
    if (a.length !== b.length) return [`${path} count${values(a, b)}`]
    return [...new Set(a.flatMap((each, i) => fields(each, b[i], path)))]
  }
  if (a.type !== b.type) return [`${path} ${a.type} → ${b.type}`]
  const here = a.type ? `${path} ${a.type}` : path
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((key) => !drawn(a, key) || !drawn(b, key))
    .flatMap((key) => fields(a[key], b[key], `${here}.${key}`))
}

/** the document with each slide's and element's id, wherever it stands, as its place in the deck */
function placed(doc: ArtboardDocument): Any {
  const places = new Map<string, string>()
  const place = (el: Any, at: string) => {
    places.set(el.id, at)
    el.children?.forEach((child: Any, i: number) => place(child, `${at}.${i}`))
  }
  doc.pages.forEach((page, i) => {
    places.set(page.id, `slide ${i}`)
    page.elements.forEach((el, k) => place(el, `slide ${i}.${k}`))
  })
  // a link names a slide as `page:<id>`, a trigger an element as `#<id>`
  return JSON.parse(JSON.stringify(doc), (_key, value) =>
    typeof value === 'string'
      ? value.replace(/^(page:|#|)(.+)$/s, (all, sign, id) =>
          places.has(id) ? sign + places.get(id) : all,
        )
      : value,
  )
}

/** How the reopened deck differs from the edited one; `before` holds the slides as opened. */
export function differences(
  before: ArtboardDocument,
  edited: ArtboardDocument,
  again: ArtboardDocument,
  compare: Any,
): string[] {
  if (edited.pages.length !== again.pages.length)
    return [`slides changed: ${edited.pages.length} → ${again.pages.length}`]
  const was = new Map(before.pages.map((page) => [page.id, JSON.stringify(page)]))
  const plain = (page: Page) => {
    const { id: _id, elements, comments: _comments, ...rest } = page as Any
    return rounded(
      JSON.parse(compare.canonical({ ...rest, elements: elements.map(compare.graphic) })),
    )
  }
  const [shown, read] = [placed(edited), placed(again)]
  const problems = edited.pages.flatMap((page, i) => {
    const kept = was.get(page.id) === JSON.stringify(page)
    return fields(plain(shown.pages[i]), plain(read.pages[i]), '').map(
      (path) => `reopened ${kept ? 'untouched' : 'edited'} slide:${path}`,
    )
  })
  return [...new Set(problems)]
}
