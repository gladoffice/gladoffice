// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Pivot layout growth: when a refresh sends an expanded output area (new row
/// or column items entered the source data), the pivotTableDefinition's
/// <location ref="…"> must be widened to match, and the new cells must be
/// clear of pre-existing non-pivot content.  This guard ensures the file is
/// always consistent on disk — an unupdated ref would confuse Excel about
/// which cells belong to the pivot.

import { officeRelationshipKind, readRelationships } from '@gladoffice/ooxml-repair/opc'
import { columnIndex, columnLabel } from '../domain/cell-address'
import {
  PIVOT_SHOW_DATA_AS_BASE_FIELD,
  PIVOT_SHOW_DATA_AS_BASE_ITEM,
  showDataAsToOoxml,
} from '../domain/pivot-value-modes'
import type { PivotRefreshLayout } from '../glad/pivot-definition'
import { pivotOnCache } from '../glad/pivot-parts'
import { patchPivotParts } from '../glad/pivot-patch'
import { workbookDate1904 } from '../glad/xlsx-workbook-xml'
import { GLAD } from '../glad/switch'
import { relsPathFor, resolveRelTarget, type MutablePackage } from './xlsx-drawing-add'
import { buildCacheDefinitionXml, buildPivotTableXml, type PivotAddition } from './xlsx-pivot-add'

export class PivotExpandError extends Error {}

/// Carries the intended new output area for one recomputed pivot.
export interface PivotRefreshUpdate {
  /// xl/pivotTables/pivotTableN.xml; without it, the first one on the cache
  readonly path?: string | undefined
  /// xl/pivotCache/pivotCacheDefinitionN.xml
  readonly cachePath: string
  /// xl/worksheets/sheetN.xml — the sheet that hosts the pivot output.
  /// May be omitted when the renderer only knows the sheet name; then
  /// planCellEditsToXlsx resolves it from sheetName before calling
  /// applyPivotLayoutExpansions.
  readonly worksheetPath?: string | undefined
  /// Sheet name used when worksheetPath is absent (one of the two is required).
  readonly sheetName?: string | undefined
  /// New full output ref (including header row + grand-total row/col),
  /// e.g. "F1:G7".  May equal the current ref (no-op), larger, or (after a
  /// layout edit) smaller.
  readonly newOutputRef: string
  /// The members, those hidden and the lines after a refresh or a slicer.
  readonly layout?: PivotRefreshLayout | undefined
  /// Layout edit (A3): the full edited layout in the pivot-addition shape.
  /// The pivotTableDefinition and pivotCacheDefinition are regenerated from
  /// it — the original name, cacheId, and records rel id stay; the emptied
  /// records part is rebuilt by Excel via refreshOnLoad. The payload's own
  /// `name` is a renderer placeholder and is ignored.
  readonly relayout?: Omit<PivotAddition, 'worksheetPath'> | undefined
}

// ─── Reference helpers ──────────────────────────────────────────────────────

interface CellRef {
  col: number // 0-based column index
  row: number // 0-based row index
}

interface AreaRef {
  start: CellRef
  end: CellRef
}

function parseCellRef(ref: string): CellRef {
  const m = /^([A-Z]+)(\d+)$/.exec(ref.trim().toUpperCase())
  if (!m) throw new PivotExpandError(`Cannot parse cell address "${ref}".`)
  return { col: columnIndex(m[1]!), row: Number(m[2]!) - 1 }
}

function parseAreaRef(ref: string): AreaRef {
  const parts = ref.trim().toUpperCase().split(':')
  if (parts.length !== 2) throw new PivotExpandError(`Cannot parse area ref "${ref}".`)
  return { start: parseCellRef(parts[0]!), end: parseCellRef(parts[1]!) }
}

function areaRefToString(area: AreaRef): string {
  return (
    `${columnLabel(area.start.col)}${area.start.row + 1}` +
    `:${columnLabel(area.end.col)}${area.end.row + 1}`
  )
}

// ─── Package helpers ─────────────────────────────────────────────────────────

