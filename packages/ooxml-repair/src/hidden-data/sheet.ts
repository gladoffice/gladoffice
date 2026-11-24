// SPDX-License-Identifier: Apache-2.0
// Excel's categories (docs/spec/office-hidden-data.md): notes and threaded comments,
// hidden sheets, hidden rows and columns, linked workbooks.
import { attr, children, make, serialize, setAttr, touch, type El } from '../xml'
import { dropPartTitles, externalRels, found, named, type Handler } from './common'
import { decode, localName, removeEl, textOf, type Pkg } from './pkg'

interface Sheet {
  el: El
  name: string
  state: string
  part: string
  index: number
}

function sheets(pkg: Pkg): Sheet[] {
  const book = pkg.xml(pkg.main)
  const list = book ? named(book, 'sheet').filter((el) => localName(el.parent!) === 'sheets') : []
  const rels = pkg.rels(pkg.main)
  return list.map((el, index) => ({
    el,
    index,
    name: decode(attr(el, 'name') ?? ''),
    state: attr(el, 'state') ?? 'visible',
    part: rels.find((r) => r.id === attr(el, 'r:id'))?.part ?? '',
  }))
}
const present = (pkg: Pkg) => sheets(pkg).filter((s) => pkg.has(s.part) && pkg.xml(s.part))

/** Shared-string indexes the present worksheets use. */
function usedStrings(pkg: Pkg): Set<number> {
  const used = new Set<number>()
  const cell = /<(?:\w+:)?c\b[^>]*\bt="s"[^>]*>\s*<(?:\w+:)?v>(\d+)<\/(?:\w+:)?v>/g
  for (const s of present(pkg))
    for (const m of serialize(pkg.xml(s.part)!).matchAll(cell)) used.add(Number(m[1]))
  return used
}

/** Strings no cell uses any more are emptied in place, so every index stays. */
function blankStrings(pkg: Pkg, before: Set<number>): void {
  const after = usedStrings(pkg)
  const part = pkg.targets(pkg.main, 'sharedStrings')[0]
  const root = part ? pkg.xml(part) : null
  if (!root) return
  children(root)
    .filter((el) => localName(el) === 'si')
    .forEach((si, i) => {
      if (!before.has(i) || after.has(i)) return
      si.kids = []
      si.kids.push(make(si, '<x:t/>'))
      if (si.open.endsWith('/>')) {
        si.open = si.open.slice(0, -2).trimEnd() + '>'
        si.close = `</${si.open.slice(1).split(/[\s>]/)[0]}>`
      }
      touch(si)
    })
}

/** Excel rebuilds its calculation chain; a stale one makes it offer a repair. */
const dropCalcChain = (pkg: Pkg) => pkg.targets(pkg.main, 'calcChain').forEach((p) => pkg.remove(p))

const FORMULAS = ['f', 'formula', 'formula1', 'formula2']
const xmlText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Rewrite the text of an element holding a formula; false when unchanged. */
function rewrite(el: El, change: (formula: string) => string): void {
  const before = decode(el.kids.filter((k): k is string => typeof k === 'string').join(''))
  if (!before) return
  const after = change(before)
  if (after === before) return
  el.kids = [xmlText(after)]
  touch(el)
}

/** Apply `change` outside the formula's string literals. */
const outsideStrings = (formula: string, change: (part: string) => string) =>
  formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) => (i % 2 ? part : change(part)))
    .join('')

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const REF =
  '(?:\\$?[A-Za-z]{1,3}\\$?\\d+(?::\\$?[A-Za-z]{1,3}\\$?\\d+)?|\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3}|\\$?\\d+:\\$?\\d+|#REF!|[A-Za-z_][\\w.]*)'

/** References into the named sheets become `#REF!`. */
export function dropSheetRefs(formula: string, names: string[]): string {
  if (!names.length) return formula
  const forms = names.flatMap((n) => [
    `'${escape(n.replace(/'/g, "''"))}'`,
    ...(/^[A-Za-z_À-￿][\w.À-￿]*$/.test(n) ? [escape(n)] : []),
  ])
  const re = new RegExp(`(^|[^\\w.'\\]])(?:${forms.join('|')})!${REF}`, 'gi')
  return outsideStrings(formula, (part) => part.replace(re, '$1#REF!'))
}

