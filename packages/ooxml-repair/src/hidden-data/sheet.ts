// SPDX-License-Identifier: Apache-2.0
// Excel's categories (docs/spec/office-hidden-data.md): notes and threaded comments,
// hidden sheets, hidden rows and columns, linked workbooks.
import { outsideStrings, renameColumns, shiftFormula, type Renamed } from '../formula-shift'
import { dropSavedFolders, savedFolders } from '../old-content'
import { attr, children, make, removeAttr, serialize, setAttr, touch, type El } from '../xml'
import { dropUnnamedPeople, externalRels, found, named, type Handler } from './common'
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

const NAME = '[A-Za-z_À-￿][\\w.À-￿]*'
/** a whole reference or name: `Hidden!FY2025_Total` is the name, never the cell FY2025 */
const REF = `(?:\\$?[A-Za-z]{1,3}\\$?\\d+(?::\\$?[A-Za-z]{1,3}\\$?\\d+)?|\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3}|\\$?\\d+:\\$?\\d+|#REF!|${NAME})(?![\\w.À-￿])`
/** a sheet prefix, `Data!`, `'My data'!` or a 3-D one (`Jan:Mar!`, `'Jan 1:Mar 3'!`) */
const SHEET_REF = new RegExp(`(^|[^\\w.'\\]])('(?:[^']|'')+'|${NAME}(?::${NAME})?)!${REF}`, 'g')

/** References into the named sheets, also as either end of a 3-D reference, become `#REF!`. */
function dropSheetRefs(formula: string, names: string[]): string {
  if (!names.length) return formula
  const gone = new Set(names.map((n) => n.toLowerCase()))
  return outsideStrings(formula, (part) =>
    part.replace(SHEET_REF, (m, before: string, sheet: string) => {
      const bare = sheet.startsWith("'") ? sheet.slice(1, -1).replace(/''/g, "'") : sheet
      // a sheet name cannot hold a colon, so one splits a 3-D reference's ends
      return bare.split(':').some((n) => gone.has(n.toLowerCase())) ? `${before}#REF!` : m
    }),
  )
}

/**
 * Whether a formula names a linked workbook (`[1]Data!A1`, `'[1]My data'!A1`, `[1]!Name`)
 * outside its strings; a table reference (`Budget[2025]`) is none.
 */
const hasExternal = (formula: string) =>
  formula
    .split(/("(?:[^"]|"")*")/)
    .some(
      (part, i) =>
        i % 2 === 0 && /(^|[^\w.\]])(?:'\[\d+\](?:[^']|'')*'|\[\d+\][\w.À-￿]*)!/.test(part),
    )

type At = { row: number; col: number }
const cellAt = (ref: string | undefined): At | undefined => {
  const m = ref ? /^([A-Za-z]{1,3})(\d+)$/.exec(ref) : null
  return m ? { col: COLUMN(m[1]!), row: Number(m[2]) } : undefined
}
const inside = (c: At, a: At, b: At) =>
  c.row >= a.row && c.row <= b.row && c.col >= a.col && c.col <= b.col

/**
 * Drop a cell's formula (its last value stays). The cells that share a dropped shared formula
 * lose theirs too, or with `keepShared` get it written out on their own (shifted from its first
 * cell), so a visible cell keeps working when only the first cell was cleared.
 */
function dropFormulas(sheet: El, cells: El[], keepShared = false): void {
  const shared = new Map<string, El>()
  for (const f of cells)
    if (attr(f, 't') === 'shared' && attr(f, 'ref') !== undefined)
      shared.set(attr(f, 'si') ?? '', f)
  for (const f of cells) removeEl(f)
  if (!shared.size) return
  for (const f of named(sheet, 'f')) {
    const master = attr(f, 't') === 'shared' ? shared.get(attr(f, 'si') ?? '') : undefined
    if (!master) continue
    const from = cellAt(attr(master.parent!, 'r'))
    const to = cellAt(attr(f.parent!, 'r'))
    if (!keepShared || !from || !to) {
      removeEl(f)
      continue
    }
    const text = shiftFormula(textOf(master), to.row - from.row, to.col - from.col)
    f.open = '<' + f.open.slice(1).split(/[\s>/]/)[0] + '>'
    f.close = `</${f.open.slice(1, -1)}>`
    f.kids = [xmlText(text)]
    touch(f)
  }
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

const personLists = (pkg: Pkg) => pkg.targets(pkg.main, 'person')

/** The people of threaded comments, listed when no comment is left to name them. */
const people = (pkg: Pkg) =>
  personLists(pkg).flatMap((p) =>
    named(pkg.xml(p), 'person').map((el) => ({
      field: 'person' as const,
      text: decode(attr(el, 'displayName') ?? ''),
    })),
  )

export const sheetComments: Handler = {
  inspect: (pkg) => {
    const list = present(pkg).flatMap((s) => sheetNotes(pkg, s))
    return found(list.length ? list : people(pkg))
  },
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
    for (const p of personLists(pkg)) pkg.remove(p)
  },
}