/// Find the pivotTable part path linked to a given pivotCacheDefinition via
/// its own rels (pivot table → cache, so we do a reverse scan).
async function findPivotTablePathForCache(
  pkg: MutablePackage,
  cachePath: string,
): Promise<string | null> {
  if (GLAD) return pivotOnCache(pkg, cachePath)
  const allPaths = await pkg.paths()
  const tableRelsPattern = /^xl\/pivotTables\/_rels\/[^/]+\.rels$/
  for (const relsPath of allPaths) {
    if (!tableRelsPattern.test(relsPath)) continue
    const relsXml = await pkg.readText(relsPath)
    // Each pivot table rels file has exactly one pivotCacheDefinition relationship (read
    // as XML: either quote, any prefix, Office's type only)
    const target = readRelationships(relsXml).find(
      (rel) => officeRelationshipKind(rel.type) === 'pivotCacheDefinition',
    )?.target
    if (!target) continue
    // Resolve the target relative to the rels file's directory
    // rels path: xl/pivotTables/_rels/pivotTable1.xml.rels
    // Target: ../pivotCache/pivotCacheDefinition1.xml
    // Resolved: xl/pivotCache/pivotCacheDefinition1.xml
    const relsDir = relsPath.replace(/\/_rels\/[^/]+$/, '')
    const sourcePart = relsPath.replace(/\/_rels\/([^/]+)\.rels$/, '/$1')
    const resolved = resolveRelTarget(sourcePart, target)
    if (resolved !== cachePath) continue
    // The pivot table path: strip _rels/ and .rels suffix
    const tableFilename = relsPath.replace(/.*\/_rels\//, '').replace(/\.rels$/, '')
    return `${relsDir}/${tableFilename}`
  }
  return null
}

/// Read the current <location ref="…"> from a pivot table XML.
function extractLocationRef(pivotTableXml: string): string | null {
  return /<location\b[^>]*\bref="([^"]+)"/.exec(pivotTableXml)?.[1] ?? null
}

/// Replace the ref attribute on the <location …> element.
function updateLocationRef(pivotTableXml: string, newRef: string): string {
  return pivotTableXml.replace(
    /<location\b([^>]*)\bref="[^"]*"([^>]*)>/,
    (_, before, after) => `<location${before}ref="${newRef}"${after}>`,
  )
}

// ─── Conflict detection ───────────────────────────────────────────────────────

