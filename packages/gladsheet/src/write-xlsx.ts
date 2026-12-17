// SPDX-License-Identifier: Apache-2.0
// The workbook back to a valid xlsx: worksheets from the sheet files, shared strings and style
// tables rebuilt, counters allocated here (sheetId, rId, localSheetId, style indices),
// `dimension` recomputed, `fullCalcOnLoad` set; cached results written only from `cache/`.
import {
  XML_DECL,
  attr,
  el,
  kidsEl,
  parseRels,
  relsPathOf,
  resolveTarget,
  serializeXml,
  shortOf,
  writeZip,
  enc,
  type Rel,
  type XEl,
} from '@gladoffice/gladformat'
import { colLetters, splitAddr } from './a1'
import { GladsheetError } from './errors'
import { fromRelative } from './formula'
import { REL_BASE } from './gst'
import {
  SHEET_DIRS,
  isRow,
  mapRawStyles,
  stylesUsed,
  type Cell,
  type Row,
  type RowItem,
  type Sheet,
  type Workbook,
} from './model'
import { relsXml } from './read-xlsx'
import { buildStyles } from './styles'
import { flat, parseXml } from './xml'

const SML = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const BASE_XF =
  '<font><sz val="11"/><name val="Calibri"/></font><fill><patternFill patternType="none"/></fill><border><left/><right/><top/><bottom/><diagonal/></border>'