/**
 * Every formula's last value and every chart's cached data go and the workbook is calculated
 * on load: a value computed from a removed sheet or a cleared cell (directly, through another
 * cell or INDIRECT) must not stay in a cache.
 */
function dropCaches(pkg: Pkg): void {
  for (const s of present(pkg)) {
    const root = pkg.xml(s.part)!
    const formulas = named(root, 'f')
    const masters = new Map(
      formulas
        .filter((f) => attr(f, 't') === 'shared' && attr(f, 'ref') !== undefined)
        .map((f) => [attr(f, 'si'), textOf(f)]),
    )
    const cells = new Set<El>()
    const ranges: { a: At; b: At }[] = []
    for (const f of formulas) {
      const shared = attr(f, 't') === 'shared'
      const text = (shared && masters.get(attr(f, 'si'))) || textOf(f)
      // a linked workbook's value is the link's, and Links to other files breaks it to that value
      if (hasExternal(text) && !text.includes('#REF!')) continue
      cells.add(f.parent!)
      // an array formula's other cells hold its results with no formula of their own
      const [a, b = a] = shared ? [] : (attr(f, 'ref') ?? '').split(':').map(cellAt)
      if (a && b) ranges.push({ a, b })
    }
    if (ranges.length)
      for (const c of named(root, 'c')) {
        const at = cellAt(attr(c, 'r'))
        if (at && ranges.some(({ a, b }) => inside(at, a, b))) cells.add(c)
      }
    for (const cell of cells) {
      for (const v of children(cell).filter((k) => localName(k) === 'v')) removeEl(v)
      removeAttr(cell, 't')
    }
  }
  for (const part of pkg.parts().filter((p) => /^xl\/charts\/[^/]+\.xml$/.test(p)))
    for (const cache of named(
      pkg.xml(part),
      'numCache',
      'strCache',
      'multiLvlStrCache',
      'dlblRangeCache',
    ))
      removeEl(cache)
  calcOnLoad(pkg)
}

