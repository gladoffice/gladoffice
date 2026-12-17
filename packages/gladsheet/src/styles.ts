// SPDX-License-Identifier: Apache-2.0
// Cell formats as content-named records (`styles/<name>.txt`): every cellXfs entry resolved to
// its number format, font, fill, border, alignment and protection, named by the hash of its text;
// and the style tables of an xlsx rebuilt from the records in use.
import { attr, el, kidsEl, sha256, type XEl } from '@gladoffice/gladformat'
import { GladsheetError } from './errors'
import { kvEmit, kvParse } from './gst'
import { flat, parseXml } from './xml'

const TABLES = new Set(['numFmts', 'fonts', 'fills', 'borders', 'cellXfs'])
const IDS = new Set(['numFmtId', 'fontId', 'fillId', 'borderId'])

interface Tables {
  numFmts: Map<string, string>
  fonts: string[]
  fills: string[]
  borders: string[]
}

function tablesOf(root: XEl): Tables {
  const t: Tables = { numFmts: new Map(), fonts: [], fills: [], borders: [] }
  for (const ch of kidsEl(root)) {
    if (ch.name === 'numFmts')
      for (const nf of kidsEl(ch))
        t.numFmts.set(attr(nf, 'numFmtId') ?? '', attr(nf, 'formatCode') ?? '')
    else if (ch.name === 'fonts') t.fonts = kidsEl(ch).map(flat)
    else if (ch.name === 'fills') t.fills = kidsEl(ch).map(flat)
    else if (ch.name === 'borders') t.borders = kidsEl(ch).map(flat)
  }
  return t
}

const pick = (arr: string[], id: string | undefined, what: string): string => {
  const v = arr[Number(id ?? '0')]
  if (v === undefined)
    throw new GladsheetError(
      'xlsx',
      `a cell format names ${what} ${id}, which styles.xml does not have`,
    )
  return v
}

function record(xf: XEl, t: Tables): string {
  const nid = attr(xf, 'numFmtId') ?? '0'
  const lines = [
    'numfmt: ' + (t.numFmts.has(nid) ? JSON.stringify(t.numFmts.get(nid)) : nid),
    'font: ' + pick(t.fonts, attr(xf, 'fontId'), 'font'),
    'fill: ' + pick(t.fills, attr(xf, 'fillId'), 'fill'),
    'border: ' + pick(t.borders, attr(xf, 'borderId'), 'border'),
  ]
  for (const ch of kidsEl(xf)) lines.push(ch.name + ': ' + flat(ch))
  const rest = Object.fromEntries(
    xf.attrs.filter(([k]) => !IDS.has(k)).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
  )
  lines.push('xf: ' + kvEmit(rest))
  return lines.join('\n') + '\n'
}

/** A derived one-line summary for people (the comment line of a style file; never read). */
function describe(rec: string): string {
  const bits: string[] = []
  for (const line of rec.split('\n')) {
    const at = line.indexOf(': ')
    const k = line.slice(0, at)
    const v = line.slice(at + 2)
    if (k === 'numfmt' && v !== '0' && v !== '"General"') bits.push('numfmt ' + v)
    else if (k === 'font') {
      const f: string[] = []
      if (v.includes('<b/>')) f.push('bold')
      if (v.includes('<i/>')) f.push('italic')
      const sz = /<sz val="([^"]+)"/.exec(v)
      if (sz) f.push(sz[1] + 'pt')
      const nm = /<name val="([^"]+)"/.exec(v)
      if (nm) f.push(nm[1]!)
      const c = /<color ([^/]*)\/>/.exec(v)
      if (c) f.push('color ' + c[1]!.trim())
      bits.push('font ' + f.join(' '))
    } else if (k === 'fill' && !v.includes('patternType="none"') && !v.includes('gray125')) {
      const c = /<fgColor ([^/]*)\/>/.exec(v)
      bits.push('fill ' + (c ? c[1]!.trim() : v.slice(0, 40)))
    } else if (k === 'border' && v.includes('style="')) {
      const edges = [...v.matchAll(/<(left|right|top|bottom) style="([^"]+)"/g)]
      bits.push('border ' + edges.map((e) => `${e[1]}:${e[2]}`).join(','))
    } else if (k === 'alignment') bits.push('align ' + v.slice(11, -2).trim())
  }
  return bits.join('; ')
}

/** `styles/<name>.txt`: the comment line, then the record */
export const styleFileText = (rec: string): string => '# ' + describe(rec) + '\n' + rec
/** the record of a style file (comment lines dropped) */
export const recordOfFile = (text: string): string =>
  text
    .split('\n')
    .filter((l, i, a) => !l.startsWith('#') && !(i === a.length - 1 && l === ''))
    .map((l) => l + '\n')
    .join('')