/** the styles part of a workbook whose files have none: one named style, Normal */
const DEFAULT_STYLES_SHELL = `<styleSheet xmlns="${NS_MAIN}"><cellStyleXfs><xf gs-numfmt-id="0">${BASE_XF}</xf></cellStyleXfs><cellStyles><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
/** the default cell format of a workbook whose files name none */
const DEFAULT_RECORD =
  'numfmt: 0\nfont: <font><sz val="11"/><name val="Calibri"/></font>\nfill: <fill><patternFill patternType="none"/></fill>\nborder: <border><left/><right/><top/><bottom/><diagonal/></border>\nxf: xfId=0\n'
/** CT_Workbook's children after which `definedNames` and `calcPr` go */
const BEFORE_NAMES = [
  'fileVersion',
  'fileSharing',
  'workbookPr',
  'workbookProtection',
  'bookViews',
  'sheets',
  'functionGroups',
  'externalReferences',
]

const escText = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;')
const escAttr = (s: string) =>
  escText(s).replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;')
const compact = (text: string, where: string) => XML_DECL + serializeXml(parseXml(text, where))

/**
 * The sheets' part names in the xlsx: allocated in sheet order (`worksheets/sheet1.xml` …), but
 * a part name of another pattern that a sheet file keeps.
 */
export function sheetPartNames(wb: Workbook): string[] {
  const wbDir = wb.workbookPart.includes('/')
    ? wb.workbookPart.slice(0, wb.workbookPart.lastIndexOf('/'))
    : ''
  const inWb = (p: string) => (wbDir ? wbDir + '/' + p : p)
  const taken = new Set<string>([...wb.parts.keys(), ...wb.binary.keys()])
  const own = wb.sheets.map((sh) =>
    sh.part && /\.xml$/.test(sh.part) && !taken.has(sh.part) ? sh.part : undefined,
  )
  for (const p of own) if (p) taken.add(p)
  const free = new Map<string, number>()
  return wb.sheets.map((sh, i) => {
    if (own[i] && own.indexOf(own[i]) === i) return own[i]!
    const dir = `${SHEET_DIRS[shortOf(sh.relType ?? 'worksheet')] ?? 'worksheets'}/sheet`
    let n = free.get(dir) ?? 1
    while (taken.has(inWb(`${dir}${n}.xml`))) n++
    free.set(dir, n + 1)
    taken.add(inWb(`${dir}${n}.xml`))
    return inWb(`${dir}${n}.xml`)
  })
}

export function buildXlsx(wb: Workbook): Uint8Array {
  const wbPart = wb.workbookPart
  const wbDir = wbPart.includes('/') ? wbPart.slice(0, wbPart.lastIndexOf('/')) : ''
  const inWb = (p: string) => (wbDir ? wbDir + '/' + p : p)
  const relTarget = (p: string) =>
    wbDir && p.startsWith(wbDir + '/') ? p.slice(wbDir.length + 1) : '/' + p
  const wbRels: Rel[] = wb.parts.has(relsPathOf(wbPart))
    ? parseRels(wb.parts.get(relsPathOf(wbPart))!, relsPathOf(wbPart), (m, w) => {
        throw new GladsheetError('xml', m, 'parts/' + w)
      })
    : []
  // a Strict workbook's relationship types are in another namespace: new ones follow its own
  const known = wbRels.find((r) => /^(styles|theme)$/.test(shortOf(r.type)))?.type
  const relBase = known ? known.slice(0, known.lastIndexOf('/') + 1) : REL_BASE
  const wroot = parseXml(wb.parts.get(wbPart)!, 'parts/' + wbPart)
  const mainNs = attr(wroot, 'xmlns') ?? NS_MAIN
  const stylesRel = wbRels.find((r) => shortOf(r.type) === 'styles')
  let stylesPart = stylesRel ? resolveTarget(wbPart, stylesRel.target) : undefined
  // styles in use: the default first, the others sorted by name
  const used = stylesUsed(wb.sheets)
  const styles = new Map(wb.styles)
  let def = wb.defaultStyle
  if (!def && used.size) styles.set((def = '(default)'), DEFAULT_RECORD)
  if (def) used.delete(def)
  // a file written by hand may have style files and no styles part: the reader makes one
  let stylesShell = stylesPart ? wb.parts.get(stylesPart) : undefined
  const newStylesPart = !stylesShell && !!def
  if (newStylesPart) {
    stylesPart = inWb('styles.xml')
    stylesShell = DEFAULT_STYLES_SHELL
  }
  const order = [...(def ? [def] : []), ...[...used].sort()]
  const styleIndex = new Map(order.map((n, i) => [n, i]))
  const sIndex = (n: string): string => {
    const i = styleIndex.get(n)
    if (i === undefined)
      throw new GladsheetError('missing', `style ${n} has no file`, `styles/${n}.txt`)
    return String(i)
  }
  const out = new Map<string, Uint8Array>()
  const cts = new Map<string, string>()
  // shared strings in first-use order, after a kept table's (XML the codec keeps verbatim
  // still indexes into it): its part and relationship are reused, never a second table
  const keptSstRel = wbRels.find((r) => shortOf(r.type) === 'sharedStrings')
  const keptSstPart = keptSstRel && resolveTarget(wbPart, keptSstRel.target)
  const keptSst = keptSstPart !== undefined ? wb.parts.get(keptSstPart) : undefined
  const sst: string[] = keptSst
    ? kidsEl(parseXml(keptSst, 'parts/' + keptSstPart)).map((si) => flat(si))
    : []
  const sstIdx = new Map<string, number>()
  sst.forEach((xml, i) => {
    if (!sstIdx.has(xml)) sstIdx.set(xml, i)
  })
  const sstFor = (xml: string) => {
    let i = sstIdx.get(xml)
    if (i === undefined) sstIdx.set(xml, (i = sst.push(xml) - 1))
    return i
  }
  const sheetParts = sheetPartNames(wb)
  wb.sheets.forEach((sh, i) => {
    const pn = sheetParts[i]!
    if (sh.raw !== undefined)
      out.set(pn, enc(mapRawStyles(sh.raw, (v) => (v.startsWith('~') ? sIndex(v.slice(1)) : v))))
    else out.set(pn, enc(sheetXml(sh, sIndex, sstFor)))
    if (sh.contentType || !sh.relType || shortOf(sh.relType) === 'worksheet')
      cts.set(pn, sh.contentType ?? SML + 'worksheet+xml')
    if (sh.rels.length) out.set(relsPathOf(pn), enc(compact(relsXml(sh.rels), relsPathOf(pn))))
  })
  if (sst.length || keptSst !== undefined) {
    const sp = keptSst !== undefined ? keptSstPart! : inWb('sharedStrings.xml')
    out.set(
      sp,
      enc(
        `${XML_DECL}<sst xmlns="${mainNs}" count="${sst.length}" uniqueCount="${sst.length}">${sst.join('')}</sst>`,
      ),
    )
    cts.set(sp, SML + 'sharedStrings+xml')
  }
  if (stylesPart && stylesShell !== undefined)
    out.set(
      stylesPart,
      enc(
        XML_DECL +
          serializeXml(buildStyles(parseXml(stylesShell, 'parts/' + stylesPart), order, styles)),
      ),
    )
  if (newStylesPart) cts.set(stylesPart!, SML + 'styles+xml')
  // the workbook: sheets, names, the active tab, recalculation on load
  const ids = new Set(wbRels.map((r) => r.id))
  let next = 1
  const newRid = () => {
    while (ids.has(`rId${next}`)) next++
    ids.add(`rId${next}`)
    return `rId${next}`
  }
  const rels = [...wbRels]
  const sheetEls = wb.sheets.map((sh, i) => {
    const rid = newRid()
    rels.push({
      id: rid,
      type: sh.relType ?? relBase + 'worksheet',
      target: relTarget(sheetParts[i]!),
      external: false,
    })
    const a: [string, string][] = [
      ['name', sh.name],
      ['sheetId', String(i + 1)],
    ]
    if (sh.state) a.push(['state', sh.state])
    a.push(['r:id', rid])
    return el('sheet', a)
  })
  if (sst.length && keptSst === undefined)
    rels.push({
      id: newRid(),
      type: relBase + 'sharedStrings',
      target: relTarget(inWb('sharedStrings.xml')),
      external: false,
    })
  if (newStylesPart)
    rels.push({
      id: newRid(),
      type: relBase + 'styles',
      target: relTarget(stylesPart!),
      external: false,
    })
  const pos = new Map(wb.sheets.map((s, i) => [s.id, i]))
  const nameEls = wb.names.map((n) => {
    const a: [string, string][] = [['name', n.name]]
    if (n.scope !== undefined) a.push(['localSheetId', String(pos.get(n.scope))])
    a.push(...Object.entries(n.attrs))
    return el('definedName', a, [{ t: 'tx', s: n.ref }])
  })
  const active = wb.activeSheet ? (pos.get(wb.activeSheet) ?? 0) : 0
  const kids: XEl[] = []
  for (const ch of kidsEl(wroot)) {
    if (ch.name === 'definedNames') continue
    if (ch.name === 'sheets') kids.push(el('sheets', [], sheetEls))
    else {
      if (ch.name === 'bookViews' && active)
        for (const v of kidsEl(ch)) v.attrs.push(['activeTab', String(active)])
      if (ch.name === 'calcPr') ch.attrs.push(['fullCalcOnLoad', '1'])
      kids.push(ch)
    }
  }
  // the names, then calcPr, after the last of the children the schema puts before them
  let at = 0
  kids.forEach((k, i) => {
    if (BEFORE_NAMES.includes(k.name)) at = i + 1
  })
  if (nameEls.length) kids.splice(at++, 0, el('definedNames', [], nameEls))
  if (!kids.some((k) => k.name === 'calcPr'))
    kids.splice(at, 0, el('calcPr', [['fullCalcOnLoad', '1']]))
  out.set(wbPart, enc(XML_DECL + serializeXml({ ...wroot, kids })))
  out.set(relsPathOf(wbPart), enc(compact(relsXml(rels), relsPathOf(wbPart))))
  // the other parts
  for (const [p, text] of wb.parts) {
    if (
      p === wbPart ||
      p === relsPathOf(wbPart) ||
      p === stylesPart ||
      p === keptSstPart ||
      p === '[Content_Types].xml'
    )
      continue
    out.set(p, enc(compact(text, 'parts/' + p)))
  }
  for (const [p, m] of wb.binary) out.set(p, wb.media.get(m)!)
  // content types: the kept ones plus the regenerated parts
  const ct = parseXml(wb.parts.get('[Content_Types].xml')!, 'parts/[Content_Types].xml')
  const have = new Set(
    kidsEl(ct)
      .filter((e) => e.name === 'Override')
      .map((e) => (attr(e, 'PartName') ?? '').replace(/^\//, '')),
  )
  for (const [p, c] of [...cts].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
    if (!have.has(p))
      ct.kids.push(
        el('Override', [
          ['PartName', '/' + p],
          ['ContentType', c],
        ]),
      )
  out.set('[Content_Types].xml', enc(XML_DECL + serializeXml(ct)))
  const rank = (n: string) =>
    n === '[Content_Types].xml' ? '0' : n === '_rels/.rels' ? '1' : '2' + n
  return writeZip(
    [...out].sort((a, b) => (rank(a[0]) < rank(b[0]) ? -1 : 1)),
    () => false,
  )
}

function sheetXml(
  sh: Sheet,
  sIndex: (n: string) => string,
  sstFor: (xml: string) => number,
): string {
  const body: string[] = []
  let dim = ''
  for (const sec of sh.sections) {
    if (sec.t === 'x') body.push(sec.xml)
    else if (sec.t === 'cols')
      body.push(
        '<cols>' +
          sec.cols
            .map(
              (c) =>
                '<col' +
                Object.entries(c)
                  .map(
                    ([k, v]) =>
                      ` ${k}="${escAttr(k === 'style' && v.startsWith('~') ? sIndex(v.slice(1)) : v)}"`,
                  )
                  .join('') +
                '/>',
            )
            .join('') +
          '</cols>',
      )
    else if (sec.t === 'merges')
      body.push(
        `<mergeCells count="${sec.refs.length}">` +
          sec.refs.map((r) => `<mergeCell ref="${r}"/>`).join('') +
          '</mergeCells>',
      )
    else {
      const r = rowsXml(sec.items, sh, sIndex, sstFor)
      body.push(r.xml)
      dim = r.dim
    }
  }
  const head = dim ? `<dimension ref="${dim}"/>` : ''
  const at = body[0]?.startsWith('<sheetPr') ? 1 : 0
  body.splice(at, 0, head)
  const close = '</' + /^<([^\s>]+)/.exec(sh.rootTag)![1] + '>'
  return XML_DECL + sh.rootTag + body.join('') + close
}

function rowsXml(
  items: RowItem[],
  sh: Sheet,
  sIndex: (n: string) => string,
  sstFor: (xml: string) => number,
): { xml: string; dim: string } {
  // cached results of array formulas that have no cell line of their own
  const have = new Map<string, Cell>()
  for (const it of items)
    if (isRow(it)) for (const c of it.cells) have.set(colLetters(c.col) + it.num, c)
  const extra = new Map<number, [number, string, string][]>()
  for (const [a, [t, v]] of sh.cache) {
    const at = splitAddr(a)
    if (!at) continue
    const c = have.get(a)
    if (!c) extra.set(at[1], [...(extra.get(at[1]) ?? []), [at[0], t, v]])
  }
  const rows = items.filter(isRow) as Row[]
  const nums = new Set(rows.map((r) => r.num))
  for (const n of extra.keys())
    if (!nums.has(n)) rows.push({ num: n, id: '', attrs: {}, cells: [] })
  rows.sort((a, b) => a.num - b.num)
  let minc = Infinity
  let minr = Infinity
  let maxc = 0
  let maxr = 0
  const out = ['<sheetData>']
  for (const r of rows) {
    const at = [`r="${r.num}"`]
    for (const [k, v] of Object.entries(r.attrs))
      at.push(`${k}="${escAttr(k === 's' && v.startsWith('~') ? sIndex(v.slice(1)) : v)}"`)
    const cells: string[] = []
    const ex = extra.get(r.num) ?? []
    const all: (Cell | [number, string, string])[] = [...r.cells, ...ex].sort(
      (a, b) => (Array.isArray(a) ? a[0] : a.col) - (Array.isArray(b) ? b[0] : b.col),
    )
    for (const c of all) {
      const col = Array.isArray(c) ? c[0] : c.col
      const a1 = colLetters(col) + r.num
      minc = Math.min(minc, col)
      maxc = Math.max(maxc, col)
      minr = Math.min(minr, r.num)
      maxr = Math.max(maxr, r.num)
      const a = [`r="${a1}"`]
      let inner = ''
      const cached = (t: string, v: string) => {
        if (t !== 'n') a.push(`t="${escAttr(t)}"`)
        inner += `<v>${escText(v)}</v>`
      }
      if (Array.isArray(c)) {
        cached(c[1], c[2])
        cells.push(`<c ${a.join(' ')}>${inner}</c>`)
        continue
      }
      if (c.style) a.push(`s="${sIndex(c.style)}"`)
      const { x: xmlInner = '', ...attrs } = c.attrs
      if (c.kind === 'x' && c.val!.startsWith('<c')) {
        // a whole <c> kept verbatim: its own attributes but r and s
        const e = parseXml(c.val!, 'cell')
        for (const [k, v] of e.attrs) if (k !== 'r' && k !== 's') a.push(`${k}="${escAttr(v)}"`)
        inner = kidsEl(e).map(serializeXml).join('')
        cells.push(`<c ${a.join(' ')}>${inner}</c>`)
        continue
      }
      for (const [k, v] of Object.entries(attrs)) a.push(`${k}="${escAttr(v)}"`)
      switch (c.kind) {
        case 'f': {
          const fa = Object.entries(c.fattrs)
            .filter(([k]) => !k.startsWith('gs-'))
            .map(([k, v]) => ` ${k}="${escAttr(v)}"`)
            .join('')
          const text = c.fattrs['gs-abs'] ? c.val! : fromRelative(c.val!, r.num)
          inner = `<f${fa}>${escText(text)}</f>`
          const cv = sh.cache.get(a1)
          if (cv) cached(cv[0], cv[1])
          break
        }
        case 'n':
          inner = `<v>${c.val}</v>`
          break
        case 's':
          a.push('t="s"')
          inner = `<v>${sstFor(`<si><t${/^\s|\s$|\n/.test(c.val!) ? ' xml:space="preserve"' : ''}>${escText(c.val!)}</t></si>`)}</v>`
          break
        case 'b':
          a.push('t="b"')
          inner = `<v>${c.val}</v>`
          break
        case 'e':
          a.push('t="e"')
          inner = `<v>${escText(c.val!)}</v>`
          break
        case 'x':
          a.push('t="s"')
          inner = `<v>${sstFor(c.val!)}</v>`
          break
        default: {
          const cv = sh.cache.get(a1)
          if (cv) cached(cv[0], cv[1])
        }
      }
      inner += xmlInner
      cells.push(`<c ${a.join(' ')}` + (inner ? `>${inner}</c>` : '/>'))
    }
    if (!cells.length && !Object.keys(r.attrs).length) continue
    out.push(`<row ${at.join(' ')}` + (cells.length ? `>${cells.join('')}</row>` : '/>'))
  }
  out.push('</sheetData>')
  const dim = maxr
    ? minc === maxc && minr === maxr
      ? colLetters(minc) + minr
      : `${colLetters(minc)}${minr}:${colLetters(maxc)}${maxr}`
    : ''
  return { xml: out.join(''), dim }
}