/** Whether a formula names a linked workbook (`[1]Data!A1`) outside its strings. */
const hasExternal = (formula: string) =>
  formula.split(/("(?:[^"]|"")*")/).some((part, i) => i % 2 === 0 && /\[\d+\]/.test(part))

/** Drop a cell's formula (its last value stays) and, for a shared one, its dependents'. */
function dropFormulas(sheet: El, cells: El[]): void {
  const shared = new Set<string>()
  for (const f of cells) {
    if (attr(f, 't') === 'shared' && attr(f, 'ref') !== undefined) shared.add(attr(f, 'si') ?? '')
    removeEl(f)
  }
  if (shared.size)
    for (const f of named(sheet, 'f'))
      if (attr(f, 't') === 'shared' && shared.has(attr(f, 'si') ?? '')) removeEl(f)
}

const sheetNotes = (pkg: Pkg, s: Sheet) => {
  const legacy = pkg.targets(s.part, 'comments').flatMap((p) => named(pkg.xml(p), 'comment'))
  const refs = new Set(legacy.map((c) => attr(c, 'ref')))
  const threaded = pkg
    .targets(s.part, 'threadedComment')
    .flatMap((p) => named(pkg.xml(p), 'threadedComment'))
    .filter((c) => !refs.has(attr(c, 'ref')) && attr(c, 'parentId') === undefined)
  return [...legacy, ...threaded].map(
    (c) => `${s.name}!${attr(c, 'ref') ?? ''}: ${textOf(c).trim()}`,
  )
}

const VML_SHAPE = /<v:shape\b[\s\S]*?<\/v:shape>/g

export const sheetComments: Handler = {
  inspect: (pkg) => found(present(pkg).flatMap((s) => sheetNotes(pkg, s))),
  remove(pkg) {
    for (const s of present(pkg)) {
      for (const type of ['comments', 'threadedComment'])
        for (const p of pkg.targets(s.part, type)) pkg.remove(p)
      for (const vml of pkg.targets(s.part, 'vmlDrawing')) {
        const text = new TextDecoder().decode(pkg.bytesOf(vml))
        const shapes = text.match(VML_SHAPE) ?? []
        const notes = shapes.filter((sh) => /ObjectType\s*=\s*"Note"/.test(sh))
        if (notes.length === shapes.length) pkg.remove(vml)
        else if (notes.length)
          pkg.write(
            vml,
            new TextEncoder().encode(
              text.replace(VML_SHAPE, (sh) => (/ObjectType\s*=\s*"Note"/.test(sh) ? '' : sh)),
            ),
          )
      }
    }
    for (const p of pkg.targets(pkg.main, 'person')) pkg.remove(p)
  },
}

const isHidden = (s: Sheet) => s.state === 'hidden' || s.state === 'veryHidden'

export const hiddenSheets: Handler = {
  inspect: (pkg) =>
    found(
      sheets(pkg)
        .filter(isHidden)
        .map((s) => s.name),
    ),
  remove(pkg) {
    const all = sheets(pkg)
    const gone = all.filter(isHidden)
    if (gone.length === all.length) return
    const strings = usedStrings(pkg)
    const book = pkg.xml(pkg.main)!
    const goneAt = new Set(gone.map((s) => s.index))
    const newIndex = (i: number) => i - gone.filter((s) => s.index < i).length
    for (const s of gone) {
      removeEl(s.el)
      pkg.remove(s.part)
    }
    for (const name of named(book, 'definedName')) {
      const local = attr(name, 'localSheetId')
      if (local === undefined) continue
      if (goneAt.has(Number(local))) removeEl(name)
      else if (newIndex(Number(local)) !== Number(local))
        setAttr(name, 'localSheetId', String(newIndex(Number(local))))
    }
    const firstVisible = all.find((s) => !isHidden(s))!.index
    for (const view of named(book, 'workbookView'))
      for (const key of ['activeTab', 'firstSheet']) {
        const value = attr(view, key)
        if (value === undefined) continue
        const at = Number(value)
        const next = goneAt.has(at) ? newIndex(firstVisible) : newIndex(at)
        if (next !== at) setAttr(view, key, String(next))
      }
    const names = gone.map((s) => s.name)
    const change = (f: string) => dropSheetRefs(f, names)
    for (const el of named(book, 'definedName')) rewrite(el, change)
    for (const part of pkg.parts().filter((p) => /^xl\/(worksheets|charts)\/[^/]+\.xml$/.test(p)))
      for (const el of named(pkg.xml(part), ...FORMULAS)) rewrite(el, change)
    blankStrings(pkg, strings)
    dropCalcChain(pkg)
    dropPartTitles(pkg)
  },
}

