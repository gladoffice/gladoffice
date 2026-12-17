// SPDX-License-Identifier: Apache-2.0
// An xlsx package read into the codec's workbook: sheets of row blocks and cell lines (shared
// formulas expanded, near references relative, cached results aside), cell formats resolved to
// named records, defined names, and every other part kept (XML canonical, binaries by hash).
// Derived data is dropped: shared strings (unless kept XML still indexes into them), calcChain, dimension, spans, selection, window
// geometry, app.xml (all but Company, Manager and HyperlinkBase), modified time.
import {
  XML_DECL,
  attr,
  dec,
  kidsEl,
  mediaName,
  parseRels,
  prettyXml,
  readZip,
  relsPathOf,
  resolveTarget,
  serializeXml,
  shortOf,
  textOf,
  type Rel,
  type XEl,
} from '@gladoffice/gladformat'
import type { Metadata } from '@gladoffice/gladformat/metadata'
import { liftCoreInfo } from '@gladoffice/ooxml-repair/doc-info-lift'
import { colLetters, splitAddr } from './a1'
import { GladsheetError } from './errors'
import { encodeFormula, shiftFormula } from './formula'
import { ERROR, NUMBER, SMALL_GAP } from './gst'
import {
  mapRawStyles,
  standardSheetPart,
  stylesUsed,
  type Cell,
  type DefinedName,
  type Row,
  type RowItem,
  type Section,
  type Sheet,
  type Workbook,
} from './model'
import { readStyles, shellHolding } from './styles'
import { flat, parseXml, startTag } from './xml'

const WORKSHEET = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet'
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const WORKSHEET_CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml'
const DROP_CORE = new Set(['dcterms:modified', 'cp:lastModifiedBy', 'cp:revision'])
/** what a person types into app.xml (docs/spec/document-info.md); the rest of it is derived */
const KEEP_APP = new Set(['Company', 'Manager', 'HyperlinkBase'])
const VIEW_NOISE = new Set(['tabSelected', 'topLeftCell'])
const WINDOW_NOISE = new Set([
  'xWindow',
  'yWindow',
  'windowWidth',
  'windowHeight',
  'activeTab',
  'firstSheet',
])

interface ReadXlsx {
  wb: Omit<Workbook, 'sheets'> & { sheets: Omit<Sheet, 'id'>[] }
  /** the sheet index the workbook opens on */
  activeIndex: number
  /** defined names with the scope as a sheet index */
  names: (Omit<DefinedName, 'scope'> & { scope?: number })[]
}

/**
 * What inlining shared strings into XML the codec keeps verbatim may add to a workbook, in
 * characters: one long string named by many cells would otherwise grow without bound. Past it
 * the XML keeps its indexes and the table is kept.
 */
const INLINE_LIMIT = 16 * 1024 * 1024

/**
 * Read an xlsx; `taken` are the style records of the previous files (names kept apart), `rich`
 * the Info whose values Excel cannot hold are kept, written as it is when `given`
 * (`liftCoreInfo`; docs/format/gladsheet.md, Info); `inlineLimit` caps the shared strings
 * inlined into kept XML (INLINE_LIMIT).
 */