/// True when the worksheet XML has any non-empty cell in the given area.
function worksheetHasContentInArea(worksheetXml: string, area: AreaRef): boolean {
  // Walk every <row r="N"> in the range, then every <c r="XX"> in the column band.
  const { start, end } = area
  const rowPattern = /<row\b([^>]*?)>([\s\S]*?)<\/row>/g
  for (const rowMatch of worksheetXml.matchAll(rowPattern)) {
    const rAttr = /\br="(\d+)"/.exec(rowMatch[1] ?? '')
    if (!rAttr) continue
    const rowIdx = Number(rAttr[1]) - 1 // 0-based
    if (rowIdx < start.row || rowIdx > end.row) continue
    // Check each cell in this row
    // Lazy attributes: greedy `[^>]*` swallows the "/" of a self-closing <c/>
    // and makes the match run on to the next </c>, so an empty cell would
    // borrow its neighbour's value.
    const cellPattern = /<c\b([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/g
    for (const cellMatch of rowMatch[2]!.matchAll(cellPattern)) {
      const rCell = /\br="([A-Z]+\d+)"/.exec(cellMatch[1] ?? '')
      if (!rCell) continue
      const colMatch = /^([A-Z]+)/.exec(rCell[1]!)
      if (!colMatch) continue
      const colIdx = columnIndex(colMatch[1]!)
      if (colIdx < start.col || colIdx > end.col) continue
      // Cell exists in area — is it non-empty?
      const cellXml = cellMatch[0]!
      // Self-closing <c .../> or <c with no <v> = empty
      if (cellXml.endsWith('/>')) continue
      if (!/<v[^>]*>/.test(cellXml) && !/<is>/.test(cellXml)) continue
      return true
    }
  }
  return false
}

/// Subtract area B from area A, returning the set of sub-areas in A that are
/// not covered by B. Used to identify the newly-added cells when the pivot
/// grows right or down.
function subtractAreas(outer: AreaRef, inner: AreaRef): AreaRef[] {
  // Only handles the case where inner is fully inside outer (which it always
  // is here: old ⊆ new).
  const result: AreaRef[] = []
  if (
    inner.start.col > outer.start.col ||
    inner.end.col < outer.end.col ||
    inner.start.row > outer.start.row ||
    inner.end.row < outer.end.row
  ) {
    // Generic subtraction: rows below old area
    if (inner.end.row < outer.end.row) {
      result.push({
        start: { col: outer.start.col, row: inner.end.row + 1 },
        end: { col: outer.end.col, row: outer.end.row },
      })
    }
    // Columns to the right of old area (in rows covered by old)
    if (inner.end.col < outer.end.col) {
      result.push({
        start: { col: inner.end.col + 1, row: outer.start.row },
        end: { col: outer.end.col, row: Math.min(inner.end.row, outer.end.row) },
      })
    }
  }
  return result
}

// ─── Main export ─────────────────────────────────────────────────────────────

export async function applyPivotLayoutExpansions(
  pkg: MutablePackage,
  updates: readonly PivotRefreshUpdate[],
  touchedEntries: Set<string>,
  readSheet: (path: string) => Promise<string>,
  customNumFmtId: ((pattern: string) => number) | undefined,
): Promise<void> {
  for (const update of updates) {
    const pivotTablePath = update.path ?? (await findPivotTablePathForCache(pkg, update.cachePath))
    if (!pivotTablePath) {
      // Cache not yet linked to a table (edge case: bare cache from old save) — skip.
      continue
    }

    const pivotTableXml = await pkg.readText(pivotTablePath)
    const currentRef = extractLocationRef(pivotTableXml)
    if (!currentRef) continue

    const oldArea = parseAreaRef(currentRef)
    const newArea = parseAreaRef(update.newOutputRef)
    const sameArea =
      oldArea.start.col === newArea.start.col &&
      oldArea.start.row === newArea.start.row &&
      oldArea.end.col === newArea.end.col &&
      oldArea.end.row === newArea.end.row

    // Same size and no layout edit: no-op.
    if (sameArea && update.relayout === undefined && update.layout === undefined) continue

    // Moved origin (shouldn't happen on refresh, but fail safe).
    if (oldArea.start.col !== newArea.start.col || oldArea.start.row !== newArea.start.row) {
      throw new PivotExpandError(
        `Pivot "${update.newOutputRef}" cannot change its top-left cell during refresh.`,
      )
    }

    const grows = newArea.end.row > oldArea.end.row || newArea.end.col > oldArea.end.col
    if (grows) {
      // Growth — check added cells for pre-existing content. Shrinking needs
      // no check: the renderer already cleared the leftover cells and saved
      // them as ordinary cell edits.
      const worksheetXml = await readSheet(update.worksheetPath!)
      const addedAreas = subtractAreas(newArea, oldArea)
      for (const added of addedAreas) {
        if (worksheetHasContentInArea(worksheetXml, added)) {
          const addedRef = areaRefToString(added)
          throw new PivotExpandError(
            `Pivot expansion into ${addedRef} conflicts with existing worksheet content. ` +
              'Clear the area first or move the pivot.',
          )
        }
      }
    }

    if (update.relayout === undefined) {
      const cacheXml = await pkg.readText(update.cachePath)
      const date1904 = await counts1904(pkg)
      const patched =
        update.layout && patchPivotParts(pivotTableXml, cacheXml, update.layout, date1904)
      const table = patched?.table ?? pivotTableXml
      pkg.write(pivotTablePath, updateLocationRef(table, update.newOutputRef))
      touchedEntries.add(pivotTablePath)
      if (patched && patched.cache !== cacheXml) {
        pkg.write(update.cachePath, patched.cache)
        touchedEntries.add(update.cachePath)
      }
      continue
    }
    await applyPivotRelayout(
      pkg,
      update,
      pivotTablePath,
      pivotTableXml,
      touchedEntries,
      customNumFmtId,
    )
  }
}

const counts1904 = async (pkg: MutablePackage) =>
  (await pkg.has('xl/workbook.xml')) && workbookDate1904(await pkg.readText('xl/workbook.xml'))

/// Layout edit: regenerate the pivotTableDefinition and pivotCacheDefinition
/// from the edited layout, keeping the original name, cacheId, and records
/// rel id. The records part empties (recordCount 0) — refreshOnLoad, set via
/// the same save's pivotCacheRefreshPaths, has Excel rebuild it on open.
async function applyPivotRelayout(
  pkg: MutablePackage,
  update: PivotRefreshUpdate,
  pivotTablePath: string,
  pivotTableXml: string,
  touchedEntries: Set<string>,
  customNumFmtId: ((pattern: string) => number) | undefined,
): Promise<void> {
  const relayout = update.relayout!
  const cacheXml = await pkg.readText(update.cachePath)
  // Both parts are rebuilt from the model, so refuse before touching either when
  // the original carries content the builders cannot reproduce.
  const captions = headerCaptions(pivotTableXml, cacheXml)
  assertOnlyModelledContent(pivotTableXml, 'table', captions)
  assertOnlyModelledContent(cacheXml, 'cache', captions)
  const name = unescapeAttribute(
    /<pivotTableDefinition\b[^>]*?\bname="([^"]*)"/.exec(pivotTableXml)?.[1] ?? '',
  )
  const cacheId = Number(/\bcacheId="(\d+)"/.exec(pivotTableXml)?.[1])
  if (!name || !Number.isInteger(cacheId)) {
    throw new PivotExpandError('The pivot table definition is missing its name or cacheId.')
  }
  const addition: PivotAddition = {
    ...relayout,
    name,
    worksheetPath: update.worksheetPath!,
    location: refToArea(update.newOutputRef),
  }
  pkg.write(pivotTablePath, buildPivotTableXml(cacheId, addition, customNumFmtId))
  touchedEntries.add(pivotTablePath)

  const recordsRelId = /<pivotCacheDefinition\b[^>]*?\br:id="([^"]+)"/.exec(cacheXml)?.[1]
  if (!recordsRelId) {
    throw new PivotExpandError('The pivot cache definition is missing its records relationship.')
  }
  const date1904 = await counts1904(pkg)
  pkg.write(
    update.cachePath,
    buildCacheDefinitionXml(recordsRelId, addition, 0, customNumFmtId, date1904),
  )
  touchedEntries.add(update.cachePath)

  // Empty the records part (found through the cache's rels); Excel rebuilds
  // it from the source on open.
  // the cache's own relationships part (`_rels/cache.xml.rels` for a root-level cache)
  const cacheRelsPath = relsPathFor(update.cachePath)
  if (await pkg.has(cacheRelsPath)) {
    const relsXml = await pkg.readText(cacheRelsPath)
    const target = readRelationships(relsXml).find(
      (rel) => officeRelationshipKind(rel.type) === 'pivotCacheRecords',
    )?.target
    if (target) {
      const recordsPath = resolveRelTarget(update.cachePath, target)
      pkg.write(
        recordsPath,
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
          '<pivotCacheRecords ' +
          'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
          'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
          'count="0"/>',
      )
      touchedEntries.add(recordsPath)
    }
  }
}