const COLUMN = (letters: string) =>
  [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)

/** Cells with content in hidden rows or columns, sheet by sheet. */
function hiddenCells(pkg: Pkg): { sheet: Sheet; root: El; cells: { el: El; ref: string }[] }[] {
  return present(pkg).map((sheet) => {
    const root = pkg.xml(sheet.part)!
    const cols = named(root, 'col')
      .filter((c) => /^(1|true)$/.test(attr(c, 'hidden') ?? ''))
      .map((c) => [Number(attr(c, 'min')), Number(attr(c, 'max'))] as const)
    const cells: { el: El; ref: string }[] = []
    let rowNumber = 0
    for (const row of named(root, 'row')) {
      rowNumber = Number(attr(row, 'r') ?? rowNumber + 1)
      const hiddenRow = /^(1|true)$/.test(attr(row, 'hidden') ?? '')
      let column = 0
      for (const c of children(row).filter((k) => localName(k) === 'c')) {
        const ref = attr(c, 'r')
        column = ref ? COLUMN(/^[A-Za-z]+/.exec(ref)?.[0] ?? '') : column + 1
        const hidden = hiddenRow || cols.some(([min, max]) => column >= min && column <= max)
        if (hidden && children(c).some((k) => ['v', 'f', 'is'].includes(localName(k))))
          cells.push({ el: c, ref: ref ?? `R${rowNumber}C${column}` })
      }
    }
    return { sheet, root, cells }
  })
}

export const hiddenRowsColumns: Handler = {
  inspect(pkg) {
    return found(
      hiddenCells(pkg).flatMap(({ sheet, cells }) => cells.map((c) => `${sheet.name}!${c.ref}`)),
    )
  },
  remove(pkg) {
    const strings = usedStrings(pkg)
    for (const { root, cells } of hiddenCells(pkg)) {
      dropFormulas(
        root,
        cells.flatMap(({ el }) => children(el).filter((k) => localName(k) === 'f')),
      )
      for (const { el } of cells) {
        const tag = el.open.slice(1).split(/[\s>/]/)[0]!
        const keep = ['r', 's'].map((a) =>
          attr(el, a) === undefined ? '' : ` ${a}="${attr(el, a)}"`,
        )
        el.open = `<${tag}${keep.join('')}/>`
        el.close = ''
        el.kids = []
        touch(el)
      }
    }
    blankStrings(pkg, strings)
    dropCalcChain(pkg)
  },
}

const linkedBooks = (pkg: Pkg) => pkg.targets(pkg.main, 'externalLink')

export const sheetExternalLinks: Handler = {
  inspect(pkg) {
    const books = new Set(linkedBooks(pkg))
    return found([
      ...[...books].flatMap((p) =>
        pkg
          .rels(p)
          .filter((r) => r.external)
          .map((r) => r.target),
      ),
      ...externalRels(pkg, (source) => books.has(source)).map(([, r]) => r.target),
    ])
  },
  remove(pkg) {
    const books = linkedBooks(pkg)
    if (books.length) {
      for (const s of present(pkg)) {
        const root = pkg.xml(s.part)!
        dropFormulas(
          root,
          named(root, 'f').filter((f) => hasExternal(textOf(f))),
        )
      }
      for (const name of named(pkg.xml(pkg.main), 'definedName'))
        if (hasExternal(textOf(name))) removeEl(name)
      for (const p of books) pkg.remove(p)
      dropCalcChain(pkg)
    }
    const set = new Set(books)
    for (const [source, r] of externalRels(pkg, (s) => set.has(s))) pkg.dropRel(source, r.id)
  },
}