/** Excel calculates every formula when it opens the workbook. */
export function calcOnLoad(pkg: Pkg): void {
  const book = pkg.xml(pkg.main)!
  const calc = named(book, 'calcPr')[0]
  if (calc) setAttr(calc, 'fullCalcOnLoad', '1')
  else {
    const at = children(book).findIndex((k) =>
      [
        'oleSize',
        'customWorkbookViews',
        'pivotCaches',
        'smartTagPr',
        'smartTagTypes',
        'webPublishing',
        'fileRecoveryPr',
        'webPublishObjects',
        'extLst',
      ].includes(localName(k)),
    )
    const el = make(book, '<x:calcPr fullCalcOnLoad="1"/>')
    book.kids.splice(at < 0 ? book.kids.length : book.kids.indexOf(children(book)[at]!), 0, el)
    touch(book)
  }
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
    dropCaches(pkg)
    blankStrings(pkg, strings)
    dropCalcChain(pkg)
    dropUnnamedPeople(
      pkg,
      personLists(pkg),
      present(pkg).flatMap((s) => pkg.targets(s.part, 'threadedComment')),
      ['personId', 'mentionpersonId'],
    )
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

const TABLE_FORMULAS = ['calculatedColumnFormula', 'totalsRowFormula']
const letters = (n: number): string =>
  (n > 26 ? letters(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))

/**
 * Excel repairs a table whose header cell and column name differ, so a header in an emptied
 * cell is renamed as Excel names a new column, by its place (`Column4`, made unique); the
 * column's calculated and totals-row formulas and label go with its cells. Returns the new
 * header text by cell; each table's renames are added to `tables`.
 */
function renameHeaders(
  pkg: Pkg,
  sheet: Sheet,
  emptied: Map<string, El>,
  tables: Renamed[],
): Map<El, string> {
  const headers = new Map<El, string>()
  for (const part of pkg.targets(sheet.part, 'table')) {
    const table = pkg.xml(part)
    if (!table || attr(table, 'headerRowCount') === '0') continue
    const start = cellAt((attr(table, 'ref') ?? '').split(':')[0])
    if (!start) continue
    const columns = named(table, 'tableColumn')
    const taken = new Set(columns.map((c) => decode(attr(c, 'name') ?? '').toLowerCase()))
    const names = new Map<string, string>()
    columns.forEach((column, i) => {
      const cell = emptied.get(`${letters(start.col + i)}${start.row}`)
      if (!cell) return
      let name = `Column${i + 1}`
      for (let k = 2; taken.has(name.toLowerCase()); k++) name = `Column${i + 1} ${k}`
      taken.add(name.toLowerCase())
      names.set(decode(attr(column, 'name') ?? '').toLowerCase(), name)
      setAttr(column, 'name', name)
      removeAttr(column, 'totalsRowLabel')
      removeAttr(column, 'totalsRowFunction')
      for (const f of children(column).filter((k) => TABLE_FORMULAS.includes(localName(k))))
        removeEl(f)
      headers.set(cell, name)
    })
    // formulas name a table by its displayName
    const display = decode(attr(table, 'displayName') ?? attr(table, 'name') ?? '')
    if (names.size) tables.push({ table: display, names })
  }
  return headers
}

// Pivot fields index shared items in the cache. Removing records alone leaves the
// values behind, and removing shared items breaks the table.
function cachedBy(pkg: Pkg, sheet: Sheet, cleared: At[], pivots: string[]) {
  if (!cleared.length) return
  const ranges = new Map<string, string>()
  for (const part of pkg.targets(sheet.part, 'table')) {
    const table = pkg.xml(part)!
    ranges.set(decode(attr(table, 'displayName') ?? ''), attr(table, 'ref') ?? '')
  }
  for (const name of named(pkg.xml(pkg.main), 'definedName')) {
    const formula = textOf(name)
    const at = formula.lastIndexOf('!')
    if (formula.slice(0, at).replace(/^'|'$/g, '').replaceAll("''", "'") === sheet.name)
      ranges.set(decode(attr(name, 'name') ?? ''), formula.slice(at + 1))
  }
  for (const s of present(pkg))
    for (const part of pkg.targets(s.part, 'pivotTable'))
      for (const cache of pkg.targets(part, 'pivotCacheDefinition')) {
        const source = named(pkg.xml(cache), 'worksheetSource')[0]
        if (!source || attr(source, 'r:id')) continue
        const range =
          (decode(attr(source, 'sheet') ?? '') === sheet.name && attr(source, 'ref')) ||
          ranges.get(decode(attr(source, 'name') ?? ''))
        if (!range) continue
        const [a, b = a] = range.replaceAll('$', '').split(':').map(cellAt)
        // whole columns or a formula: it may read the cleared cells
        if (!a || !b || cleared.some((c) => inside(c, a, b)))
          pivots.push(decode(attr(pkg.xml(part)!, 'name')!))
      }
}

export const hiddenRowsColumns: Handler = {
  inspect(pkg) {
    return found(
      hiddenCells(pkg).flatMap(({ sheet, cells }) => cells.map((c) => `${sheet.name}!${c.ref}`)),
    )
  },
  remove(pkg, _missing, pivots) {
    const strings = usedStrings(pkg)
    const tables: Renamed[] = []
    for (const { sheet, root, cells } of hiddenCells(pkg)) {
      const headers = renameHeaders(pkg, sheet, new Map(cells.map((c) => [c.ref, c.el])), tables)
      dropFormulas(
        root,
        cells.flatMap(({ el }) => children(el).filter((k) => localName(k) === 'f')),
        true,
      )
      // a hyperlink on a cleared cell can hold what it showed (a mailto: address)
      const cleared = cells.map(({ el }) => cellAt(attr(el, 'r'))).filter((c) => c !== undefined)
      cachedBy(pkg, sheet, cleared, pivots)
      for (const link of named(root, 'hyperlink')) {
        const [a, b = a] = (attr(link, 'ref') ?? '').split(':').map(cellAt)
        if (!a || !b) continue
        if (cleared.some((c) => inside(c, a, b))) {
          const list = link.parent!
          removeEl(link)
          if (!children(list).length) removeEl(list)
        }
      }
      for (const { el } of cells) {
        const tag = el.open.slice(1).split(/[\s>/]/)[0]!
        const keep = ['r', 's'].map((a) =>
          attr(el, a) === undefined ? '' : ` ${a}="${attr(el, a)}"`,
        )
        const header = headers.get(el)
        const p = tag.includes(':') ? `${tag.split(':')[0]}:` : ''
        el.open = `<${tag}${keep.join('')}${header ? ' t="inlineStr">' : '/>'}`
        el.close = header ? `</${tag}>` : ''
        el.kids = header ? [`<${p}is><${p}t>${header}</${p}t></${p}is>`] : []
        touch(el)
      }
    }
    if (tables.length)
      for (const part of pkg
        .parts()
        .filter((p) => /^xl\/(worksheets|charts|tables)\/[^/]+\.xml$/.test(p) || p === pkg.main))
        for (const el of named(pkg.xml(part), ...FORMULAS, ...TABLE_FORMULAS, 'definedName'))
          rewrite(el, (f) => tables.reduce((out, t) => renameColumns(out, t), f))
    dropCaches(pkg)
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
  remove(pkg, missing) {
    const books = linkedBooks(pkg)
    if (books.length) {
      const refs = named(pkg.xml(pkg.main), 'externalReference')
      const links = refs.map(
        (ref) => pkg.rels(pkg.main).find((r) => r.id === attr(ref, 'r:id'))?.part,
      )
      for (const s of present(pkg)) {
        const root = pkg.xml(s.part)!
        const linked = () => named(root, 'f').filter((f) => hasExternal(textOf(f)))
        const formulas = linked()
        dropFormulas(root, formulas, true)
        const followers = formulas.some((f) => attr(f, 't') === 'shared') ? linked() : []
        for (const f of [...formulas, ...followers]) {
          const cell = f.parent!
          const old = named(cell, 'v')[0]
          if (old && textOf(old) !== '') continue
          const m = /^'?\[(\d+)\]((?:[^']|'')+?)'?!\$?([A-Z]+)\$?(\d+)$/i.exec(textOf(f).trim())
          const link = m && links[Number(m[1]) - 1]
          if (m && link) {
            const book = pkg.xml(link)
            const index = named(book, 'sheetName').findIndex(
              (n) =>
                decode(attr(n, 'val') ?? '').toLowerCase() ===
                m[2]!.replaceAll("''", "'").toLowerCase(),
            )
            const sheet = named(book, 'sheetData').find((n) => attr(n, 'sheetId') === String(index))
            const source = named(sheet ?? null, 'cell').find(
              (n) => attr(n, 'r') === (m[3]! + m[4]).toUpperCase(),
            )
            const value = named(source ?? null, 'v')[0]
            if (source && value && textOf(value) !== '') {
              if (old) removeEl(old)
              const type = attr(source, 't')
              if (type) setAttr(cell, 't', type)
              else removeAttr(cell, 't')
              cell.kids.push(make(cell, '<x:v>' + xmlText(textOf(value)) + '</x:v>'))
              continue
            }
          }
          missing.push(s.name + '!' + attr(cell, 'r'))
        }
        dropFormulas(root, followers)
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

/** The folder the workbook was last saved in, which often names a person or a client. */
export const sheetPersonalInfo: Handler = {
  inspect(pkg) {
    const book = pkg.xml(pkg.main)
    return found(book ? savedFolders(book).map((el) => decode(attr(el, 'url') ?? '')) : [])
  },
  remove: (pkg) => dropSavedFolders(pkg.xml(pkg.main)!),
}