// ─── Unmodelled-content guard ──────────────────────────────────────────────────

/// One element start tag, as found by scanTags.
interface ScannedTag {
  readonly name: string
  readonly attributes: readonly string[]
  /// The raw attribute text, for the tags whose written value is fixed.
  readonly raw: string
}

/// What `sharedItems` says of the items it lists. Excel says it also of a field it lists none of,
/// which the builder cannot.
const ITEM_KINDS =
  'containsSemiMixedTypes containsNonDate containsDate containsString containsBlank ' +
  'containsMixedTypes containsNumber containsInteger minValue maxValue minDate maxDate'

/// Every element `buildPivotTableXml` / `buildCacheDefinitionXml` can write, as
/// the space-separated attribute and child-element names the builder emits for
/// it. A layout edit regenerates both parts from the model, so any element or
/// attribute outside this table would be silently dropped on save; the guard
/// below fails closed rather than destroying it.
const MODELLED_ELEMENTS: Readonly<Record<string, { attrs: string; children: string }>> = {
  pivotTableDefinition: {
    attrs:
      'name cacheId applyNumberFormats applyBorderFormats applyFontFormats applyPatternFormats ' +
      'applyAlignmentFormats applyWidthHeightFormats dataCaption updatedVersion createdVersion ' +
      'minRefreshableVersion useAutoFormatting itemPrintTitles compact compactData outline ' +
      'outlineData multipleFieldFilters rowHeaderCaption colHeaderCaption',
    children:
      'location pivotFields rowFields rowItems pageFields colFields colItems dataFields ' +
      'pivotTableStyleInfo filters extLst',
  },
  location: {
    attrs: 'ref firstHeaderRow firstDataRow firstDataCol rowPageCount colPageCount',
    children: '',
  },
  pivotFields: { attrs: 'count', children: 'pivotField' },
  pivotField: { attrs: 'axis showAll compact outline dataField', children: 'items' },
  items: { attrs: 'count', children: 'item' },
  item: { attrs: 'x h t', children: '' },
  rowFields: { attrs: 'count', children: 'field' },
  colFields: { attrs: 'count', children: 'field' },
  field: { attrs: 'x', children: '' },
  rowItems: { attrs: 'count', children: 'i' },
  colItems: { attrs: 'count', children: 'i' },
  i: { attrs: 'r t i', children: 'x' },
  x: { attrs: 'v', children: '' },
  pageFields: { attrs: 'count', children: 'pageField' },
  pageField: { attrs: 'fld item hier', children: '' },
  dataFields: { attrs: 'count', children: 'dataField' },
  dataField: { attrs: 'name fld subtotal showDataAs baseField baseItem numFmtId', children: '' },
  pivotTableStyleInfo: {
    attrs: 'name showRowHeaders showColHeaders showRowStripes showColStripes showLastColumn',
    children: '',
  },
  filters: { attrs: 'count', children: 'filter' },
  filter: { attrs: 'fld type evalOrder id stringValue1 iMeasureFld', children: 'autoFilter' },
  autoFilter: { attrs: 'ref', children: 'filterColumn' },
  filterColumn: { attrs: 'colId', children: 'customFilters top10' },
  customFilters: { attrs: 'and', children: 'customFilter' },
  customFilter: { attrs: 'operator val', children: '' },
  top10: { attrs: 'val', children: '' },
  extLst: { attrs: '', children: 'ext' },
  ext: { attrs: 'uri', children: 'aio:aioPivotGroupings' },
  'aio:aioPivotGroupings': { attrs: 'v', children: '' },
  // refreshOnLoad: set by setPivotRefreshOnLoad on every recompute/relayout
  // save, so a pivot GladOffice itself relaid out carries it on reopen.
  pivotCacheDefinition: {
    attrs:
      'r:id refreshedBy createdVersion refreshedVersion minRefreshableVersion recordCount ' +
      'refreshOnLoad',
    children: 'cacheSource cacheFields',
  },
  cacheSource: { attrs: 'type', children: 'worksheetSource' },
  worksheetSource: { attrs: 'ref sheet', children: '' },
  cacheFields: { attrs: 'count', children: 'cacheField' },
  cacheField: { attrs: 'name numFmtId formula databaseField', children: 'sharedItems' },
  sharedItems: { attrs: `count longText ${ITEM_KINDS}`, children: 's n d b m' },
  s: { attrs: 'v', children: '' },
  n: { attrs: 'v', children: '' },
  d: { attrs: 'v', children: '' },
  b: { attrs: 'v', children: '' },
  m: { attrs: '', children: '' },
}

