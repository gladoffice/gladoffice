// SPDX-License-Identifier: Apache-2.0
// Table-region resolution and reversible canvas formatting. No engine changes.
import { resolveStroke, makeViewport } from '@gladoffice/pptx-render'
import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser'
import {
  cellBoxes,
  cellText,
  type CellBorder,
  type PptxTableCellSource,
  type PptxTableStyleSource,
  type TableElement,
} from '@gladoffice/artboard/model'
import {
  escapeXmlAttr,
  parseClrMap,
  parseTheme,
  resolveColorNode,
  type PackageArchive,
  type TableElement as PptxTable,
  type TextBody,
  type Theme,
} from '@gladoffice/pptx-engine'
import { tableRowGridCols } from '@gladoffice/pptx-engine/table-grid'
import { EMU_PER_PX } from './units'
import { getBuiltinTableStyleXml } from './builtin-table-styles'
import { readTableImages, writeTableImages } from './table-images'

export const TABLE_FLAGS = [
  'firstRow',
  'firstCol',
  'lastRow',
  'lastCol',
  'bandRow',
  'bandCol',
] as const
const SIDES = ['top', 'right', 'bottom', 'left'] as const
const LINE_TAGS = {
  top: 'a:lnT',
  right: 'a:lnR',
  bottom: 'a:lnB',
  left: 'a:lnL',
  tlToBr: 'a:lnTlToBr',
} as const
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
type Node = Record<string, unknown>
const node = (v: unknown): Node =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Node) : {}
const array = (v: unknown): Node[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]).map(node)
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
})
const builder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  suppressEmptyNode: true,
})
const parse = (xml: string) => node(parser.parse(xml))
const xml = (tag: string, value: unknown) => builder.build({ [tag]: value }) as string
const bool = (v: unknown) => /^(1|true|on)$/i.test(String(v))
const css = (value: string | undefined) => value?.toLowerCase()

/** ST_Guid in Transitional DrawingML requires braces and uppercase hexadecimal. */
export function tableStyleId(value: unknown): string | undefined {
  return typeof value === 'string' &&
    /^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/i.test(value.trim())
    ? value.trim().toUpperCase()
    : undefined
}