interface ReadStyles {
  /** cellXfs index -> style name */
  byIndex: string[]
  /** the styles shell: styles.xml without the global tables, cellStyleXfs inlined */
  shell: XEl
  /** the custom number formats: id -> code */
  numFmts: Map<string, string>
}

/**
 * Resolve styles.xml: every cellXfs entry becomes a record in `styles` (name -> record; names of
 * `taken` records are respected: a different record with a taken name gets a longer one).
 */
export function readStyles(
  root: XEl,
  styles: Map<string, string>,
  taken: Map<string, string>,
): ReadStyles {
  const t = tablesOf(root)
  const xfs = kidsEl(root).find((e) => e.name === 'cellXfs')
  const byIndex: string[] = []
  const byText = new Map<string, string>()
  for (const xf of xfs ? kidsEl(xfs) : []) {
    const rec = record(xf, t)
    let name = byText.get(rec)
    if (!name) {
      const h = sha256(rec)
      let n = 6
      name = h.slice(0, n)
      while ((styles.get(name) ?? taken.get(name) ?? rec) !== rec) name = h.slice(0, (n += 2))
      byText.set(rec, name)
      styles.set(name, rec)
    }
    byIndex.push(name)
  }
  const kids = kidsEl(root)
    .filter((ch) => !TABLES.has(ch.name))
    .map((ch) => (ch.name === 'cellStyleXfs' ? inlineStyleXfs(ch, t) : ch))
  return { byIndex, shell: { ...root, kids }, numFmts: t.numFmts }
}

/**
 * The shell with the custom number formats whose ids are in `held`: a part the codec carries
 * names them by id (a pivot table's data field), so they keep their ids and export numbers
 * the cells' formats around them (docs/format/gladsheet.md, Styles).
 */
export function shellHolding(rs: ReadStyles, held: Set<string>): XEl {
  const kept = [...rs.numFmts].filter(([id]) => held.has(id))
  if (!kept.length) return rs.shell
  // no count: two branches that each keep one would conflict on it; export writes it
  const numFmts = el(
    'numFmts',
    [],
    kept.map(([id, code]) =>
      el('numFmt', [
        ['numFmtId', id],
        ['formatCode', code],
      ]),
    ),
  )
  return { ...rs.shell, kids: [numFmts, ...rs.shell.kids] }
}

function inlineStyleXfs(ch: XEl, t: Tables): XEl {
  return el(
    'cellStyleXfs',
    ch.attrs.filter(([k]) => k !== 'count'),
    kidsEl(ch).map((x) => {
      const nid = attr(x, 'numFmtId') ?? '0'
      const attrs: [string, string][] = x.attrs.filter(([k]) => !IDS.has(k))
      attrs.push(t.numFmts.has(nid) ? ['gs-numfmt', t.numFmts.get(nid)!] : ['gs-numfmt-id', nid])
      const parts = [
        pick(t.fonts, attr(x, 'fontId'), 'font'),
        pick(t.fills, attr(x, 'fillId'), 'fill'),
        pick(t.borders, attr(x, 'borderId'), 'border'),
      ].map((s) => parseXml(s, 'styles'))
      return el('xf', attrs, [...parts, ...kidsEl(x)])
    }),
  )
}

// ---- export ----
const ORDER = [
  'numFmts',
  'fonts',
  'fills',
  'borders',
  'cellStyleXfs',
  'cellXfs',
  'cellStyles',
  'dxfs',
  'tableStyles',
  'colors',
  'extLst',
]

class OutTables {
  /** code -> the id cell formats get */
  numFmts = new Map<string, number>()
  /** id -> code: every custom number format written */
  numFmtIds = new Map<number, string>()
  fonts: string[] = []
  fills: string[] = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
  ]
  borders: string[] = []
  idx(arr: string[], xml: string): number {
    let i = arr.indexOf(xml)
    if (i < 0) i = arr.push(xml) - 1
    return i
  }
  hold(id: number, code: string): void {
    this.numFmtIds.set(id, code)
    if (!this.numFmts.has(code)) this.numFmts.set(code, id)
  }
  numFmt(code: string): number {
    let id = this.numFmts.get(code)
    if (id === undefined) {
      id = 164
      while (this.numFmtIds.has(id)) id++
      this.hold(id, code)
    }
    return id
  }
}