/// The only pivotTableStyleInfo the builder writes; any other name is a style
/// the model does not carry.
const MODELLED_PIVOT_STYLE = 'PivotStyleLight16'

/// File spellings of the "show values as" modes that reference base fields /
/// base items; only these keep non-zero dataField@baseField/baseItem.
const BASE_FIELD_MODE_OOXML: readonly string[] =
  PIVOT_SHOW_DATA_AS_BASE_FIELD.map(showDataAsToOoxml)
const BASE_ITEM_MODE_OOXML: readonly string[] = PIVOT_SHOW_DATA_AS_BASE_ITEM.map(showDataAsToOoxml)

/// Every element start tag with its attribute names, without namespace
/// declarations (which the builder always rewrites verbatim).
function scanTags(xml: string): ScannedTag[] {
  const tags: ScannedTag[] = []
  const open: string[] = []
  // The closing slash is captured apart from the attributes so an attribute
  // value ending in "/" (ref="A1/") is not mistaken for a self-closing tag.
  const pattern = /<(\/?)([A-Za-z_][\w.:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(xml)) !== null) {
    if (match[1] === '/') {
      open.pop()
      continue
    }
    const raw = match[3] ?? ''
    const attributes: string[] = []
    const attributePattern = /([A-Za-z_][\w.:-]*)\s*=/g
    let attribute: RegExpExecArray | null
    while ((attribute = attributePattern.exec(raw)) !== null) {
      if (attribute[1] !== 'xmlns' && !attribute[1]!.startsWith('xmlns:')) {
        attributes.push(attribute[1]!)
      }
    }
    tags.push({ name: match[2]!, attributes, raw })
    if (match[4] !== '/') open.push(match[2]!)
  }
  return tags
}