/** Change only individual color nodes, leaving mixed run/field/break order untouched. */
function materializeText(value: string, theme: Theme | undefined): string {
  return value
    .replace(
      // attributes end at the first unquoted `/>` or `>`: a self-closing node never runs on
      // to a later node's end tag
      /<a:(schemeClr|sysClr|prstClr)\b(?:[^>"/]|"[^"]*"|\/(?!>))*(?:\/>|>[\s\S]*?<\/a:\1>)/g,
      (match) => builder.build(materialize(parse(match), theme)) as string,
    )
    .replace(
      /(<a:(?:latin|ea|cs)\b[^>]*\btypeface=")[+](mn|mj)-(lt|ea|cs)(")/g,
      (match, before: string, which: string, script: string, after: string) => {
        const font =
          which === 'mj'
            ? script === 'ea'
              ? theme?.majorEaFont
              : script === 'cs'
                ? theme?.majorCsFont
                : theme?.majorFont
            : script === 'ea'
              ? theme?.minorEaFont
              : script === 'cs'
                ? theme?.minorCsFont
                : theme?.minorFont
        return font ? before + escapeXmlAttr(font) + after : match
      },
    )
}

/** Resolve style references once, so an exported style is independent of the new deck's theme. */
function materialize(value: unknown, theme: Theme | undefined, phClr?: string): unknown {
  if (Array.isArray(value)) return value.map((v) => materialize(v, theme, phClr))
  if (!value || typeof value !== 'object') return value
  const out: Node = {}
  for (const [key, raw] of Object.entries(node(value))) {
    const n = node(raw)
    if (['a:schemeClr', 'a:sysClr', 'a:prstClr'].includes(key)) {
      const color = resolveColorNode({ [key]: raw }, theme, phClr)
      if (color) {
        out['a:srgbClr'] = {
          '@_val': color.slice(1, 7),
          ...(color.length === 9
            ? { 'a:alpha': { '@_val': Math.round((parseInt(color.slice(7), 16) / 255) * 100000) } }
            : {}),
        }
        continue
      }
    }
    if (key === 'a:fillRef') {
      const idx = Number(n['@_idx'])
      const tpl = idx > 1000 ? theme?.bgFillStyles?.[idx - 1001] : theme?.fillStyles?.[idx - 1]
      const color = resolveColorNode(n, theme, phClr)
      if (tpl) out['a:fill'] = materialize(tpl, theme, color)
      else if (idx === 0) out['a:fill'] = { 'a:noFill': '' }
      else if (color)
        out['a:fill'] = { 'a:solidFill': { 'a:srgbClr': { '@_val': color.slice(1, 7) } } }
      else out[key] = materialize(raw, theme, phClr)
      continue
    }
    if (key === 'a:lnRef') {
      const idx = Number(n['@_idx'])
      const tpl = theme?.lnStyles?.[idx - 1]
      const color = resolveColorNode(n, theme, phClr)
      if (tpl) Object.assign(out, materialize(tpl, theme, color))
      else
        out['a:ln'] = {
          '@_w': idx === 0 ? 0 : 12700,
          ...(color && idx !== 0
            ? { 'a:solidFill': { 'a:srgbClr': { '@_val': color.slice(1, 7) } } }
            : { 'a:noFill': '' }),
        }
      continue
    }
    if (key === 'a:fontRef') {
      const family = n['@_idx'] === 'major' ? theme?.majorFont : theme?.minorFont
      if (family) {
        out['a:font'] = {
          'a:latin': { '@_typeface': family },
          'a:ea': { '@_typeface': '' },
          'a:cs': { '@_typeface': '' },
        }
        continue
      }
    }
    out[key] = materialize(raw, theme, phClr)
  }
  return out
}

export interface TableStyleContext {
  theme?: Theme
  styles: Map<string, string>
  archive: PackageArchive
  path: string
}

/** parsed parts by archive and path, valid while the part's bytes stay the same */
const parsedParts = new WeakMap<
  PackageArchive,
  Map<string, { bytes: Uint8Array | undefined; value: unknown }>
>()

function parsedPart<T>(archive: PackageArchive, path: string, read: (text: string) => T): T {
  const parts = parsedParts.get(archive) ?? new Map()
  parsedParts.set(archive, parts)
  const bytes = archive.entries.get(path)
  const cached = parts.get(path)
  if (cached && cached.bytes === bytes) return cached.value as T
  const value = read(archive.readText(path) ?? '')
  parts.set(path, { bytes, value })
  return value
}

function readStyles(text: string): Map<string, string> {
  const root = node(parse(text)['a:tblStyleLst'])
  const styles = new Map<string, string>()
  for (const style of array(root['a:tblStyle'])) {
    const id = style['@_styleId']
    if (typeof id === 'string') styles.set(id.toUpperCase(), xml('a:tblStyle', style))
  }
  return styles
}

/** A part's theme (with its own colour map) and the deck's custom table styles. */
export function tableStyleContext(archive: PackageArchive, path: string): TableStyleContext {
  const chain = archive.resolveSlideChain(path)
  const parsed = chain.themePath
    ? parsedPart(archive, chain.themePath, (text) => (text ? parseTheme(text) : undefined))
    : undefined
  const theme = parsed && {
    ...parsed,
    clrMap: parseClrMap(
      chain.masterPath ? (archive.readText(chain.masterPath) ?? undefined) : undefined,
      chain.layoutPath ? (archive.readText(chain.layoutPath) ?? undefined) : undefined,
      archive.readText(path) ?? undefined,
    ),
  }
  const styles = parsedPart(archive, 'ppt/tableStyles.xml', readStyles)
  return { theme, styles, archive, path }
}

type Borders = NonNullable<PptxTableCellSource['borders']>
interface Look {
  fill?: string
  color?: string
  bold?: boolean
  italic?: boolean
  fontFamily?: string
  borders: Borders
}
interface Region {
  fill?: string
  color?: string
  bold?: boolean
  italic?: boolean
  fontFamily?: string
  borders: Partial<Record<'top' | 'right' | 'bottom' | 'left' | 'insideH' | 'insideV', CellBorder>>
}

function readFill(value: unknown, theme?: Theme): string | undefined {
  const n = node(value)
  if ('a:noFill' in n) return 'transparent'
  if ('a:solidFill' in n) return css(resolveColorNode(n['a:solidFill'], theme))
  const stops = array(node(node(n['a:gradFill'])['a:gsLst'])['a:gs'])
  return stops.length ? css(resolveColorNode(stops[0], theme)) : undefined
}
/** The canvas has no separate table-background layer, so composite only for display. */
function overBackground(
  fill: string | undefined,
  background: string | undefined,
): string | undefined {
  if (!fill || fill === 'transparent') return background === 'transparent' ? undefined : background
  if (!background || background === 'transparent' || fill.length !== 9) return fill
  const alpha = parseInt(fill.slice(7), 16) / 255
  const backAlpha = background.length === 9 ? parseInt(background.slice(7), 16) / 255 : 1
  const outAlpha = alpha + backAlpha * (1 - alpha)
  if (!outAlpha) return undefined
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0')
  const color = [1, 3, 5]
    .map((i) =>
      hex(
        (parseInt(fill.slice(i, i + 2), 16) * alpha +
          parseInt(background.slice(i, i + 2), 16) * backAlpha * (1 - alpha)) /
          outAlpha,
      ),
    )
    .join('')
  return '#' + color + (outAlpha < 1 ? hex(outAlpha * 255) : '')
}

function readLine(value: unknown, theme?: Theme): CellBorder | undefined {
  const n = node(value)
  if (!Object.keys(n).length) return undefined
  const color = readFill(n, theme)
  if (color === 'transparent') return { color: '#000000', width: 0 }
  if (!color) return undefined
  const width = Number(n['@_w'] ?? 12700) / EMU_PER_PX
  const preset = node(n['a:prstDash'])['@_val'] as string | undefined
  const dash = resolveStroke(
    { width: 9525, fill: { type: 'solid', color }, dash: preset },
    makeViewport({ cx: 9525, cy: 9525 }, 1),
  )?.dash
  const line: CellBorder = { color, width: Number.isFinite(width) ? width : 2 }
  if (dash && preset) line.strokeDash = { preset, values: dash }
  return line
}
function readRegion(value: unknown): Region {
  const n = node(value),
    tc = node(n['a:tcStyle']),
    tx = node(n['a:tcTxStyle'])
  const result: Region = { borders: {} }
  const fill = readFill(tc['a:fill'])
  if (fill !== undefined) result.fill = fill
  const color = css(resolveColorNode(tx, undefined))
  if (color) result.color = color
  if (tx['@_b'] !== undefined && tx['@_b'] !== 'def') result.bold = bool(tx['@_b'])
  if (tx['@_i'] !== undefined && tx['@_i'] !== 'def') result.italic = bool(tx['@_i'])
  const family = node(node(tx['a:font'])['a:latin'])['@_typeface']
  if (typeof family === 'string' && family) result.fontFamily = family
  const borders = node(tc['a:tcBdr'])
  for (const side of [...SIDES, 'insideH', 'insideV'] as const) {
    const b = readLine(node(borders[`a:${side}`])['a:ln'])
    if (b) result.borders[side] = b
  }
  return result
}

/** Match the grid, including merges, before interpreting index-based provenance. */
function tableGrid(t: TableElement): string {
  return JSON.stringify([
    t.columns.length,
    t.rows.map((r) => r.cells.map((c) => [c.colSpan ?? 1, c.rowSpan ?? 1, !!c.merged])),
  ])
}

/** Validate optional .glad metadata here because the core .glad reader treats it as opaque. */
function fragment(value: unknown, tags: readonly string[]): boolean {
  if (value === undefined) return true
  if (typeof value !== 'string' || XMLValidator.validate(value) !== true) return false
  const roots = Object.keys(parse(value)).filter((k) => !k.startsWith('?'))
  return roots.length === 1 && tags.includes(roots[0]!)
}

export function tableProvenance(t: TableElement): PptxTableStyleSource | undefined {
  const source = t.pptxStyle
  if (!source || source.grid !== tableGrid(t) || !Array.isArray(source.cells)) return undefined
  if (!fragment(source.definitionXml, ['a:tblStyle'])) return undefined
  return source
}

export function cellProvenance(value: unknown): PptxTableCellSource | undefined {
  const n = node(value),
    text = node(n.text)
  if (!Object.keys(node(n.borders)).length || !n.borderXml || !Array.isArray(n.runs))
    return undefined
  for (const key of ['text', 'fontFamily', 'color', 'align'])
    if (typeof text[key] !== 'string') return undefined
  for (const key of ['fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'])
    if (typeof text[key] !== 'number' || !Number.isFinite(text[key])) return undefined
  for (const key of ['italic', 'underline', 'strike'])
    if (typeof text[key] !== 'boolean') return undefined
  if (text.paragraphs !== undefined) {
    if (!Array.isArray(text.paragraphs)) return undefined
    for (const p of text.paragraphs) {
      const runs = node(p).runs
      if (!Array.isArray(runs)) return undefined
      for (const r of runs) {
        const run = node(r)
        if (typeof run.text !== 'string') return undefined
        for (const key of ['fontFamily', 'color', 'href', 'highlight', 'baseline'])
          if (run[key] !== undefined && typeof run[key] !== 'string') return undefined
        for (const key of ['fontSize', 'fontWeight', 'letterSpacing'])
          if (
            run[key] !== undefined &&
            (typeof run[key] !== 'number' || !Number.isFinite(run[key]))
          )
            return undefined
      }
    }
  }
  for (const side of SIDES) {
    const b = node(node(n.borders)[side])
    if (
      typeof b.color !== 'string' ||
      typeof b.width !== 'number' ||
      !Number.isFinite(b.width) ||
      b.width < 0
    )
      return undefined
    if (!fragment(node(n.borderXml)[side], [LINE_TAGS[side]])) return undefined
  }
  if (
    !fragment(n.fillXml, [
      'a:noFill',
      'a:solidFill',
      'a:gradFill',
      'a:pattFill',
      'a:blipFill',
      'a:grpFill',
    ]) ||
    !fragment(n.textXml, ['a:txBody'])
  )
    return undefined
  for (const r of n.runs) {
    const run = node(r)
    if (
      !Number.isInteger(run.start) ||
      !Number.isInteger(run.end) ||
      Number(run.start) < 0 ||
      Number(run.end) < Number(run.start) ||
      !Array.isArray(run.inherited) ||
      run.inherited.some((k) => !STYLE_TEXT.includes(k))
    )
      return undefined
  }
  return value as PptxTableCellSource
}

interface StyledTable {
  styleId?: string
  flags: Partial<Record<(typeof TABLE_FLAGS)[number], boolean>>
  definitionXml?: string
  cells: Map<string, { look: Look; source: Node; body?: TextBody; textXml?: string }>
}

/** Explicit text formatting (including paragraph/list defaults) beats table defaults. */
export const authored = (source: string | undefined) =>
  /(^run$|paragraph defRPr|shape lstStyle|theme hlink| via run$)/.test(source ?? '')
const STYLE_TEXT = ['color', 'bold', 'italic', 'fontFamily'] as const

export function styledTable(src: PptxTable, context: TableStyleContext): StyledTable {
  const table = node(
    node(node(parse(src.anchor.originalXml)['p:graphicFrame'])['a:graphic'])['a:graphicData'],
  )['a:tbl']
  const tbl = node(table),
    pr = node(tbl['a:tblPr'])
  const styleId = tableStyleId(pr['a:tableStyleId'] ?? src.styleId)
  const flags: StyledTable['flags'] = {}
  for (const key of TABLE_FLAGS) if (pr[`@_${key}`] !== undefined) flags[key] = bool(pr[`@_${key}`])
  const raw = styleId
    ? (context.styles.get(styleId.toUpperCase()) ?? getBuiltinTableStyleXml(styleId))
    : undefined
  const resolved = raw
    ? node(materialize(node(parse(raw)['a:tblStyle']), context.theme))
    : undefined
  if (resolved && styleId) resolved['@_styleId'] = styleId
  const definitionXml = resolved ? xml('a:tblStyle', resolved) : undefined
  const regions = new Map<string, Region>()
  for (const key of [
    'wholeTbl',
    'band1H',
    'band2H',
    'band1V',
    'band2V',
    'lastCol',
    'firstCol',
    'lastRow',
    'seCell',
    'swCell',
    'firstRow',
    'neCell',
    'nwCell',
  ])
    regions.set(key, readRegion(resolved?.[`a:${key}`]))
  const bg = readFill(node(resolved?.['a:tblBg'])['a:fill'])
  const cells: StyledTable['cells'] = new Map()
  const rows = array(tbl['a:tr']),
    nr = rows.length,
    nc = src.colWidths.length
  // each cell's own text XML, kept on export while its text is unchanged; a merged cell is
  // often self-closing (`<a:tc hMerge="1"/>`), and when the counts disagree with the parsed
  // tree no cell takes another's text
  const rawRows = [
    ...src.anchor.originalXml.matchAll(/<a:tr\b[^>]*\/>|<a:tr\b[^>]*>[\s\S]*?<\/a:tr>/g),
  ]
  if (rawRows.length !== rows.length) rawRows.length = 0
  rows.forEach((row, r) => {
    const tcs = array(row['a:tc'])
    let rawCells = [
      ...(rawRows[r]?.[0] ?? '').matchAll(/<a:tc\b[^>]*\/>|<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g),
    ]
    if (rawCells.length !== tcs.length) rawCells = []
    const cols = tableRowGridCols(
      tcs.map((tc) => ({
        gridSpan: Number(tc['@_gridSpan'] ?? 1),
        merged: bool(tc['@_hMerge']) || bool(tc['@_vMerge']),
      })),
    )
    tcs.forEach((tc, i) => {
      const c = cols[i]!,
        rs = Number(tc['@_rowSpan'] ?? 1),
        cs = Number(tc['@_gridSpan'] ?? 1)
      const firstRow = !!flags.firstRow && r === 0,
        lastRow = !!flags.lastRow && r + rs === nr
      const firstCol = !!flags.firstCol && c === 0,
        lastCol = !!flags.lastCol && c + cs === nc
      const look: Look = { borders: {}, ...(bg ? { fill: bg } : {}) }
      const merge = (key: string, top = 0, left = 0, bottom = nr, right = nc) => {
        const region = regions.get(key)
        if (!region) return
        const { borders, ...rest } = region
        Object.assign(look, rest)
        if (r === top && borders.top) look.borders.top = borders.top
        if (r + rs === bottom && borders.bottom) look.borders.bottom = borders.bottom
        if (c === left && borders.left) look.borders.left = borders.left
        if (c + cs === right && borders.right) look.borders.right = borders.right
        if (r > top && borders.insideH) look.borders.top = borders.insideH
        if (r + rs < bottom && borders.insideH) look.borders.bottom = borders.insideH
        if (c > left && borders.insideV) look.borders.left = borders.insideV
        if (c + cs < right && borders.insideV) look.borders.right = borders.insideV
      }
      merge('wholeTbl')
      if (flags.bandRow && !firstRow && !lastRow)
        merge((r - (flags.firstRow ? 1 : 0)) % 2 ? 'band2H' : 'band1H', r, 0, r + rs, nc)
      if (flags.bandCol && !firstCol && !lastCol)
        merge((c - (flags.firstCol ? 1 : 0)) % 2 ? 'band2V' : 'band1V', 0, c, nr, c + cs)
      if (lastCol) merge('lastCol', 0, c, nr, nc)
      if (firstCol) merge('firstCol', 0, 0, nr, c + cs)
      if (lastRow) merge('lastRow', r, 0, nr, nc)
      if (lastRow && lastCol) merge('seCell', r, c, nr, nc)
      if (lastRow && firstCol) merge('swCell', r, 0, nr, c + cs)
      if (firstRow) merge('firstRow', 0, 0, r + rs, nc)
      if (firstRow && lastCol) merge('neCell', 0, c, r + rs, nc)
      if (firstRow && firstCol) merge('nwCell', 0, 0, r + rs, c + cs)
      const props = node(tc['a:tcPr'])
      const ownFill = readFill(props, context.theme)
      if (ownFill !== undefined) look.fill = ownFill
      look.fill = overBackground(look.fill, bg)
      for (const side of [...SIDES, 'tlToBr'] as const) {
        const raw = node(props[LINE_TAGS[side]])
        // PowerPoint ignores a zero-width colored cell border; noFill is the explicit removal.
        if (Number(raw['@_w']) === 0 && !('a:noFill' in raw)) continue
        const line = readLine(raw, context.theme)
        if (line) look.borders[side] = line
      }
      const body = src.rows[r]?.[i]?.text ? structuredClone(src.rows[r]![i]!.text!) : undefined
      if (body)
        for (const p of body.paragraphs)
          for (const run of p.runs)
            for (const key of STYLE_TEXT)
              if (look[key] !== undefined && !authored(run.styleSrc?.[key]))
                (run as unknown as Node)[key] = look[key]
      const textXml = /<a:txBody\b[^>]*(?:\/>|>[\s\S]*?<\/a:txBody>)/.exec(
        rawCells[i]?.[0] ?? '',
      )?.[0]
      cells.set(`${r}:${c}`, { look, source: tc, body, textXml })
    })
  })
  return { styleId, flags, definitionXml, cells }
}

const TEXT_KEYS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'italic',
  'underline',
  'strike',
  'color',
  'align',
  'lineHeight',
  'letterSpacing',
  'text',
  'paragraphs',
] as const
/** Snapshot computed values plus authored XML; metadata stays outside editable cells. */
export function keepTableStyle(
  t: TableElement,
  styled: StyledTable,
  context: TableStyleContext,
): void {
  if (styled.styleId) t.styleId = styled.styleId
  Object.assign(t, styled.flags)
  const cells = t.rows.map((r) => r.cells.map(() => null as PptxTableCellSource | null))
  for (const box of cellBoxes(t)) {
    const original = styled.cells.get(`${box.row}:${box.col}`)
    if (!original) continue
    const text = cellText(t, box),
      props = node(original.source['a:tcPr'])
    const snapshot: PptxTableCellSource = {
      fill: box.fill,
      borders: {},
      text: Object.fromEntries(TEXT_KEYS.map((k) => [k, text[k]])) as PptxTableCellSource['text'],
      borderXml: {},
      runs: [],
    }
    for (const side of SIDES) {
      snapshot.borders[side] = box.cell.borders?.[side] ?? {
        color: t.borderColor,
        width: t.borderWidth,
      }
      const raw = props[LINE_TAGS[side]]
      if (raw !== undefined)
        snapshot.borderXml[side] = xml(LINE_TAGS[side], materialize(raw, context.theme))
    }
    for (const tag of [
      'a:noFill',
      'a:solidFill',
      'a:gradFill',
      'a:pattFill',
      'a:blipFill',
      'a:grpFill',
    ])
      if (props[tag] !== undefined)
        snapshot.fillXml = xml(tag, materialize(props[tag], context.theme))
    if (original.textXml) snapshot.textXml = materializeText(original.textXml, context.theme)
    let start = 0
    for (const p of original.body?.paragraphs ?? []) {
      for (const run of p.runs) {
        if (run.paraMark && snapshot.text.text) continue
        snapshot.runs.push({
          start,
          end: start + run.text.length,
          inherited: STYLE_TEXT.filter((k) => !authored(run.styleSrc?.[k])),
        })
        start += run.text.length
      }
      start++
    }
    if (!snapshot.runs.length && !snapshot.text.text)
      snapshot.runs.push({ start: 0, end: 0, inherited: [...STYLE_TEXT] })
    cells[box.row]![box.col] = structuredClone(snapshot)
  }
  t.pptxStyle = {
    styleId: styled.styleId,
    definitionXml: styled.definitionXml,
    grid: tableGrid(t),
    cells,
    images: readTableImages(
      context.archive,
      context.path,
      cells
        .flat()
        .map((cell) =>
          cell ? [cell.fillXml, cell.textXml, ...Object.values(cell.borderXml)].join('') : '',
        )
        .join(''),
    ),
    styleImages: readTableImages(
      context.archive,
      'ppt/tableStyles.xml',
      styled.definitionXml ?? '',
    ),
  }
}

/** Semantic style contents for comparing equivalent definitions across theme contexts. */
function definitionKey(definition: Node, theme: Theme | undefined): string {
  const resolved = node(materialize(definition, theme))
  return JSON.stringify(resolved, (key, value: unknown) => {
    if (key === '@_styleId' || key === '@_styleName' || key.startsWith('@_xmlns')) return undefined
    return value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b, 'en')))
      : value
  })
}