function xfOfRecord(rec: string, t: OutTables, where: string): XEl {
  const d = new Map<string, string>()
  for (const line of rec.split('\n')) {
    if (!line) continue
    const at = line.indexOf(': ')
    if (at < 0)
      throw new GladsheetError('syntax', `not a "key: value" line: ${line.slice(0, 40)}`, where)
    d.set(line.slice(0, at), line.slice(at + 2))
  }
  for (const k of ['numfmt', 'font', 'fill', 'border'])
    if (!d.has(k)) throw new GladsheetError('syntax', `a style record without "${k}"`, where)
  const nf = d.get('numfmt')!
  let nid: number
  if (nf.startsWith('"')) {
    try {
      nid = t.numFmt(JSON.parse(nf) as string)
    } catch {
      throw new GladsheetError('syntax', 'numfmt is not a JSON string or a number', where)
    }
  } else if (/^\d+$/.test(nf)) nid = Number(nf)
  else throw new GladsheetError('syntax', 'numfmt is not a JSON string or a number', where)
  const attrs: [string, string][] = [
    ['numFmtId', String(nid)],
    ['fontId', String(t.idx(t.fonts, d.get('font')!))],
    ['fillId', String(t.idx(t.fills, d.get('fill')!))],
    ['borderId', String(t.idx(t.borders, d.get('border')!))],
  ]
  const kv = kvParse(d.get('xf') ?? '')
  if (!kv) throw new GladsheetError('syntax', 'the xf line is not key=value pairs', where)
  attrs.push(...Object.entries(kv))
  const kids: XEl[] = []
  for (const [k, v] of d)
    if (!['numfmt', 'font', 'fill', 'border', 'xf'].includes(k)) kids.push(parseXml(v, where))
  return el('xf', attrs, kids)
}

/** styles.xml from the shell and the records in use (`names[0]` is the default: index 0). */
export function buildStyles(shell: XEl, names: string[], styles: Map<string, string>): XEl {
  const t = new OutTables()
  const have = new Map<string, XEl>()
  const others: XEl[] = []
  for (const ch of kidsEl(shell))
    if (ch.name === 'numFmts')
      for (const nf of kidsEl(ch)) {
        const id = attr(nf, 'numFmtId') ?? ''
        if (/^\d+$/.test(id)) t.hold(Number(id), attr(nf, 'formatCode') ?? '')
      }
  for (const ch of kidsEl(shell)) {
    if (ch.name !== 'cellStyleXfs') {
      if (ORDER.includes(ch.name)) have.set(ch.name, ch)
      else others.push(ch)
      continue
    }
    const xfs = kidsEl(ch).map((x) => {
      const k = kidsEl(x)
      const part = (n: string) => k.find((e) => e.name === n)
      const [font, fill, border] = [part('font'), part('fill'), part('border')]
      if (!font || !fill || !border)
        throw new GladsheetError(
          'syntax',
          'a cellStyleXfs entry needs its font, fill and border',
          'styles',
        )
      const code = attr(x, 'gs-numfmt')
      const attrs: [string, string][] = [
        [
          'numFmtId',
          String(code !== undefined ? t.numFmt(code) : Number(attr(x, 'gs-numfmt-id') ?? '0')),
        ],
        ['fontId', String(t.idx(t.fonts, flat(font)))],
        ['fillId', String(t.idx(t.fills, flat(fill)))],
        ['borderId', String(t.idx(t.borders, flat(border)))],
        ...x.attrs.filter(([n]) => !n.startsWith('gs-')),
      ]
      return el(
        'xf',
        attrs,
        k.filter((e) => e !== font && e !== fill && e !== border),
      )
    })
    have.set('cellStyleXfs', el('cellStyleXfs', [['count', String(xfs.length)], ...ch.attrs], xfs))
  }
  const cellXfs = names.map((n) => xfOfRecord(styles.get(n)!, t, `styles/${n}.txt`))
  const list = (name: string, child: string[]) =>
    el(
      name,
      [['count', String(child.length)]],
      child.map((s) => parseXml(s, 'styles')),
    )
  if (t.numFmtIds.size)
    have.set(
      'numFmts',
      el(
        'numFmts',
        [['count', String(t.numFmtIds.size)]],
        [...t.numFmtIds]
          .sort((a, b) => a[0] - b[0])
          .map(([id, code]) =>
            el('numFmt', [
              ['numFmtId', String(id)],
              ['formatCode', code],
            ]),
          ),
      ),
    )
  have.set('fonts', list('fonts', t.fonts))
  have.set('fills', list('fills', t.fills))
  have.set('borders', list('borders', t.borders))
  have.set('cellXfs', el('cellXfs', [['count', String(cellXfs.length)]], cellXfs))
  const kids = [...ORDER.filter((n) => have.has(n)).map((n) => have.get(n)!), ...others]
  return { ...shell, kids }
}