function attributeValue(tag: ScannedTag, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(tag.raw)?.[1]
}

/// Fail closed when a pivot or cache part carries content the relayout
/// builders cannot reproduce. Without this, editing a layout silently drops
/// styles, sort/subtotal settings, chart formats, conditional formats and
/// extension content that the in-memory model never modelled.
/// The header captions the builder writes: the cache name of each axis's first field.
/// The cache, not the source, since a source header renamed after the save leaves
/// the caption and the cache field at the old name.
function headerCaptions(tableXml: string, cacheXml: string): Record<string, string | undefined> {
  const names = [...cacheXml.matchAll(/<cacheField\b[^>]*?\bname="([^"]*)"/g)].map((m) =>
    unescapeAttribute(m[1]!),
  )
  const first = (axis: string) => {
    const x = new RegExp(`<${axis}\\b[^>]*>\\s*<field\\b[^>]*?\\bx="(\\d+)"`).exec(tableXml)?.[1]
    return x === undefined ? undefined : names[Number(x)]
  }
  return { rowHeaderCaption: first('rowFields'), colHeaderCaption: first('colFields') }
}

function assertOnlyModelledContent(
  xml: string,
  part: string,
  captions: Record<string, string | undefined>,
): void {
  const unmodelled = (detail: string): PivotExpandError =>
    new PivotExpandError(
      `The pivot ${part} has ${detail}, which a layout edit cannot preserve. ` +
        'Re-create the pivot after changing its layout.',
    )
  for (const tag of scanTags(xml)) {
    const spec = MODELLED_ELEMENTS[tag.name]
    if (spec === undefined) throw unmodelled(`an unmodelled <${tag.name}> section`)
    for (const attribute of tag.attributes) {
      if (!spec.attrs.split(' ').includes(attribute)) {
        throw unmodelled(`an unmodelled <${tag.name} ${attribute}="…"> attribute`)
      }
    }
    if (
      tag.name === 'sharedItems' &&
      !tag.attributes.includes('count') &&
      tag.attributes.length > 0
    )
      throw unmodelled('a field with its items not listed')
    // Attributes the builders write with a fixed value: a different original
    // value is user content the model does not carry.
    if (tag.name === 'pivotTableStyleInfo') {
      const style = attributeValue(tag, 'name')
      if (style !== undefined && style !== MODELLED_PIVOT_STYLE) {
        throw unmodelled(`the pivot table style "${style}"`)
      }
    }
    // The builder captions the header with its axis field's name; any other caption was typed in.
    if (tag.name === 'pivotTableDefinition') {
      for (const caption of ['rowHeaderCaption', 'colHeaderCaption']) {
        const value = attributeValue(tag, caption)
        if (value !== undefined && unescapeAttribute(value) !== captions[caption]) {
          throw unmodelled(`a ${caption} of its own`)
        }
      }
    }
    // dataField@baseField/baseItem are modelled only through a supported
    // base-field "show values as" mode; stray non-zero values the model would
    // rewrite to 0 stay fail-closed.
    if (tag.name === 'dataField') {
      const mode = attributeValue(tag, 'showDataAs')
      const carriesBase = (spellings: readonly string[]): boolean =>
        mode !== undefined && spellings.includes(mode)
      const baseFieldModes = carriesBase(BASE_FIELD_MODE_OOXML)
      const baseItemModes = carriesBase(BASE_ITEM_MODE_OOXML)
      for (const [attribute, modelled] of [
        ['baseField', baseFieldModes],
        ['baseItem', baseItemModes],
      ] as const) {
        const value = attributeValue(tag, attribute)
        if (value !== undefined && value !== '0' && !modelled) {
          throw unmodelled(`a dataField ${attribute}`)
        }
      }
    }
  }
}

function refToArea(ref: string): PivotAddition['location'] {
  const area = parseAreaRef(ref)
  return {
    startRow: area.start.row,
    startColumn: area.start.col,
    endRow: area.end.row,
    endColumn: area.end.col,
  }
}

function unescapeAttribute(input: string): string {
  return input
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}