/** A stable local identifier; collisions are checked against the destination style list. */
function definitionGuid(value: string): string {
  const chunks = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35]
    .map((seed) => {
      let hash = seed
      for (let i = 0; i < value.length; i++)
        hash = Math.imul(hash ^ value.charCodeAt(i), 0x01000193)
      return (hash >>> 0).toString(16).padStart(8, '0')
    })
    .join('')
    .toUpperCase()
  return `{${chunks.slice(0, 8)}-${chunks.slice(8, 12)}-${chunks.slice(12, 16)}-${chunks.slice(16, 20)}-${chunks.slice(20)}}`
}

/**
 * Ensure the destination definition and return its exported GUID. Keep the source GUID
 * unless another table has already used it for a different resolved theme definition.
 */
export function writeTableStyle(
  t: TableElement,
  archive: PackageArchive,
  slidePath?: string,
  missingImage: () => void = () => {},
): string | undefined {
  const sourceId = tableStyleId(t.styleId)
  if (!sourceId) return undefined
  const def =
    tableStyleId(t.pptxStyle?.styleId) === sourceId ? t.pptxStyle?.definitionXml : undefined
  const definition =
    typeof def === 'string' && fragment(def, ['a:tblStyle'])
      ? def
      : getBuiltinTableStyleXml(sourceId)
  if (!definition) return sourceId
  const path = 'ppt/tableStyles.xml'
  const root = node(parse(archive.readText(path) ?? '')['a:tblStyleLst'])
  const styles = array(root['a:tblStyle'])
  const rebound = writeTableImages(
    definition,
    t.pptxStyle?.styleImages,
    archive,
    path,
    missingImage,
  )
  let added = node(parse(rebound)['a:tblStyle'])
  if (tableStyleId(added['@_styleId']) !== sourceId) return sourceId
  const theme = slidePath ? tableStyleContext(archive, slidePath).theme : undefined
  const key = definitionKey(added, theme)
  // Keep a compatible built-in theme reference dynamic, especially on patch saves:
  // another untouched slide may use the same GUID with a different theme.
  const builtin = getBuiltinTableStyleXml(sourceId)
  const themed = builtin ? node(parse(builtin)['a:tblStyle']) : undefined
  if (themed && definitionKey(themed, theme) === key) added = themed
  let styleId = sourceId
  let attempt = 0
  for (;;) {
    const existing = styles.find((s) => tableStyleId(s['@_styleId']) === styleId)
    if (!existing) break
    if (definitionKey(existing, theme) === key) return styleId
    styleId = definitionGuid(sourceId + key + String(attempt++))
  }
  added['@_styleId'] = styleId
  root['@_xmlns:a'] ??= A
  root['@_xmlns:r'] ??= 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  root['@_def'] ??= styleId
  root['a:tblStyle'] = [...styles, added]
  const set = (name: string, value: string) =>
    archive.entries.set(name, new TextEncoder().encode(value))
  set(path, xml('a:tblStyleLst', root))
  const relPath = 'ppt/_rels/presentation.xml.rels'
  const relRoot = node(parse(archive.readText(relPath) ?? '')['Relationships'])
  const rels = array(relRoot.Relationship)
  if (!rels.some((r) => String(r['@_Type']).endsWith('/tableStyles'))) {
    const used = new Set(rels.map((r) => String(r['@_Id'])))
    let n = 1
    while (used.has(`rId${n}`)) n++
    rels.push({
      '@_Id': `rId${n}`,
      '@_Type': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles',
      '@_Target': 'tableStyles.xml',
    })
    relRoot.Relationship = rels
    relRoot['@_xmlns'] ??= 'http://schemas.openxmlformats.org/package/2006/relationships'
    set(relPath, xml('Relationships', relRoot))
  }
  const types = node(parse(archive.readText('[Content_Types].xml') ?? '')['Types'])
  const overrides = array(types.Override)
  if (!overrides.some((o) => o['@_PartName'] === '/' + path)) {
    overrides.push({
      '@_PartName': '/' + path,
      '@_ContentType':
        'application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml',
    })
    types.Override = overrides
    set('[Content_Types].xml', xml('Types', types))
  }
  return styleId
}