export function readXlsx(
  xlsx: Uint8Array,
  cache: boolean,
  taken: Map<string, string>,
  rich?: Metadata,
  given = false,
  inlineLimit = INLINE_LIMIT,
): ReadXlsx {
  const pkg = readZip(xlsx, (m) => new GladsheetError('xlsx', m))
  const text = (p: string) => dec(pkg.get(p)!)
  const ctBytes = pkg.get('[Content_Types].xml')
  if (!ctBytes) throw new GladsheetError('xlsx', 'not an Excel workbook: no [Content_Types].xml')
  const relsOf = (owner: string): Rel[] => {
    const p = owner === '' ? '_rels/.rels' : relsPathOf(owner)
    return pkg.has(p)
      ? parseRels(text(p), p, (m, w) => {
          throw new GladsheetError('xml', m, w)
        })
      : []
  }
  const rootRels = relsOf('')
  const main = rootRels.find((r) => shortOf(r.type) === 'officeDocument')
  const wbPart = main ? resolveTarget('', main.target) : 'xl/workbook.xml'
  if (!pkg.has(wbPart)) throw new GladsheetError('xlsx', `not an Excel workbook: no ${wbPart}`)
  const wbRels = relsOf(wbPart)
  const target = (r: Rel) => resolveTarget(wbPart, r.target)
  const wroot = unprefixedSml(parseXml(text(wbPart), wbPart))
  const handled = new Set<string>([wbPart, relsPathOf(wbPart), '[Content_Types].xml'])
  const styles = new Map<string, string>()
  const parts = new Map<string, string>()
  // styles
  const stylesRel = wbRels.find((r) => shortOf(r.type) === 'styles')
  let byIndex: string[] = []
  const sp = stylesRel && pkg.has(target(stylesRel)) ? target(stylesRel) : undefined
  const rs = sp ? readStyles(unprefixedSml(parseXml(text(sp), sp)), styles, taken) : undefined
  if (rs) {
    byIndex = rs.byIndex
    parts.set(sp!, prettyXml(rs.shell))
    handled.add(sp!)
  }
  const defaultStyle = byIndex[0]
  // shared strings
  const sstRel = wbRels.find((r) => shortOf(r.type) === 'sharedStrings')
  let sst: XEl[] = []
  let sstNs = ''
  const sstPart = sstRel && pkg.has(target(sstRel)) ? target(sstRel) : undefined
  if (sstPart) {
    // a prefixed table's strings in the default namespace, as the rebuilt table declares it;
    // only SpreadsheetML's si takes an index (an ignorable vendor element of the name does not)
    const table = parseXml(text(sstPart), sstPart)
    const scope = scopeOf(table, new Map())
    sstNs = scope.get(prefixOf(table.name).slice(0, -1)) ?? ''
    sst = kidsEl(table)
      .filter((e) => isSi(e.name, scopeOf(e, scope)))
      .map((si) => withInherited(unprefixedSi(si), table))
    handled.add(sstPart)
  }
  const inline: InlineState = { left: inlineLimit, indexed: false, sizes: new Map() }
  const calcRel = wbRels.find((r) => shortOf(r.type) === 'calcChain')
  if (calcRel) handled.add(target(calcRel))
  // sheets
  const sheetsEl = kidsEl(wroot).find((e) => e.name === 'sheets')
  const sheets: Omit<Sheet, 'id'>[] = []
  const sheetRids = new Set<string>()
  const overrides = new Map<string, string>()
  const ct = parseXml(dec(ctBytes), '[Content_Types].xml')
  for (const e of kidsEl(ct))
    if (e.name === 'Override')
      overrides.set((attr(e, 'PartName') ?? '').replace(/^\//, ''), attr(e, 'ContentType') ?? '')
  for (const [i, s] of (sheetsEl ? kidsEl(sheetsEl) : []).entries()) {
    const rid = s.attrs.find(([k]) => k.endsWith(':id'))?.[1] ?? ''
    const rel = wbRels.find((r) => r.id === rid)
    if (!rel)
      throw new GladsheetError(
        'xlsx',
        `sheet "${attr(s, 'name')}" has no relationship ${rid}`,
        wbPart,
      )
    sheetRids.add(rid)
    const part = target(rel)
    const sh: Omit<Sheet, 'id'> = {
      name: attr(s, 'name') ?? `Sheet${i + 1}`,
      order: (i + 1) * 1000,
      // a part name of the usual pattern is a counter, allocated anew on export; another is kept
      ...(standardSheetPart(wbPart, part) ? {} : { part }),
      rootTag: '',
      rels: relsOf(part),
      sections: [],
      cache: new Map(),
    }
    const state = attr(s, 'state')
    if (state) sh.state = state
    handled.add(part)
    handled.add(relsPathOf(part))
    const body = pkg.get(part)
    // a Strict workbook's types are in another namespace: kept, so the package stays Strict
    if (rel.type !== WORKSHEET) sh.relType = rel.type
    const ct0 = overrides.get(part)
    if (ct0 && ct0 !== WORKSHEET_CT) sh.contentType = ct0
    if (!body) sh.raw = ''
    else if (shortOf(rel.type) !== 'worksheet') {
      // a macro sheet, dialog sheet or chart sheet rides verbatim; its shared-string cells
      // keep their indexes, so the table is kept (retro review r7)
      sh.raw = dec(body)
      if (hasSharedStringCell(sh.raw)) inline.indexed = true
    } else {
      try {
        readSheet(
          unprefixedSml(parseXml(dec(body), part)),
          sh,
          sst,
          byIndex,
          defaultStyle,
          cache,
          inline,
        )
      } catch {
        // verify or fall back: a sheet the codec cannot model rides as one raw part, its
        // shared strings inline where they can be (else the table is kept)
        sh.raw = rawSheet(dec(body), part, sst, inline)
        sh.sections = []
        sh.cache = new Map()
      }
    }
    if (sh.raw)
      sh.raw = mapRawStyles(sh.raw, (v) =>
        /^\d+$/.test(v) && byIndex[Number(v)] ? '~' + byIndex[Number(v)] : v,
      )
    sheets.push(sh)
  }
  // the table goes, rebuilt on export from the cells, unless kept XML still indexes into it:
  // then it is kept as its strings in index order, which export extends with the cells' own
  // (a workbook whose sheets the reader did not find keeps its worksheets as they are)
  const keepSst = !!sstPart && (inline.indexed || !sheetsEl)
  if (keepSst)
    parts.set(
      sstPart!,
      prettyXml({
        t: 'el',
        name: 'sst',
        attrs: [['xmlns', SML_NS.has(sstNs) ? sstNs : [...SML_NS][0]!]],
        kids: sst,
      }),
    )
  // the formats no cell, row or column uses are not kept (export writes the ones in use)
  const used = stylesUsed(sheets)
  for (const n of [...styles.keys()]) if (n !== defaultStyle && !used.has(n)) styles.delete(n)
  // defined names
  const names: ReadXlsx['names'] = []
  const dn = kidsEl(wroot).find((e) => e.name === 'definedNames')
  for (const d of dn ? kidsEl(dn) : []) {
    const attrs: Record<string, string> = {}
    for (const [k, v] of d.attrs) if (k !== 'name' && k !== 'localSheetId') attrs[k] = v
    const scope = attr(d, 'localSheetId')
    names.push({
      name: attr(d, 'name') ?? '',
      attrs,
      ref: textOf(d),
      ...(scope !== undefined ? { scope: Number(scope) } : {}),
    })
  }
  // the workbook shell: sheets and names emptied, window noise and the recalculation flag dropped
  let activeIndex = 0
  wroot.kids = kidsEl(wroot).flatMap((ch): XEl[] => {
    if (ch.name === 'sheets') return [{ ...ch, attrs: [], kids: [] }]
    // the names are in names.txt; the decoder puts them in their schema place
    if (ch.name === 'definedNames') return []
    if (ch.name === 'bookViews')
      for (const v of kidsEl(ch)) {
        activeIndex = Number(attr(v, 'activeTab') ?? '0') || 0
        v.attrs = v.attrs.filter(([k]) => !WINDOW_NOISE.has(k))
      }
    if (ch.name === 'calcPr') {
      ch.attrs = ch.attrs.filter(([k]) => k !== 'fullCalcOnLoad')
      if (!ch.attrs.length && !ch.kids.length) return []
    }
    return [ch]
  })
  // the sheets' relationship namespace lives on the root (a writer may have declared it on each sheet)
  if (!wroot.attrs.some(([k]) => k === 'xmlns:r')) wroot.attrs.push(['xmlns:r', REL_NS])
  parts.set(wbPart, prettyXml(wroot))
  // the workbook's relationships but sheets, shared strings and calcChain
  const keptWbRels = wbRels.filter(
    (r) => !sheetRids.has(r.id) && (r !== sstRel || keepSst) && r !== calcRel,
  )
  parts.set(relsPathOf(wbPart), relsXml(keptWbRels))
  // the other parts: XML canonical, the rest by hash
  const binary = new Map<string, string>()
  const media = new Map<string, Uint8Array>()
  const appRel = rootRels.find((r) => shortOf(r.type) === 'extended-properties')
  const appPart = appRel && resolveTarget('', appRel.target)
  if (appPart) handled.add(appPart)
  // app.xml stays only for what a person typed (Company, Manager, HyperlinkBase)
  const appKept = appPart ? typedAppXml(pkg.get(appPart), appPart) : undefined
  if (appKept) parts.set(appPart!, appKept)
  const app = appKept ? undefined : appRel
  /** the common metadata, lifted out of core.xml (docs/format/gladsheet.md, Info) */
  let info: Metadata | undefined
  for (const [p, data] of [...pkg].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (handled.has(p)) continue
    if (p === '_rels/.rels') {
      parts.set(p, relsXml(rootRels.filter((r) => r !== app)))
      continue
    }
    if (/\.(xml|rels)$/i.test(p)) {
      try {
        const root = parseXml(dec(data), p)
        if (
          p ===
          resolveTarget(
            '',
            rootRels.find((r) => shortOf(r.type) === 'core-properties')?.target ??
              '/docProps/core.xml',
          )
        ) {
          root.kids = root.kids.filter((k) => !(k.t === 'el' && DROP_CORE.has(k.name)))
          info = liftCoreInfo(root, rich, given)
        }
        parts.set(p, prettyXml(root))
        continue
      } catch {
        // not well-formed: kept as bytes
      }
    }
    const base = p.slice(p.lastIndexOf('/') + 1)
    const e = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1).toLowerCase() : ''
    const m = mediaName(data, /^[a-z0-9]{1,10}$/.test(e) ? e : 'bin')
    binary.set(p, m)
    media.set(m, data)
  }
  if (rs) {
    const held = new Set<string>()
    for (const [p, xml] of parts)
      if (p !== sp) for (const m of xml.matchAll(/\bnumFmtId="(\d+)"/g)) held.add(m[1]!)
    parts.set(sp!, prettyXml(shellHolding(rs, held)))
  }
  // content types: what export regenerates is left out; sorted
  const derived = new Set([...handled].filter((p) => p !== wbPart && !parts.has(p)))
  ct.kids = kidsEl(ct)
    .filter(
      (e) => e.name !== 'Override' || !derived.has((attr(e, 'PartName') ?? '').replace(/^\//, '')),
    )
    .sort((a, b) => {
      const k = (e: XEl) =>
        e.name + '|' + (attr(e, 'Extension') ?? attr(e, 'PartName') ?? '').toLowerCase()
      return k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0
    })
  parts.set('[Content_Types].xml', prettyXml(ct))
  info ??= liftCoreInfo(undefined, rich, given)
  return {
    wb: {
      ...(Object.keys(info).length ? { info } : {}),
      workbookPart: wbPart,
      ...(defaultStyle ? { defaultStyle } : {}),
      sheets,
      names: [],
      styles,
      parts,
      binary,
      media,
    },
    activeIndex,
    names,
  }
}

export function relsXml(rels: Rel[]): string {
  const kids = rels.map((r): XEl => ({
    t: 'el',
    name: 'Relationship',
    attrs: [
      ['Id', r.id],
      ['Type', r.type],
      ['Target', r.target],
      ...(r.external ? [['TargetMode', 'External'] as [string, string]] : []),
    ],
    kids: [],
  }))
  return prettyXml({
    t: 'el',
    name: 'Relationships',
    attrs: [['xmlns', 'http://schemas.openxmlformats.org/package/2006/relationships']],
    kids,
  })
}

/** app.xml with only the fields a person types, canonical; none when it has none of them */
function typedAppXml(data: Uint8Array | undefined, path: string): string | undefined {
  if (!data) return undefined
  try {
    const root = parseXml(dec(data), path)
    root.kids = kidsEl(root).filter((k) => KEEP_APP.has(k.name) && textOf(k) !== '')
    return root.kids.length ? prettyXml(root) : undefined
  } catch {
    return undefined
  }
}

const vText = (c: XEl | undefined): string | undefined => (c ? textOf(c) : undefined)

/** the cell value of a shared string: plain text, or the `<si>` verbatim */
function sstValue(si: XEl): Pick<Cell, 'kind' | 'val'> {
  const k = kidsEl(si)
  if (k.length === 1 && k[0]!.name === 't' && k[0]!.attrs.every(([n]) => n === 'xml:space'))
    return { kind: 's', val: textOf(k[0]!) }
  return { kind: 'x', val: flat(si) }
}

const prefixOf = (name: string) => name.slice(0, name.indexOf(':') + 1)
const localOf = (name: string) => name.slice(name.indexOf(':') + 1)

/**
 * `e` and its descendants renamed into `prefix` (SpreadsheetML's prefix where they go), their
 * own declarations of SpreadsheetML (and of the default namespace) dropped: `<si>` content is
 * SpreadsheetML throughout. Another namespace's declaration stays, so a vendor attribute
 * declared on its element keeps its prefix bound.
 */
const inPrefix = (e: XEl, prefix: string): XEl => ({
  ...e,
  name: prefix + localOf(e.name),
  attrs: e.attrs.filter(([k, v]) => k !== 'xmlns' && !(k.startsWith('xmlns:') && SML_NS.has(v))),
  kids: e.kids.map((k) => (k.t === 'el' ? inPrefix(k, prefix) : k)),
})

/** Whether `e` or an element inside it has a prefix (`<si><x:t>` when x names main too). */
const anyPrefixed = (e: XEl): boolean =>
  !!prefixOf(e.name) || e.kids.some((k) => k.t === 'el' && anyPrefixed(k))

/** A shared string in the default namespace, as the rebuilt table (`<sst xmlns=main>`) holds it. */
const unprefixedSi = (si: XEl): XEl => (anyPrefixed(si) ? inPrefix(si, '') : si)

/** The prefixes `e` and the elements inside it use, in names and attribute names. */
function usedPrefixes(e: XEl, out = new Set<string>()): Set<string> {
  for (const name of [e.name, ...e.attrs.map(([k]) => k)]) {
    const at = name.indexOf(':')
    if (at > 0 && !name.startsWith('xmlns')) out.add(name.slice(0, at))
  }
  for (const k of e.kids) if (k.t === 'el') usedPrefixes(k, out)
  return out
}

/**
 * `si` with the declarations of other namespaces the table (`<sst>`) made and `si` uses: the
 * rebuilt table declares SpreadsheetML alone, so a vendor attribute keeps its prefix bound.
 */
function withInherited(si: XEl, table: XEl): XEl {
  const used = usedPrefixes(si)
  const own = new Set(si.attrs.map(([k]) => k))
  const add = table.attrs.filter(
    ([k, v]) => k.startsWith('xmlns:') && !SML_NS.has(v) && used.has(k.slice(6)) && !own.has(k),
  )
  return add.length ? { ...si, attrs: [...si.attrs, ...add] } : si
}

/** `e` and its descendants with prefix `from` (names, attributes, declarations) as `to`. */
function renamePrefix(e: XEl, from: string, to: string): XEl {
  const rename = (name: string) =>
    name.startsWith(from + ':')
      ? `${to}:${name.slice(from.length + 1)}`
      : name === `xmlns:${from}`
        ? `xmlns:${to}`
        : name
  return {
    ...e,
    name: rename(e.name),
    attrs: e.attrs.map(([k, v]) => [rename(k), v]),
    kids: e.kids.map((k) => (k.t === 'el' ? renamePrefix(k, from, to) : k)),
  }
}

/**
 * `si` without another namespace's declaration of `prefix` (the SpreadsheetML prefix of the
 * cell it goes into): such a declaration, copied from the table, would rebind the inline
 * string's own elements, so it and its uses move to a prefix `si` does not use (retro-hardening
 * review r5).
 */
function freePrefix(si: XEl, prefix: string): XEl {
  if (!prefix) return si
  const clashes = (e: XEl): boolean =>
    e.attrs.some(([k, v]) => k === `xmlns:${prefix}` && !SML_NS.has(v)) ||
    e.kids.some((k) => k.t === 'el' && clashes(k))
  if (!clashes(si)) return si
  // the prefixes `si` uses or declares
  const taken = usedPrefixes(si)
  const declared = (e: XEl): void => {
    for (const [k] of e.attrs) if (k.startsWith('xmlns:')) taken.add(k.slice(6))
    for (const k of e.kids) if (k.t === 'el') declared(k)
  }
  declared(si)
  let n = 0
  while (taken.has(`${prefix}${n}`)) n++
  return renamePrefix(si, prefix, `${prefix}${n}`)
}

/** SpreadsheetML's namespaces, transitional and strict. */
const SML_NS = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
])

/** Namespace prefixes in scope (`''` the default), by URI. */
type NsScope = ReadonlyMap<string, string>

/** The scope inside `e`: `outer` with `e`'s own declarations. */
function scopeOf(e: XEl, outer: NsScope): NsScope {
  let scope = outer
  for (const [k, v] of e.attrs)
    if (k === 'xmlns' || k.startsWith('xmlns:')) {
      if (scope === outer) scope = new Map(outer)
      ;(scope as Map<string, string>).set(k === 'xmlns' ? '' : k.slice(6), v)
    }
  return scope
}

/**
 * A part whose root is SpreadsheetML under a prefix (`<x:workbook>`, as the Open XML SDK can
 * write it) with that prefix's elements unprefixed and SpreadsheetML the default namespace, so
 * the reader finds its sheets, rows and formats by name; the prefix stays declared for its
 * attributes. Only an element whose prefix is SpreadsheetML where it stands, inside no other
 * default namespace, loses it: an extension that binds the prefix or the default namespace to
 * its own keeps its names. A root that declares a default namespace is left as it is.
 */
function unprefixedSml(root: XEl): XEl {
  const p = prefixOf(root.name)
  const rootScope = scopeOf(root, new Map())
  const ns = rootScope.get(p.slice(0, -1))
  if (!p || !ns || !SML_NS.has(ns) || rootScope.has('')) return root
  const strip = (e: XEl, outer: NsScope): XEl => {
    const scope = scopeOf(e, outer)
    const sml = prefixOf(e.name) === p && SML_NS.has(scope.get(p.slice(0, -1)) ?? '')
    const plain = (scope.get('') ?? ns) === ns
    return {
      ...e,
      name: sml && plain ? localOf(e.name) : e.name,
      kids: e.kids.map((k) => (k.t === 'el' ? strip(k, scope) : k)),
    }
  }
  const out = strip(root, new Map([['', ns]]))
  out.attrs = [['xmlns', ns], ...out.attrs]
  return out
}

/** Whether `name` is SpreadsheetML's `local` in `scope`. */
const isSml = (name: string, local: string, scope: NsScope) =>
  localOf(name) === local && SML_NS.has(scope.get(prefixOf(name).slice(0, -1)) ?? '')

/**
 * A shared string of the table: SpreadsheetML's `si` (a table that declares no namespace at
 * all is read as SpreadsheetML), never an element of another namespace with that local name.
 */
const isSi = (name: string, scope: NsScope) =>
  isSml(name, 'si', scope) || (name === 'si' && !scope.has(''))

/** Shared strings inlined into kept XML: the characters left, and whether an index stays. */
interface InlineState {
  left: number
  /** kept XML still holds an index into the table, so the table is kept */
  indexed: boolean
  /** each string's size, by index, measured once */
  sizes: Map<number, number>
}

/**
 * XML the codec keeps verbatim (a sheet it cannot model, a section it does not know) with its
 * shared-string cells turned into inline strings: the rebuilt table holds only the modelled
 * cells' strings, so an index into the old one would point at nothing on export (retro review
 * 2026-12-02). Only SpreadsheetML cells change; an extension's element of the same local name
 * stays as it is. Throws past the workbook's inline limit; a cell whose string is not in
 * the table keeps its index (and the table is kept).
 */
function inlineSharedStrings(e: XEl, sst: XEl[], outer: NsScope, state: InlineState): XEl {
  const scope = scopeOf(e, outer)
  if (isSml(e.name, 'c', scope) && attr(e, 't') === 's') {
    const v = kidsEl(e).find((k) => isSml(k.name, 'v', scopeOf(k, scope)))
    const index = v ? Number(textOf(v)) : NaN
    const si = sst[index]
    if (!si) {
      state.indexed = true
      return e
    }
    let size = state.sizes.get(index)
    if (size === undefined) state.sizes.set(index, (size = flat(si).length))
    if (size > state.left) throw new Error('shared strings past the inline limit')
    state.left -= size
    const p = prefixOf(e.name)
    e.attrs = e.attrs.map(([k, val]) => [k, k === 't' ? 'inlineStr' : val])
    const own = { ...inPrefix(freePrefix(si, p.slice(0, -1)), p), name: p + 'is' }
    e.kids = e.kids.map((k) => (k === v ? own : k))
    return e
  }
  for (const k of e.kids) if (k.t === 'el') inlineSharedStrings(k, sst, scope, state)
  return e
}

/**
 * A sheet kept as one raw part: verbatim, but for shared-string cells made inline. A sheet
 * that does not parse, or whose strings pass the limit, keeps its indexes, and the table.
 */
// a `t` of "s", or one with a reference (`&#115;`) the parser decides on
const hasSharedStringCell = (text: string) => /\bt\s*=\s*(["'])(?:s|[^"'<]*&[^"'<]*)\1/.test(text)

function rawSheet(text: string, part: string, sst: XEl[], state: InlineState): string {
  if (!hasSharedStringCell(text)) return text
  try {
    return XML_DECL + serializeXml(inlineSharedStrings(parseXml(text, part), sst, new Map(), state))
  } catch {
    state.indexed = true
    return text
  }
}

function readSheet(
  root: XEl,
  sh: Omit<Sheet, 'id'>,
  sst: XEl[],
  byIndex: string[],
  defaultStyle: string | undefined,
  keepCache: boolean,
  inline: InlineState,
): void {
  sh.rootTag = startTag(root)
  const styleOf = (s: string | undefined): string | undefined => {
    if (s === undefined) return undefined
    const n = byIndex[Number(s)]
    if (n === undefined) throw new Error(`no cell format ${s}`)
    return n
  }
  const sections: Section[] = []
  const rootScope = scopeOf(root, new Map())
  for (const ch of kidsEl(root)) {
    if (ch.name === 'dimension') continue
    if (ch.name === 'sheetData')
      sections.push({ t: 'rows', items: readRows(ch, sh, sst, styleOf, defaultStyle, keepCache) })
    else if (ch.name === 'cols')
      sections.push({
        t: 'cols',
        cols: kidsEl(ch).map((c) => {
          const a = Object.fromEntries(c.attrs)
          if (a.style !== undefined) a.style = '~' + styleOf(a.style)
          return a
        }),
      })
    else if (ch.name === 'mergeCells')
      sections.push({ t: 'merges', refs: kidsEl(ch).map((m) => attr(m, 'ref') ?? '') })
    else if (ch.name === 'sheetViews') sections.push({ t: 'x', xml: normaliseViews(ch) })
    else sections.push({ t: 'x', xml: flat(inlineSharedStrings(ch, sst, rootScope, inline)) })
  }
  sh.sections = sections
}

function readRows(
  data: XEl,
  sh: Omit<Sheet, 'id'>,
  sst: XEl[],
  styleOf: (s: string | undefined) => string | undefined,
  defaultStyle: string | undefined,
  keepCache: boolean,
): RowItem[] {
  const items: RowItem[] = []
  const shared = new Map<string, [string, number, number]>()
  /** array formulas' ranges: their other cells are results, not content */
  const arrays: [number, number, number, number][] = []
  let prev = 0
  for (const r of kidsEl(data)) {
    if (r.name !== 'row') throw new Error('sheetData holds something else than rows')
    const num = Number(attr(r, 'r') ?? prev + 1)
    if (!(num > prev)) throw new Error('rows out of order')
    const rowAttrs: Record<string, string> = {}
    for (const [k, v] of r.attrs)
      if (k !== 'r' && k !== 'spans') rowAttrs[k] = k === 's' ? '~' + styleOf(v) : v
    const cells: Cell[] = []
    let lastCol = 0
    for (const c of kidsEl(r)) {
      const ref = attr(c, 'r')
      const at: [number, number] | undefined = ref ? splitAddr(ref) : [lastCol + 1, num]
      if (!at || at[1] !== num || at[0] <= lastCol) throw new Error(`cell ${ref} out of place`)
      const col = at[0]
      lastCol = col
      const a1 = colLetters(col) + num
      const t = attr(c, 't')
      let style = styleOf(attr(c, 's'))
      if (style === defaultStyle) style = undefined
      const cell: Cell = { col, attrs: {}, fattrs: {} }
      if (style) cell.style = style
      for (const [k, v] of c.attrs) if (k !== 'r' && k !== 's' && k !== 't') cell.attrs[k] = v
      let f: XEl | undefined
      let v: XEl | undefined
      let is: XEl | undefined
      let extra = ''
      for (const k of kidsEl(c)) {
        if (k.name === 'f') f = k
        else if (k.name === 'v') v = k
        else if (k.name === 'is') is = k
        else extra += flat(k)
      }
      if (extra) cell.attrs.x = extra
      const inArray =
        !f && arrays.some(([c1, r1, c2, r2]) => c1 <= col && col <= c2 && r1 <= num && num <= r2)
      if (inArray) {
        if (keepCache && v) {
          const sv = t === 's' ? sst[Number(vText(v))] : undefined
          const plain = sv && sstValue(sv)
          sh.cache.set(
            a1,
            sv ? ['str', plain?.kind === 's' ? plain.val! : vText(v)!] : [t ?? 'n', vText(v)!],
          )
        }
        if (!cell.style && !Object.keys(cell.attrs).length) continue
      } else if (f) {
        const fa: Record<string, string> = Object.fromEntries(f.attrs)
        let text = textOf(f)
        if (fa.t === 'array' && fa.ref) {
          const [p, q] = fa.ref.split(':') as [string, string | undefined]
          const a = splitAddr(p)
          const b = splitAddr(q ?? p)
          if (a && b) arrays.push([a[0], a[1], b[0], b[1]])
        }
        if (fa.t === 'shared') {
          const si = fa.si ?? ''
          if (text) shared.set(si, [text, col, num])
          else {
            const m = shared.get(si)
            if (!m) throw new Error(`shared formula ${si} has no master`)
            text = shiftFormula(m[0], num - m[2], col - m[1])
          }
          delete fa.t
          delete fa.si
          delete fa.ref
        }
        const e = encodeFormula(text, num)
        cell.kind = 'f'
        cell.val = e.text
        cell.fattrs = fa
        if (e.abs) cell.fattrs['gs-abs'] = '1'
        if (v && keepCache) sh.cache.set(a1, [t ?? 'n', vText(v)!])
      } else if (t === 's') {
        const si = sst[Number(vText(v))]
        if (!si) throw new Error(`no shared string ${vText(v)}`)
        Object.assign(cell, sstValue(si))
      } else if (t === 'inlineStr') {
        if (is) Object.assign(cell, sstValue({ ...is, name: 'si' }))
      } else if (t === 'str') {
        if (v) Object.assign(cell, { kind: 's', val: vText(v) })
      } else if (t === 'b' && v && /^[01]$/.test(vText(v)!))
        Object.assign(cell, { kind: 'b', val: vText(v) })
      else if (t === 'e' && v && ERROR.test(vText(v)!))
        Object.assign(cell, { kind: 'e', val: vText(v) })
      else if ((t === undefined || t === 'n') && (!v || NUMBER.test(vText(v)!))) {
        if (v) Object.assign(cell, { kind: 'n', val: vText(v) })
      } else {
        // the whole cell verbatim, but its address and style index (the line says them)
        const own = { ...c, attrs: c.attrs.filter(([k]) => k !== 'r' && k !== 's') }
        Object.assign(cell, { kind: 'x', val: flat(own), attrs: {} })
      }
      if (cell.kind === undefined && !cell.style && !Object.keys(cell.attrs).length) continue
      cells.push(cell)
    }
    const gap = num - prev - 1
    if (gap > SMALL_GAP) items.push({ gap })
    else for (let k = 1; k <= gap; k++) items.push({ num: prev + k, id: '', attrs: {}, cells: [] })
    items.push({ num, id: '', attrs: rowAttrs, cells } satisfies Row)
    prev = num
  }
  // rows that hold nothing (only spilled results) at the end are not rows of the sheet
  while (items.length) {
    const it = items[items.length - 1]!
    if ('gap' in it || (!it.cells.length && !Object.keys(it.attrs).length)) items.pop()
    else break
  }
  return items
}

/** A frozen split as whole columns or rows within the sheet; a malformed one is none. */
function paneSplit(v: string | undefined, max: number): number {
  const n = Math.trunc(Number(v ?? '0'))
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0
}

/** Selection, scroll position and the selected-tab flag dropped; a frozen pane keeps its split. */
function normaliseViews(views: XEl): string {
  for (const sv of kidsEl(views)) {
    sv.attrs = sv.attrs.filter(([k]) => !VIEW_NOISE.has(k))
    sv.kids = sv.kids.filter((k) => !(k.t === 'el' && k.name === 'selection'))
    const pane = kidsEl(sv).find((k) => k.name === 'pane')
    const state = pane && attr(pane, 'state')
    if (pane && (state === 'frozen' || state === 'frozenSplit')) {
      const xs = paneSplit(attr(pane, 'xSplit'), 16383)
      const ys = paneSplit(attr(pane, 'ySplit'), 1048575)
      pane.attrs = [
        ...pane.attrs.filter(([k]) => k !== 'topLeftCell'),
        ['topLeftCell', colLetters(xs + 1) + (ys + 1)],
      ]
    }
  }
  return flat(views)
}
