// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Buffer } from 'buffer'
import { sha256 as digest } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

import JSZip from 'jszip'
import { crc32 } from '@gladoffice/platform/png'

import type {
  CellState,
  ChangePlan,
  WorkbookSnapshot,
  WorksheetState,
} from '../domain/workbook.types'
import type {
  WorkbookChartEdit,
  WorkbookRichRun,
  WorkbookStyleEdit,
  WorkbookVisualEdit,
} from '../shared/edit-schemas'
import * as numfmt from 'numfmt'
import { spillsDynamicArray, withFutureFunctionMarkers } from './future-functions'
import { decodeXlsxEscapes, encodeXlsxEscapes } from './xlsx-escapes'
import { MINIMAL_STYLESHEET_XML } from './xlsx-default-styles'
import { applyChartEdit } from './xlsx-chart'
import { applyVisualEdits } from './xlsx-drawing-edit'
import {
  applyVisualAdditions,
  type ChartAdd,
  type DrawingAnchor,
  type ImageAdd,
  relsPathFor,
  resolveRelTarget,
  type ShapeAdd,
} from './xlsx-drawing-add'
import { applyTableAdditions, type TableArea } from './xlsx-table-add'
import { applyTableEdits, type TableEdit } from './xlsx-table-edit'
import { columnNameText, renameColumnsInFormula } from './xlsx-table-headers'
import type { PivotFilterDef } from '../domain/pivot-filters'
import {
  applyPivotAdditions,
  type PivotAddGrouping,
  type PivotAddRowLine,
  type PivotValueSpec,
} from './xlsx-pivot-add'
import type { SheetFilterState } from './xlsx-filter'
import { applyFilterState } from './xlsx-filter'
import {
  addOverride,
  addRelationship,
  elementMarkup,
  officeRelationshipKind,
  readOverrides,
  setAttribute,
  spliceSpans,
  SPREADSHEETML_NAMESPACES,
  withoutSpans,
} from '@gladoffice/ooxml-repair/opc'
import { dropOldContent } from '@gladoffice/ooxml-repair/old-content'
import { PartNames } from './xlsx-part-names'
import {
  editDefinedNameBodies,
  editOpenTag,
  insertWorkbookChild,
  workbookElements,
} from './xlsx-workbook-xml'
import type {
  ParsedRelationship,
  SheetAllocation,
  SheetEditPlan,
  SheetElement,
} from './xlsx-sheets'
import { normalizeOoxmlPartPrefix } from './xlsx-namespace'
import { worksheetCells } from './xlsx-worksheet-cells'
import { canonicalKind, canonicalPart, NonCanonicalPart, packagePart } from './canonical-xml'
import {
  FormulaResultsError,
  STORED_TWICE,
  workbookParts,
  type WorkbookParts,
} from './workbook-parts'
import { dynamicArrayMetadata } from './dynamic-array-metadata'
import {
  attributeValue,
  readXmlTags,
  startTagText,
  type XmlTag,
} from '@gladoffice/platform/xml-tag'
import {
  addWorksheetOverride,
  addWorksheetRelationship,
  applySheetPlanToWorkbookXml,
  assertCloneableSheetScopedDefinedNames,
  buildWorksheetPartXml,
  chartReferencesSheet,
  classifyRemovedSheetRels,
  definedNamesReferenceSheet,
  definedNamesUseToken,
  nextFreeRelationshipId,
  nextFreeRelationshipIds,
  maxSheetIdInWorkbook,
  parseRelationships,
  parseSheetElements,
  partPathForRels,
  pivotCacheReadsFromSheet,
  pivotCacheReadsFromTable,
  prepareClonedSheetRels,
  removePartOverrides,
  removeRelationshipById,
  tableDisplayName,
  renameSheetInPivotCacheSource,
  renameSheetReferencesInChart,
  renameSheetReferencesInDefinedNames,
  renameSheetReferencesInWorksheet,
  sanitizeClonedWorksheetXml,
  SheetEditError,
  stripPageSetupRelIds,
  validateSheetName,
  worksheetReferencesSheet,
} from './xlsx-sheets'
import type { StructuralOp } from './xlsx-structure'
import { applyCfRules, type CfCellArea, type CfWireRule } from './xlsx-cf'
import {
  applyDefinedNamesState,
  DefinedNameError,
  type DefinedNamesState,
} from './xlsx-defined-names'
import { applyDvRules, type DvCellArea, type DvWireRule } from './xlsx-dv'
import { applyPageSetupState, applyPrintAreas, type SheetPageSetupState } from './xlsx-page-setup'
import {
  applyProtectedRanges,
  applySheetProtection,
  applyWorkbookProtection,
  type ProtectedRangeState,
} from './xlsx-protection'
import { applyThemeState, type WorkbookThemeState } from './xlsx-theme'
import { applySheetNotes, type SheetNote } from './xlsx-notes'
import {
  applySparklineAdditions,
  type SheetSparklineAddition,
  type SparklineGroupAdd,
} from './xlsx-sparkline'
import { setPivotRefreshOnLoad } from './xlsx-pivot'
import { applyPivotLayoutExpansions, type PivotRefreshUpdate } from './xlsx-pivot-expand'
import {
  applyHyperlinkEdits,
  ensureRelationshipNamespace,
  type HyperlinkEdit,
} from './xlsx-hyperlinks'
import {
  applyStructuralOps,
  editFormulaLocations,
  inferWorksheetAddresses,
  isShiftingOp,
  listTableColumns,
  parseTablePart,
  shiftChartReferences,
  shiftCrossSheetFormulas,
  shiftOwnTableFormulas,
  shiftDefinedNames,
  shiftDrawingAnchors,
  shiftTablePart,
  shiftVmlObjectAnchors,
  StructuralShiftError,
  type TableColumnInsertion,
  translateSharedFormula,
} from './xlsx-structure'
import { StylesheetEditor } from './xlsx-styles'

/** Shared with the CLI's pre-open check so both layers accept the same files. */
export const XLSX_ZIP_LIMITS = { maxParts: 10_000, maxTotalBytes: 256 * 1024 * 1024 } as const
const MAX_ENTRY_COUNT = XLSX_ZIP_LIMITS.maxParts
const MAX_UNCOMPRESSED_BYTES = XLSX_ZIP_LIMITS.maxTotalBytes
/** Excel grid extent: larger addresses are unaddressable (and unopenable) in Excel */
export const MAX_GRID_ROWS = 1_048_576
export const MAX_GRID_COLUMNS = 16_384

export interface PackageEntry {
  readonly path: string
  readonly size: number
  readonly sha256: string
}

export interface XlsxMutation {
  readonly buffer: Buffer
  readonly touchedEntries: readonly string[]
  /// Entries intentionally dropped from the package (e.g. a stale calcChain).
  readonly removedEntries: readonly string[]
  /// Entries intentionally created (e.g. an added worksheet part).
  readonly addedEntries: readonly string[]
  readonly beforeEntries: readonly PackageEntry[]
  readonly afterEntries: readonly PackageEntry[]
}

export interface SheetStructuralOps {
  readonly sheetName: string
  readonly ops: readonly StructuralOp[]
}

export interface SheetHyperlinkEdits {
  readonly sheetName: string
  readonly edits: readonly HyperlinkEdit[]
}

export interface SheetCfState {
  readonly sheetName: string
  readonly rules: readonly CfWireRule[]
  /** add to the sheet's existing rules instead of replacing them */
  readonly append?: boolean
  /** append mode: the existing rules touching these areas go away */
  readonly remove?: readonly CfCellArea[]
}

export interface SheetDvState {
  readonly sheetName: string
  readonly rules: readonly DvWireRule[]
  readonly append?: boolean
  /** append mode: ranges whose existing rule goes away */
  readonly remove?: readonly DvCellArea[]
}

export interface SheetProtectionState {
  readonly sheetName: string
  readonly protected: boolean
}

/// Full allow-edit-range snapshot for one sheet ([] removes the element).
export interface SheetProtectedRangesState {
  readonly sheetName: string
  readonly ranges: readonly ProtectedRangeState[]
}

/// Recalculated cached values for formula cells: the engine already
/// computed them for the screen, and the save writes them into <v> so the file's
/// inputs and outputs agree even for readers without a formula engine
/// (openpyxl data_only, pandas, preview services).
/// `{ error }` is a result the engine typed as an error; a plain string is
/// text even when it spells one (`="#N/A"`).
export type FormulaCachedValue = string | number | boolean | null | { readonly error: string }

export interface SheetFormulaValues {
  readonly sheetName: string
  readonly cells: readonly {
    readonly row: number
    readonly column: number
    readonly value: FormulaCachedValue
  }[]
}

export interface ImportedXlsx {
  readonly snapshot: WorkbookSnapshot
  readonly sheetNamesById: Readonly<Record<string, string>>
}

export interface CellEdit {
  readonly sheetName: string
  readonly row: number
  readonly column: number
  /// false = style-only edit; the cell's stored content stays untouched.
  readonly writeValue: boolean
  readonly cell: CellState
  readonly style?: WorkbookStyleEdit | undefined
  /// Per-run styling for a rich-text string value.
  readonly rich?: readonly WorkbookRichRun[] | undefined
  /// Reset the cell to the default style (xf 0) before applying `style`.
  readonly styleReset?: boolean | undefined
}

export interface BulkConstantFill {
  readonly sheetName: string
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
  readonly value: string | number | boolean | null
}

/// Read access to the entries of a source package, independent of whether
/// the bytes live in an in-memory JSZip buffer or behind the sidecar.
export interface EntrySource {
  paths(): Promise<readonly string[]>
  has(path: string): Promise<boolean>
  readText(path: string): Promise<string>
  /// False when the entry is too large to load for patching (readText would
  /// fail). Absent means everything is patchable (in-memory sources).
  canPatch?(path: string): Promise<boolean>
  /// Whether the entry's decoded XML text contains `needle`; consulted only
  /// for entries that cannot be patched, to decide skip vs fail-closed.
  containsText?(path: string, needle: string): Promise<boolean>
  /// Drops a cached source string once the planner owns a newer transformed
  /// copy. Streaming sources use this to keep large worksheet saves bounded.
  releaseText?(path: string): void
}

/// The entry-level outcome of patch planning: what an assembler (in-memory
/// JSZip or the sidecar streaming writer) must replace, add, and drop.
export interface MutationPlan {
  readonly replaced: ReadonlyMap<string, string>
  readonly added: ReadonlyMap<string, string>
  /// Non-text entries (media bytes); disjoint from `added`.
  readonly addedBinary: ReadonlyMap<string, Uint8Array>
  readonly removedEntries: readonly string[]
  readonly addedEntries: readonly string[]
  readonly touchedEntries: readonly string[]
}

/// Overlay of pending edits on top of a read-only source package. Planning
/// code reads through the overlay so later stages see earlier rewrites.
/**
 * GladOffice: a part as the save planner reads it. A worksheet in the canonical spelling;
 * the workbook and relationships parts canonical where they can be, else as the
 * namespace-aware writers take them (packagePart): with a comment or processing
 * instruction exactly as written, with only prefixes or defined names inside
 * mc:AlternateContent through the upstream prefix normalization; any other part through
 * that normalization. A part the canonical reader refuses goes through that normalization
 * too: the planner writes it as the writers always have, and only the values pass, which
 * runs when the save writes values, refuses it (docs/spec/editors/spreadsheet.md,
 * Canonical parts).
 */
function savedPartText(raw: string, path: string, strict: boolean): string {
  try {
    const kind = canonicalKind(raw, path)
    if (kind === 'worksheet') return canonicalPart(raw, path)
    if (kind === undefined) return normalizeOoxmlPartPrefix(raw)
    const { text, kept } = packagePart(raw, path)
    return kept === 'markup' ? raw : kept === 'spelling' ? normalizeOoxmlPartPrefix(raw) : text
  } catch (error) {
    if (!strict && error instanceof NonCanonicalPart) return normalizeOoxmlPartPrefix(raw)
    throw error
  }
}

class PackageEditor {
  private readonly overlay = new Map<string, string>()
  private readonly binaryOverlay = new Map<string, Uint8Array>()
  private readonly removed = new Set<string>()
  private readonly addedPaths = new Set<string>()
  /// relationships part → ids handed out for relationships written later in the save
  private readonly reservedIds = new Map<string, Set<string>>()

  /**
   * GladOffice: `strict` for a save that writes values (writesValues): every part it reads
   * is canonical or refused; else a refused part is read as the writers always took it.
   */
  constructor(
    private readonly source: EntrySource,
    readonly strict = true,
  ) {}

  /// One allocator per relationships part per save: an id handed out before its
  /// relationship is written (a new sheet's) is never handed out again.
  reservedRelationshipIds(relsPath: string): ReadonlySet<string> {
    return this.reservedIds.get(relsPath) ?? new Set()
  }

  /// `count` free ids of `relsPath`, reserved until the save writes them.
  async reserveRelationshipIds(relsPath: string, count: number): Promise<string[]> {
    const xml = (await this.has(relsPath)) ? await this.readText(relsPath) : ''
    const ids = nextFreeRelationshipIds(xml, count, this.reservedRelationshipIds(relsPath))
    this.reservedIds.set(relsPath, new Set([...this.reservedRelationshipIds(relsPath), ...ids]))
    return ids
  }

  async paths(): Promise<readonly string[]> {
    const base = (await this.source.paths()).filter((path) => !this.removed.has(path))
    return [...base, ...this.addedPaths, ...this.binaryOverlay.keys()]
  }

  async has(path: string): Promise<boolean> {
    if (this.removed.has(path)) return false
    if (this.overlay.has(path) || this.binaryOverlay.has(path)) return true
    return this.source.has(path)
  }

  /// GladOffice: the parts a save touches are read through the canonical reader
  /// (savedPartText), so every text pattern below sees one spelling and a part it cannot
  /// rewrite safely stops the save (canonical-xml.ts); other parts keep the upstream prefix
  /// normalization.
  async readText(path: string): Promise<string> {
    if (!this.removed.has(path)) {
      const pending = this.overlay.get(path)
      if (pending !== undefined) return pending
      const prepared = this.prepared.get(path)
      if (prepared !== undefined) return prepared
      if (await this.source.has(path)) {
        const raw = await this.source.readText(path)
        const text = savedPartText(raw, path, this.strict)
        this.prepared.set(path, text)
        return text
      }
    }
    throw new Error(`Workbook is missing ${path}.`)
  }
  private readonly prepared = new Map<string, string>()

  write(path: string, content: string): void {
    if (this.removed.has(path)) throw new Error(`Cannot write removed entry ${path}.`)
    this.overlay.set(path, content)
  }

  add(path: string, content: string): void {
    this.addedPaths.add(path)
    this.overlay.set(path, content)
  }

  addBinary(path: string, bytes: Uint8Array): void {
    if (this.removed.has(path)) throw new Error(`Cannot write removed entry ${path}.`)
    this.binaryOverlay.set(path, bytes)
  }

  remove(path: string): void {
    this.overlay.delete(path)
    if (!this.addedPaths.delete(path)) this.removed.add(path)
  }

  async canPatch(path: string): Promise<boolean> {
    if (this.overlay.has(path)) return true
    return this.source.canPatch?.(path) ?? true
  }

  async containsText(path: string, needle: string): Promise<boolean> {
    const pending = this.overlay.get(path)
    if (pending !== undefined) return pending.toLowerCase().includes(needle.toLowerCase())
    if (!this.source.containsText) {
      throw new Error(`Cannot scan ${path} for references.`)
    }
    return this.source.containsText(path, needle)
  }

  releaseSourceText(path: string): void {
    this.prepared.delete(path)
    this.source.releaseText?.(path)
  }

  /// Part names compare without letter case (Open Packaging Conventions): a plan never
  /// adds a part whose name differs from another part's only in case.
  async assertNoCaseCollisions(): Promise<void> {
    const added = new Set([...this.addedPaths, ...this.binaryOverlay.keys()])
    if (added.size === 0) return
    const spellings = new Map<string, Set<string>>()
    for (const path of await this.paths()) {
      const key = path.toLowerCase()
      spellings.set(key, (spellings.get(key) ?? new Set()).add(path))
    }
    for (const path of added) {
      const other = [...(spellings.get(path.toLowerCase()) ?? [])].find((name) => name !== path)
      if (other !== undefined)
        throw new Error(
          `The workbook has a part named ${other}, so ${path} cannot be added: part names ignore letter case.`,
        )
    }
  }

  toPlan(touchedEntries: ReadonlySet<string>): MutationPlan {
    const replaced = new Map<string, string>()
    const added = new Map<string, string>()
    for (const [path, content] of this.overlay) {
      if (this.addedPaths.has(path)) added.set(path, content)
      else replaced.set(path, content)
    }
    return {
      replaced,
      added,
      addedBinary: new Map(this.binaryOverlay),
      removedEntries: [...this.removed].sort(),
      addedEntries: [...this.addedPaths, ...this.binaryOverlay.keys()].sort(),
      touchedEntries: [...touchedEntries].sort(),
    }
  }
}

const DEFAULT_STYLESHEET_XML = MINIMAL_STYLESHEET_XML

const STYLES_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml'

async function addDefaultStylesheet(
  pkg: PackageEditor,
  touchedEntries: Set<string>,
): Promise<void> {
  const stylesPath = 'xl/styles.xml'
  pkg.add(stylesPath, DEFAULT_STYLESHEET_XML)
  touchedEntries.add(stylesPath)

  await addWorkbookPart(pkg, touchedEntries, 'styles', 'styles.xml', STYLES_CONTENT_TYPE)
}

/// A part the workbook relationship of Office's `kind` names, added with that relationship
/// (unless one is there) and its override (unless the part has one), each written by span.
async function addWorkbookPart(
  pkg: PackageEditor,
  touchedEntries: Set<string>,
  kind: string,
  target: string,
  contentType: string,
): Promise<void> {
  const relationshipsPath = 'xl/_rels/workbook.xml.rels'
  const relationships = await pkg.readText(relationshipsPath)
  const rels = await relationshipsOf(pkg, relationshipsPath)
  if (!rels.some((rel) => officeRelationshipKind(rel.type) === kind)) {
    pkg.write(
      relationshipsPath,
      addRelationship(relationships, {
        // never an id this save reserved for a relationship it writes later (a new sheet's)
        id: nextFreeRelationshipId(relationships, pkg.reservedRelationshipIds(relationshipsPath)),
        type: `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kind}`,
        target,
      }),
    )
    touchedEntries.add(relationshipsPath)
  }

  const contentTypesPath = '[Content_Types].xml'
  const contentTypes = await pkg.readText(contentTypesPath)
  const partName = `xl/${target}`.toLowerCase()
  if (
    !readOverrides(contentTypes).some((override) => override.partName.toLowerCase() === partName)
  ) {
    pkg.write(contentTypesPath, addOverride(contentTypes, `xl/${target}`, contentType))
    touchedEntries.add(contentTypesPath)
  }
}

const METADATA_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml'
/// Excel 365's own metadata part for a workbook whose only cell metadata is
/// the dynamic-array flag: `cm="1"` on a cell points at this record.
const DYNAMIC_ARRAY_METADATA_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
  'xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray">' +
  '<metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes>' +
  '<futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata>' +
  '<cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>'

/// The `cm` index to put on spill anchors: 1 for the part written here, the
/// file's own first record marked fDynamic when it has one (dynamicArrayMetadata; a fixed
/// array's record is never taken, Codex review 14), null when it has none.
async function ensureDynamicArrayMetadata(
  pkg: PackageEditor,
  touchedEntries: Set<string>,
): Promise<number | null> {
  const metadataPath = 'xl/metadata.xml'
  if (await pkg.has(metadataPath)) {
    return dynamicArrayMetadata(await pkg.readText(metadataPath), metadataPath).first
  }
  pkg.add(metadataPath, DYNAMIC_ARRAY_METADATA_XML)
  touchedEntries.add(metadataPath)
  await addWorkbookPart(pkg, touchedEntries, 'sheetMetadata', 'metadata.xml', METADATA_CONTENT_TYPE)
  return 1
}

function markDynamicArrayAnchor(worksheetXml: string, address: string, cm: number): string {
  const cellPattern = new RegExp(`<c\\b([^>]*)\\br="${address}"([^>]*)>`)
  return worksheetXml.replace(cellPattern, (open, before: string, after: string) =>
    /\bcm="/.test(open) ? open : `<c${before}r="${address}"${after} cm="${cm}">`,
  )
}

export async function createBufferEntrySource(
  buffer: Buffer,
  /** GladOffice: false for a reader that opens only a few entries: no CRC pass over all,
   * each entry's CRC checked when it is read (Codex reviews 15 and 16) */
  options: { checkCRC32?: boolean } = {},
): Promise<EntrySource> {
  const lazy = options.checkCRC32 === false
  const zip = await loadSafeZip(buffer, options.checkCRC32)
  return {
    paths: async () =>
      Object.entries(zip.files)
        .filter(([, file]) => !file.dir)
        .map(([path]) => path),
    has: async (path) => zip.file(path) !== null,
    // GladOffice: the text as stored; the planner (PackageEditor) and the formula-results
    // pass read the parts a save touches through the canonical reader
    readText: async (path) =>
      lazy ? UTF8.decode(await checkedEntryBytes(zip.file(path), path)) : readTextEntry(zip, path),
  }
}

// GladOffice: as JSZip's text reader decodes (a byte order mark kept)
const UTF8 = new TextDecoder('utf-8', { ignoreBOM: true })

/** GladOffice: an entry's bytes, refused when they do not match the CRC the archive
 * stores for them (an entry renamed on load was checked then) */
async function checkedEntryBytes(entry: JSZip.JSZipObject | null, path: string) {
  if (!entry) throw new Error(`Workbook is missing ${path}.`)
  const bytes = await entry.async('uint8array')
  const stored = (entry as unknown as { _data?: { crc32?: unknown } })._data?.crc32
  if (typeof stored === 'number' && stored >>> 0 !== crc32(bytes))
    throw new Error(`Workbook entry ${path} is damaged: its checksum does not match.`)
  return bytes
}

/// In-memory assembler: applies a plan onto the source buffer with JSZip.
/// Every entry is recompressed, so it stays subject to the whole-package
/// decompression limit — the sidecar streaming assembler is the large-file
/// path.
export async function assembleWithJsZip(source: Buffer, plan: MutationPlan): Promise<XlsxMutation> {
  const zip = await loadSafeZip(source)
  const beforeEntries = await inventoryXlsx(source)
  for (const path of plan.removedEntries) zip.remove(path)
  for (const [path, content] of plan.replaced) zip.file(path, content, { createFolders: false })
  for (const [path, content] of plan.added) zip.file(path, content, { createFolders: false })
  for (const [path, bytes] of plan.addedBinary) zip.file(path, bytes, { createFolders: false })
  const output = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })
  return {
    buffer: Buffer.from(output),
    touchedEntries: plan.touchedEntries,
    removedEntries: plan.removedEntries,
    addedEntries: plan.addedEntries,
    beforeEntries,
    afterEntries: await inventoryXlsx(Buffer.from(output)),
  }
}

export async function readBasicWorkbook(
  buffer: Buffer,
  /** GladOffice: the source of `buffer` when the caller has opened it already */
  opened?: EntrySource,
): Promise<ImportedXlsx> {
  const stored = opened ?? (await createBufferEntrySource(buffer))
  // a read, not a save: prefixed parts are normalized as upstream does
  const zip: EntrySource = {
    ...stored,
    readText: async (path) => normalizeOoxmlPartPrefix(await stored.readText(path)),
  }
  const sharedStrings = await readSharedStrings(zip)
  const sheets: WorksheetState[] = []
  const sheetNamesById: Record<string, string> = {}
  // a read, not a save: the parts as they are, resolved once, and the resolver's sheet
  // list, never a pattern of its own (Codex reviews 13 and 14)
  const parts = await workbookParts(zip, { read: true })
  for (const decodedName of parts.names) {
    const sheetNumber = parts.sheetIds.get(decodedName)
    if (!decodedName || !sheetNumber) continue
    const id = `sheet-${sheetNumber}`
    const worksheetPath = parts.sheets.get(decodedName)
    if (worksheetPath === undefined)
      throw new Error(`Sheet "${decodedName}" was not found in workbook.xml.`)
    const worksheetXml = await zip.readText(worksheetPath)
    sheets.push({
      id,
      name: decodedName,
      cells: parseWorksheetCells(inferWorksheetAddresses(worksheetXml), sharedStrings),
    })
    sheetNamesById[id] = decodedName
  }
  if (sheets.length === 0) throw new Error('Workbook contains no readable worksheets.')
  return {
    snapshot: { revision: 0, sheets },
    sheetNamesById,
  }
}

export async function inventoryXlsx(buffer: Buffer): Promise<readonly PackageEntry[]> {
  const zip = await loadSafeZip(buffer)
  const entries: PackageEntry[] = []
  let totalSize = 0
  for (const [path, file] of Object.entries(zip.files)) {
    if (file.dir) continue
    const bytes = await file.async('uint8array')
    totalSize += bytes.length
    if (totalSize > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('Workbook exceeds the uncompressed size limit.')
    }
    entries.push({ path, size: bytes.length, sha256: sha256(Buffer.from(bytes)) })
  }
  return entries.sort((left, right) => left.path.localeCompare(right.path))
}

export async function applyPlanToXlsx(
  source: Buffer,
  plan: ChangePlan,
  sheetNamesById: Readonly<Record<string, string>>,
): Promise<XlsxMutation> {
  const pkg = new PackageEditor(await createBufferEntrySource(source))
  const touchedEntries = new Set<string>()

  for (const rename of plan.sheetRenames) {
    const workbookPath = 'xl/workbook.xml'
    const workbookXml = await pkg.readText(workbookPath)
    const currentName = sheetNamesById[rename.sheetId]
    if (!currentName) throw new Error(`Missing XLSX sheet mapping for ${rename.sheetId}.`)
    if (currentName !== rename.before)
      throw new Error(`Sheet ${rename.sheetId} no longer has the expected name.`)
    pkg.write(workbookPath, replaceSheetName(workbookXml, currentName, rename.after))
    touchedEntries.add(workbookPath)
  }

  for (const change of plan.cellChanges) {
    const sheetName = sheetNamesById[change.sheetId]
    if (!sheetName) throw new Error(`Missing XLSX sheet mapping for ${change.sheetId}.`)
    const worksheetPath = await resolveWorksheetPath(pkg, sheetName)
    const worksheetXml = inferWorksheetAddresses(await pkg.readText(worksheetPath))
    const actualCell = parseCell(worksheetXml, change.address)
    if (!cellsEqual(actualCell, change.before)) {
      throw new Error(`${sheetName}!${change.address} no longer has the expected content.`)
    }
    pkg.write(worksheetPath, patchCell(worksheetXml, change.address, change.after))
    touchedEntries.add(worksheetPath)
  }

  await pkg.assertNoCaseCollisions()
  return assembleWithJsZip(source, pkg.toPlan(touchedEntries))
}

/// Save path for user edits on streamed workbooks. Unlike applyPlanToXlsx
/// there is no per-cell before-check: the caller gates on the whole-file
/// SHA-256 recorded at open time, which the streamed originals came from.
export async function applyCellEditsToXlsx(
  source: Buffer,
  edits: readonly CellEdit[],
  structuralOps: readonly SheetStructuralOps[] = [],
  chartEdits: readonly WorkbookChartEdit[] = [],
  sheetPlan?: SheetEditPlan,
  filterStates: readonly SheetFilterState[] = [],
  hyperlinkEdits: readonly SheetHyperlinkEdits[] = [],
  cfStates: readonly SheetCfState[] = [],
  dvStates: readonly SheetDvState[] = [],
  sheetProtections: readonly SheetProtectionState[] = [],
  definedNamesState: DefinedNamesState | null = null,
  pageSetupStates: readonly SheetPageSetupState[] = [],
  noteStates: readonly SheetNoteState[] = [],
  formulaValues: readonly SheetFormulaValues[] = [],
): Promise<XlsxMutation> {
  const plan = await planCellEditsToXlsx(
    await createBufferEntrySource(source),
    edits,
    structuralOps,
    chartEdits,
    sheetPlan,
    filterStates,
    hyperlinkEdits,
    cfStates,
    dvStates,
    sheetProtections,
    definedNamesState,
    [],
    pageSetupStates,
    noteStates,
    [],
    [],
    [],
    [],
    [],
    [],
    formulaValues,
  )
  return assembleWithJsZip(source, plan)
}

export interface SheetNoteState {
  readonly sheetName: string
  readonly notes: readonly SheetNote[]
}

export interface SheetVisualAddition {
  readonly sheetName: string
  readonly anchor: DrawingAnchor
  readonly chart?: ChartAdd | undefined
  readonly shape?: ShapeAdd | undefined
  readonly image?: ImageAdd | undefined
}

export interface SheetTableAddition {
  readonly sheetName: string
  readonly area: TableArea
  readonly name: string
  readonly columnNames: readonly string[]
  readonly style?: string | undefined
  readonly bandedRows: boolean
}

/// An edit to one of the file's tables on a sheet (xlsx-table-edit.ts).
export type SheetTableEdit = Omit<TableEdit, 'worksheetPath'> & { readonly sheetName: string }

export interface SheetPivotAddition {
  /// Sheet that receives the pivot output.
  readonly sheetName: string
  readonly sourceSheetName: string
  readonly sourceArea: TableArea
  readonly location: TableArea
  readonly name: string
  readonly fieldNames: readonly string[]
  /// Indices into fieldNames for the row dimension levels (outer → inner).
  readonly rowFieldIndices: readonly number[]
  readonly columnFieldIndex?: number | undefined
  /// Indices into fieldNames for report-filter (page) fields.
  readonly pageFieldIndices?: readonly number[] | undefined
  /// Deduplicated members of the level-0 row field; with multiple levels this
  /// equals rowLevelItems[0].
  readonly rowItems: readonly string[]
  /// Deduplicated member lists per row level (required for multi-level rows, see
  /// PivotAddition).
  readonly rowLevelItems?: readonly (readonly string[])[] | undefined
  /// Row-by-row layout of the output data rows (required for multi-level rows,
  /// see PivotAddition).
  readonly rowLines?: readonly PivotAddRowLine[] | undefined
  readonly columnItems?: readonly string[] | undefined
  /// Multi-level columns: column dimension field indices (outer first; takes
  /// precedence over columnFieldIndex when provided).
  readonly columnFieldIndices?: readonly number[] | undefined
  /// Deduplicated member lists per column level (required with ≥2 column levels,
  /// see PivotAddition).
  readonly colLevelItems?: readonly (readonly string[])[] | undefined
  /// Column-by-column layout of the output data columns (excluding the trailing
  /// grand-total column; required with ≥2 column levels).
  readonly colLines?: readonly PivotAddRowLine[] | undefined
  /// Grouping rules for dimension fields (date/numeric ranges), see PivotAddition.
  readonly groupings?: readonly PivotAddGrouping[] | undefined
  /// Value/label filters plus the filtered-out hidden members, see PivotAddition.
  readonly filters?: readonly PivotFilterDef[] | undefined
  readonly rowHiddenItems?: readonly (readonly number[])[] | undefined
  readonly colHiddenItems?: readonly (readonly number[])[] | undefined
  readonly values: readonly PivotValueSpec[]
}

export type { PivotRefreshUpdate } from './xlsx-pivot-expand'
export { PivotExpandError } from './xlsx-pivot-expand'
export type { SheetSparklineAddition } from './xlsx-sparkline'

/** GladOffice: the row and column operations SAVE_OPERATIONS (formula-results.ts) counts as format-only. */
export const FORMAT_ONLY_STRUCTURE: ReadonlySet<StructuralOp['kind']> = new Set([
  'set-row-size',
  'set-col-size',
  'set-col-style',
])

/** GladOffice: the tab order of the file, as a read finds it. */
async function sheetOrder(source: EntrySource): Promise<readonly string[]> {
  const reader: EntrySource = {
    ...source,
    readText: async (path) => normalizeOoxmlPartPrefix(await source.readText(path)),
  }
  return (await workbookParts(reader, { read: true })).names
}

/**
 * GladOffice: whether a save writes what formulas may read, as SAVE_OPERATIONS classes its
 * requests (docs/spec/editors/spreadsheet.md, One classifier): such a save reads every part
 * it touches canonically and refuses one it cannot (canonical-xml.ts); any other save
 * writes the parts as the namespace-aware writers always took them. A sheet plan changes
 * values when it renames, adds or removes a sheet or its tab order differs, element by
 * element, from `originalOrder` (3D references and names may read the order); one that
 * only hides or shows sheets does not.
 */
function writesValues(save: {
  readonly edits: readonly CellEdit[]
  readonly structuralOps: readonly SheetStructuralOps[]
  readonly sheetPlan: SheetEditPlan | undefined
  readonly definedNamesState: DefinedNamesState | null
  readonly originalOrder: readonly string[]
  readonly [list: string]: unknown
}): boolean {
  const { edits, structuralOps, sheetPlan, definedNamesState, originalOrder, ...lists } = save
  return (
    edits.some((edit) => edit.writeValue) ||
    structuralOps.some((sheet) => sheet.ops.some((op) => !FORMAT_ONLY_STRUCTURE.has(op.kind))) ||
    (sheetPlan !== undefined && sheetPlanChangesValues(sheetPlan, originalOrder)) ||
    definedNamesState !== null ||
    Object.values(lists).some((list) => Array.isArray(list) && list.length > 0)
  )
}

function sheetPlanChangesValues(plan: SheetEditPlan, originalOrder: readonly string[]): boolean {
  return (
    plan.renames.length > 0 ||
    plan.additions.length > 0 ||
    plan.removals.length > 0 ||
    plan.order.length !== originalOrder.length ||
    plan.order.some((name, index) => name !== originalOrder[index])
  )
}

/// Assembler-independent planning: computes the patched entry contents for a
/// set of edits without materializing the output archive.
export async function planCellEditsToXlsx(
  source: EntrySource,
  edits: readonly CellEdit[],
  structuralOps: readonly SheetStructuralOps[] = [],
  chartEdits: readonly WorkbookChartEdit[] = [],
  sheetPlan?: SheetEditPlan,
  filterStates: readonly SheetFilterState[] = [],
  hyperlinkEdits: readonly SheetHyperlinkEdits[] = [],
  cfStates: readonly SheetCfState[] = [],
  dvStates: readonly SheetDvState[] = [],
  sheetProtections: readonly SheetProtectionState[] = [],
  definedNamesState: DefinedNamesState | null = null,
  visualAdditions: readonly SheetVisualAddition[] = [],
  pageSetupStates: readonly SheetPageSetupState[] = [],
  noteStates: readonly SheetNoteState[] = [],
  tableAdditions: readonly SheetTableAddition[] = [],
  pivotAdditions: readonly SheetPivotAddition[] = [],
  pivotCacheRefreshPaths: readonly string[] = [],
  pivotRefreshUpdates: readonly PivotRefreshUpdate[] = [],
  visualEdits: readonly WorkbookVisualEdit[] = [],
  sparklineAdditions: readonly SheetSparklineAddition[] = [],
  formulaValues: readonly SheetFormulaValues[] = [],
  themeState: WorkbookThemeState | null = null,
  workbookProtectionState: { readonly lockStructure: boolean } | null = null,
  protectedRangeStates: readonly SheetProtectedRangesState[] = [],
  bulkConstantFills: readonly BulkConstantFill[] = [],
  tableEdits: readonly SheetTableEdit[] = [],
): Promise<MutationPlan> {
  // A pending pivot pins final coordinates for its source and output; shifts
  // on either sheet, and sheet renames (worksheetSource@sheet), would desync
  // the recorded ranges. Fail closed, mirroring the table-add guard.
  if (pivotAdditions.length > 0) {
    if (sheetPlan !== undefined) {
      throw new Error(
        'A new pivot cannot be saved together with sheet management changes — ' +
          'save the pivot first.',
      )
    }
    const pivotSheets = new Set(
      pivotAdditions.flatMap((pivot) => [pivot.sheetName, pivot.sourceSheetName]),
    )
    // sizes, merges, hiding and outlines move no cell
    const moves = (op: StructuralOp) => /^(insert|remove|move)-(rows|cols)$/.test(op.kind)
    if (structuralOps.some((sheet) => pivotSheets.has(sheet.sheetName) && sheet.ops.some(moves))) {
      throw new Error(
        'A new pivot cannot be saved together with row/column changes on its ' +
          'sheets — save the pivot first.',
      )
    }
  }
  // A pending table add pins final coordinates; row/column shifts on the same
  // sheet would desync the recorded range. The renderer saves before allowing
  // further structural work, so this is a defensive fail-closed check.
  if (tableAdditions.length > 0) {
    const tableSheets = new Set(tableAdditions.map((table) => table.sheetName))
    const shifts = (op: StructuralOp) => op.kind !== 'move-range'
    if (structuralOps.some((sheet) => sheet.ops.some(shifts) && tableSheets.has(sheet.sheetName))) {
      throw new Error(
        'A new table cannot be saved together with row/column changes on its ' +
          'sheet — save the table first.',
      )
    }
  }
  // The defined-names snapshot carries model coordinates and file sheet
  // indices; replaying structural or sheet operations underneath it would
  // desync both. The renderer blocks the combination too.
  if (
    definedNamesState !== null &&
    (structuralOps.some((sheet) => sheet.ops.length > 0) || sheetPlan !== undefined)
  ) {
    throw new DefinedNameError(
      'Defined-name edits cannot be saved together with row/column or sheet ' +
        'changes — save one of them first.',
    )
  }
  const pkg = new PackageEditor(
    source,
    writesValues({
      originalOrder: sheetPlan === undefined ? [] : await sheetOrder(source),
      edits,
      structuralOps,
      sheetPlan,
      filterStates,
      hyperlinkEdits,
      definedNamesState,
      tableAdditions,
      pivotAdditions,
      pivotCacheRefreshPaths,
      pivotRefreshUpdates,
      formulaValues,
      bulkConstantFills,
      tableEdits,
    }),
  )
  const touchedEntries = new Set<string>()
  // GladOffice: the planner edits the workbook at its usual path; a package whose
  // officeDocument relationship names another part refuses (Codex review 12)
  const { workbook: workbookEntry } = await savedParts(pkg)
  if (workbookEntry !== 'xl/workbook.xml')
    throw new NonCanonicalPart(workbookEntry, 'a workbook stored away from xl/workbook.xml')

  // Phase 1: the renames alone, on the file as it was opened. Everything below (phase 2)
  // reads final names, names sheets by final names, and never renames again.
  if (sheetPlan !== undefined && sheetPlan.renames.length > 0) {
    await applySheetRenames(pkg, sheetPlan, touchedEntries)
    sheetPlan = { ...sheetPlan, renames: [] }
  }

  // Added sheets get their parts up front so cell edits, structural ops, and
  // the cross-sheet scan below all see them. Duplicates are seeded from the
  // source sheet's part; their journaled edits replay on top like any other.
  const additions =
    sheetPlan === undefined
      ? []
      : await allocateAddedSheets(
          pkg,
          sheetPlan.additions.map((addition) => addition.name),
        )
  const additionPaths = new Map(additions.map((addition) => [addition.name, addition.path]))
  for (const [index, addition] of additions.entries()) {
    const sourceSheetName = sheetPlan?.additions[index]?.sourceSheetName
    if (sourceSheetName === undefined) {
      pkg.add(addition.path, buildWorksheetPartXml())
      continue
    }
    const sourcePath = await resolveWorksheetPath(pkg, sourceSheetName)
    if (!(await pkg.canPatch(sourcePath))) {
      throw new SheetEditError(
        `${sourcePath} is too large to load — duplicating "${sourceSheetName}" ` +
          'cannot be saved.',
      )
    }
    assertCloneableSheetScopedDefinedNames(await pkg.readText('xl/workbook.xml'), sourceSheetName)
    const sourceXml = await pkg.readText(sourcePath)
    let cloneXml = sanitizeClonedWorksheetXml(sourceXml)
    // the source part's own relationships part (folder/_rels/name.rels, stored in any
    // capitals), wherever the part is stored
    const sourceRelsPath = new PartNames(await pkg.paths()).find(relsPathFor(sourcePath))
    if (sourceRelsPath !== undefined) {
      const rels = prepareClonedSheetRels(await pkg.readText(sourceRelsPath), sourceSheetName)
      if (rels.droppedPrinterSettings) cloneXml = stripPageSetupRelIds(cloneXml)
      if (rels.relsXml !== null) pkg.add(relsPathFor(addition.path), rels.relsXml)
    }
    pkg.add(addition.path, cloneXml)
  }

  const sheetNames = new Set([
    ...edits.map((edit) => edit.sheetName),
    ...bulkConstantFills.map((fill) => fill.sheetName),
    ...structuralOps.map((sheet) => sheet.sheetName),
    ...filterStates.map((state) => state.sheetName),
    ...hyperlinkEdits.map((sheet) => sheet.sheetName),
    ...cfStates.map((state) => state.sheetName),
    ...dvStates.map((state) => state.sheetName),
    ...sheetProtections.map((state) => state.sheetName),
    ...pageSetupStates.map((state) => state.sheetName),
    ...protectedRangeStates.map((state) => state.sheetName),
  ])
  const worksheetXmls = new Map<string, string>()
  const worksheetPaths = new Map<string, string>()
  for (const sheetName of sheetNames) {
    const worksheetPath =
      additionPaths.get(sheetName) ?? (await resolveWorksheetPath(pkg, sheetName))
    worksheetPaths.set(sheetName, worksheetPath)
    // GladOffice: read in the canonical spelling (PackageEditor.readText); a part the save
    // cannot rewrite safely has stopped it there.
    const worksheetXml = await pkg.readText(worksheetPath)
    // A chart sheet holds one chart and no cells; the renderer refuses edits there.
    if (/<(?:\w+:)?chartsheet[\s>/]/.test(worksheetXml)) {
      throw new SheetEditError(`"${sheetName}" is a chart sheet; its cells cannot be edited.`)
    }
    // An Excel 5 dialog sheet has no cells either; it is kept as the part it is.
    if (/<(?:\w+:)?dialogsheet[\s>/]/.test(worksheetXml)) {
      throw new SheetEditError(`"${sheetName}" is a dialog sheet; its cells cannot be edited.`)
    }
    // Every later anchor lookup would report a bare "no sheetData"; name the
    // part and what was read so an empty or truncated extraction is visible.
    if (!worksheetXml.includes('<sheetData')) {
      throw new Error(
        `${worksheetPath} (sheet "${sheetName}") has no sheetData element — ` +
          `${worksheetXml.length} characters read.`,
      )
    }
    worksheetXmls.set(sheetName, worksheetXml)
    pkg.releaseSourceText(worksheetPath)
  }

  // Pivot layout expansion: conflict-check and update pivotTableDefinition
  // location refs before any cell edits are applied, so the worksheetXml
  // seen by worksheetHasContentInArea reflects the pre-edit state.
  if (pivotRefreshUpdates.length > 0) {
    // The renderer only carries the sheet name; resolve it to a part path here
    // before expanding.
    const resolvedUpdates: PivotRefreshUpdate[] = []
    for (const update of pivotRefreshUpdates) {
      const worksheetPath =
        update.worksheetPath ??
        (update.sheetName !== undefined
          ? await resolveWorksheetPath(pkg, update.sheetName)
          : undefined)
      if (worksheetPath === undefined) {
        throw new Error('A pivot refresh update needs a worksheetPath or sheetName.')
      }
      resolvedUpdates.push({ ...update, worksheetPath })
    }
    await applyPivotLayoutExpansions(pkg, resolvedUpdates, touchedEntries)
  }

  // Stylesheet editor created up front: cell-edit styles and CF need it, and
  // 'set-col-style' structural ops (select-all/full-column formatting) intern
  // their column xf during the structural pass below.
  let stylesheet: StylesheetEditor | null = null
  const stylesPath = 'xl/styles.xml'
  if (
    edits.some((edit) => edit.style !== undefined) ||
    cfStates.length > 0 ||
    structuralOps.some(({ ops }) => ops.some((op) => op.kind === 'set-col-style'))
  ) {
    if (!(await pkg.has(stylesPath))) await addDefaultStylesheet(pkg, touchedEntries)
    stylesheet = new StylesheetEditor(await pkg.readText(stylesPath))
  }
  const resolveColStyle =
    stylesheet === null
      ? undefined
      : (baseXfIndex: number, delta: WorkbookStyleEdit) =>
          stylesheet!.resolveStyle(baseXfIndex, delta)

  // Structural operations replay first: journaled cell edits are already in
  // the post-operation coordinate space. Qualified references from other
  // sheets, defined names, and chart series shift along with the edited sheet.
  const workbookPath = 'xl/workbook.xml'
  const sheetParts = await worksheetPartPaths(pkg)
  // a worksheet the relationships name, wherever and however it is spelled, or a new one
  const addedSheetPaths = new Set(additionPaths.values())
  const isWorksheetPart = (path: string) => sheetParts.has(path) || addedSheetPaths.has(path)
  // charts likewise: the parts chart relationships name (read once, on the first shift)
  let tableParts: Set<string> | undefined
  let chartParts: Set<string> | undefined
  const originalWorkbookXml = await pkg.readText(workbookPath)
  let workbookXml = originalWorkbookXml
  const pendingTableColumnSyncs: Array<{
    sheetName: string
    partPath: string
    insertions: TableColumnInsertion[]
  }> = []
  // Only shifting ops desync a pivot cache's recorded source range; sizing,
  // visibility, and outline ops on the source sheet are safe to save.
  const pivotCacheDefinitionPaths = structuralOps.some(({ ops }) => ops.some(isShiftingOp))
    ? [...(await partsNamedBy(pkg, 'pivotCacheDefinition'))]
    : []
  for (const { sheetName, ops } of structuralOps) {
    if (ops.length === 0) continue
    // a pivot reading the sheet directly or one of its tables by name
    const shifting = ops.some(isShiftingOp)
    const tables = new Set(
      [
        ...(shifting && pivotCacheDefinitionPaths.length > 0
          ? await tablesOnSheet(pkg, worksheetPaths.get(sheetName))
          : new Map<string, string>()
        ).values(),
      ].map((name) => name.toLowerCase()),
    )
    for (const cachePath of shifting ? pivotCacheDefinitionPaths : []) {
      const cacheXml = await pkg.readText(cachePath)
      if (
        pivotCacheReadsFromSheet(cacheXml, sheetName) ||
        pivotCacheReadsFromTable(cacheXml, tables)
      ) {
        throw new StructuralShiftError(
          `A pivot table reads its source data from "${sheetName}" — ` +
            'row/column changes there cannot be saved.',
        )
      }
    }
    worksheetXmls.set(
      sheetName,
      applyStructuralOps(worksheetXmls.get(sheetName) ?? '', ops, sheetName, resolveColStyle),
    )
    const editedPath = worksheetPaths.get(sheetName)
    if (editedPath !== undefined) {
      const tableInsertions: Array<{ partPath: string; insertions: TableColumnInsertion[] }> = []
      await shiftAnchoredSheetParts(
        pkg,
        editedPath,
        worksheetXmls.get(sheetName) ?? '',
        ops,
        touchedEntries,
        tableInsertions,
      )
      for (const entry of tableInsertions) {
        pendingTableColumnSyncs.push({ sheetName, ...entry })
      }
    }
    const nameByPath = new Map([...worksheetPaths].map(([name, path]) => [path, name]))
    chartParts ??= await partsNamedBy(pkg, 'chart')
    tableParts ??= await partsNamedBy(pkg, 'table')
    // the edited sheet's own tables read it unqualified
    const ownTables = await tablesOnSheet(pkg, editedPath)
    for (const path of await pkg.paths()) {
      const isOtherSheet = isWorksheetPart(path) && path !== editedPath
      // a worksheet stored under xl/charts/ is still a worksheet; a table's calculated
      // column and totals formulas move like any other part's
      const isChart = !isWorksheetPart(path) && (chartParts.has(path) || tableParts.has(path))
      if (!isOtherSheet && !isChart) continue
      // A sheet with its own pending edits lives in worksheetXmls — shift that
      // copy, or the final write-back would overwrite this pass.
      const trackedName = nameByPath.get(path)
      if (trackedName === undefined && !(await pkg.canPatch(path))) {
        // Too large to rewrite: safe to leave alone unless it references the
        // shifted sheet — an unshifted qualified reference would corrupt it.
        if (await mayReferenceSheet(pkg, path, sheetName)) {
          throw new Error(
            `${path} references "${sheetName}" but is too large to rewrite — ` +
              'this structural change cannot be saved.',
          )
        }
        continue
      }
      const xml =
        trackedName !== undefined
          ? (worksheetXmls.get(trackedName) ?? '')
          : await pkg.readText(path)
      const shifted = ownTables.has(path)
        ? shiftOwnTableFormulas(xml, sheetName, ops)
        : isChart
          ? shiftChartReferences(xml, sheetName, ops)
          : shiftCrossSheetFormulas(xml, sheetName, ops)
      if (shifted === xml) continue
      if (trackedName !== undefined) {
        worksheetXmls.set(trackedName, shifted)
      } else {
        pkg.write(path, shifted)
        touchedEntries.add(path)
      }
    }
    const shiftedWorkbook = shiftDefinedNames(workbookXml, sheetName, ops)
    if (shiftedWorkbook !== workbookXml) {
      workbookXml = shiftedWorkbook
      pkg.write(workbookPath, workbookXml)
      touchedEntries.add(workbookPath)
    }
  }

  const spillEdits = edits.filter(
    (edit) => edit.writeValue && edit.cell.formula && spillsDynamicArray(edit.cell.formula),
  )
  const dynamicArrayCm =
    spillEdits.length > 0 ? await ensureDynamicArrayMetadata(pkg, touchedEntries) : null

  const editsBySheet = groupBySheet(edits)
  const fillsBySheet = groupBySheet(bulkConstantFills)
  // (stylesheet was created before the structural pass — see above)
  // Apply declarative fills and explicit edits in one worksheet pass. A
  // per-cell edit runs after the fill and remains authoritative, while a
  // 300MB sheet avoids allocating two successive full-size output strings.
  const cellMutationSheets = new Set([...fillsBySheet.keys(), ...editsBySheet.keys()])
  for (const sheetName of cellMutationSheets) {
    const worksheetXml = inferWorksheetAddresses(worksheetXmls.get(sheetName) ?? '')
    const cellMutations = groupCellMutations(
      fillsBySheet.get(sheetName) ?? [],
      editsBySheet.get(sheetName) ?? [],
    )
    const materialized = clearRewrittenArrayRanges(
      materializeEditedSharedFormulaGroups(worksheetXml, cellMutations),
      cellMutations,
    )
    const dimensionPatch = worksheetDimensionPatcher(cellMutations, materialized)
    const edited = transformWorksheetCells(
      materialized,
      cellMutations,
      (cellXml, rowNumber, column, mutation) => {
        let result = cellXml
        if (mutation.fill) {
          result = applyEditToCellXml(
            result,
            toA1Address(rowNumber - 1, column),
            {
              sheetName,
              row: rowNumber - 1,
              column,
              writeValue: true,
              cell: { value: mutation.fill.value },
            },
            stylesheet,
          )
        }
        return mutation.edits
          ? applyCellEdits(result, rowNumber, column, mutation.edits, stylesheet)
          : result
      },
      true,
      dimensionPatch?.patch,
    )
    // No <dimension> tag to grow in place: fall back to a full-scan rebuild.
    worksheetXmls.set(
      sheetName,
      dimensionPatch !== null && !dimensionPatch.matched()
        ? expandWorksheetDimensionToCells(edited)
        : edited,
    )
  }
  if (dynamicArrayCm !== null) {
    for (const [sheetName, group] of groupBySheet(spillEdits)) {
      let worksheetXml = worksheetXmls.get(sheetName) ?? ''
      for (const edit of group) {
        worksheetXml = markDynamicArrayAnchor(
          worksheetXml,
          toA1Address(edit.row, edit.column),
          dynamicArrayCm,
        )
      }
      worksheetXmls.set(sheetName, worksheetXml)
    }
  }
  // Recalculated formula results: refresh each formula cell's cached
  // <v> while leaving its <f> alone. Applied after the value edits so a cell the
  // user turned into a literal keeps that literal.
  for (const sheet of formulaValues) {
    if (sheet.cells.length === 0) continue
    const worksheetXml = worksheetXmls.get(sheet.sheetName)
    if (worksheetXml === undefined) continue
    worksheetXmls.set(
      sheet.sheetName,
      transformWorksheetCells(
        worksheetXml,
        groupFormulaValuesByCell(sheet.cells),
        (cellXml, rowNumber, column, value) =>
          patchFormulaCachedValue(cellXml, toA1Address(rowNumber - 1, column), value),
        false,
      ),
    )
  }
  // Columns inserted inside a table got generated names during the structural
  // pass. Excel requires each header cell to spell its column's name: write it into a
  // still-empty header cell (syncTableHeaders takes the header the same save wrote).
  if (pendingTableColumnSyncs.length > 0) {
    const sharedStrings = await readSharedStrings(pkg)
    for (const sync of pendingTableColumnSyncs) {
      let worksheetXml = worksheetXmls.get(sync.sheetName)
      if (worksheetXml === undefined) continue
      for (const insertion of sync.insertions) {
        if (insertion.headerRow === null) continue
        for (const column of insertion.columns) {
          const address = toA1Address(insertion.headerRow, column.column)
          const header = readHeaderCellText(worksheetXml, address, sharedStrings)
          if (header.kind !== 'blank') continue
          worksheetXml = writeHeaderCellText(worksheetXml, address, column.name)
        }
      }
      worksheetXmls.set(sync.sheetName, worksheetXml)
    }
  }

  // Hyperlink edits carry final coordinates, so they apply after the
  // structural replay; the rels sibling is created or rewritten alongside.
  for (const sheet of hyperlinkEdits) {
    if (sheet.edits.length === 0) continue
    const worksheetPath = worksheetPaths.get(sheet.sheetName)
    const worksheetXml = worksheetXmls.get(sheet.sheetName)
    if (!worksheetPath || worksheetXml === undefined) continue
    const relsPath = relsPathFor(worksheetPath)
    const relsExisted = await pkg.has(relsPath)
    const relsXml = relsExisted ? await pkg.readText(relsPath) : null
    const patch = applyHyperlinkEdits(worksheetXml, relsXml, sheet.edits)
    worksheetXmls.set(
      sheet.sheetName,
      ensureRelationshipNamespace(patch.worksheetXml, worksheetPath),
    )
    if (patch.relsChanged && patch.relsXml !== null) {
      if (relsExisted) {
        pkg.write(relsPath, patch.relsXml)
      } else {
        pkg.add(relsPath, patch.relsXml)
      }
      touchedEntries.add(relsPath)
    }
  }

  // Conditional formatting is declarative like filters: every section on a
  // dirty sheet is rewritten from the snapshot (final coordinates).
  for (const state of cfStates) {
    const worksheetXml = worksheetXmls.get(state.sheetName)
    if (worksheetXml === undefined || stylesheet === null) continue
    worksheetXmls.set(
      state.sheetName,
      applyCfRules(worksheetXml, state.rules, stylesheet, {
        append: state.append,
        remove: state.remove,
      }),
    )
  }

  // Data validation follows the same declarative rewrite.
  for (const state of dvStates) {
    const worksheetXml = worksheetXmls.get(state.sheetName)
    if (worksheetXml === undefined) continue
    worksheetXmls.set(
      state.sheetName,
      applyDvRules(worksheetXml, state.rules, { append: state.append, remove: state.remove }),
    )
  }

  for (const state of sheetProtections) {
    const worksheetXml = worksheetXmls.get(state.sheetName)
    if (worksheetXml === undefined) continue
    worksheetXmls.set(state.sheetName, applySheetProtection(worksheetXml, state.protected))
  }

  // Allow-edit ranges are declarative snapshots, like filters.
  for (const state of protectedRangeStates) {
    const worksheetXml = worksheetXmls.get(state.sheetName)
    if (worksheetXml === undefined) continue
    worksheetXmls.set(state.sheetName, applyProtectedRanges(worksheetXml, state.ranges))
  }

  // Page Layout settings merge attribute-by-attribute; untouched print
  // settings in the file stay verbatim.
  for (const state of pageSetupStates) {
    const worksheetXml = worksheetXmls.get(state.sheetName)
    if (worksheetXml === undefined) continue
    worksheetXmls.set(state.sheetName, applyPageSetupState(worksheetXml, state))
  }

  // Filter snapshots run after structural replay and cell edits, so their
  // coordinates and row set match the sheet's final content.
  for (const state of filterStates) {
    const worksheetXml = worksheetXmls.get(state.sheetName)
    if (worksheetXml === undefined) continue
    worksheetXmls.set(state.sheetName, applyFilterState(worksheetXml, state))
  }

  for (const [sheetName, worksheetXml] of worksheetXmls) {
    const worksheetPath = worksheetPaths.get(sheetName)
    if (!worksheetPath) continue
    if (additionPaths.has(sheetName)) {
      pkg.add(worksheetPath, worksheetXml)
    } else {
      pkg.write(worksheetPath, worksheetXml)
    }
    touchedEntries.add(worksheetPath)
  }
  if (stylesheet?.changed) {
    pkg.write(stylesPath, stylesheet.serialize())
    touchedEntries.add(stylesPath)
  }

  // Chart edits run after structural shifts so they patch the already-shifted
  // chart XML.
  for (const chartEdit of chartEdits) {
    const chartXml = await pkg.readText(chartEdit.chartPath)
    pkg.write(chartEdit.chartPath, applyChartEdit(chartXml, chartEdit))
    touchedEntries.add(chartEdit.chartPath)
  }

  // Edits to file visuals run before any new anchors are appended, so the
  // sidecar's drawingIndex still matches the file's document order.
  if (visualEdits.length > 0) {
    await applyVisualEdits(pkg, visualEdits, touchedEntries)
  }

  // New visuals run after the worksheet XML flush above so the drawing
  // element lands on the final sheet content.
  if (visualAdditions.length > 0) {
    const resolved = []
    for (const addition of visualAdditions) {
      resolved.push({
        worksheetPath:
          additionPaths.get(addition.sheetName) ??
          (await resolveWorksheetPath(pkg, addition.sheetName)),
        anchor: addition.anchor,
        chart: addition.chart,
        shape: addition.shape,
        image: addition.image,
      })
    }
    await applyVisualAdditions(pkg, resolved, touchedEntries)
  }

  // Note snapshots replace each dirty sheet's whole comment set; they run
  // after the worksheet flush so the legacyDrawing element lands on the
  // final sheet XML.
  for (const state of noteStates) {
    const worksheetPath =
      additionPaths.get(state.sheetName) ?? (await resolveWorksheetPath(pkg, state.sheetName))
    await applySheetNotes(pkg, worksheetPath, state.notes, touchedEntries)
  }

  // Recomputed pivots: their output cells were saved as ordinary edits above;
  // flag the caches so Excel rebuilds them from the same source on open.
  for (const cachePath of pivotCacheRefreshPaths) {
    const cacheXml = await pkg.readText(cachePath)
    pkg.write(cachePath, setPivotRefreshOnLoad(cacheXml))
    touchedEntries.add(cachePath)
  }

  // Edits to the file's tables run on the flushed worksheet XML too, after the
  // structural pass reshaped them and before new tables check names and overlaps.
  if (tableEdits.length > 0) {
    const resolvedEdits = []
    for (const { sheetName, ...edit } of tableEdits) {
      resolvedEdits.push({
        ...edit,
        worksheetPath: additionPaths.get(sheetName) ?? (await resolveWorksheetPath(pkg, sheetName)),
      })
    }
    await applyTableEdits(pkg, resolvedEdits, touchedEntries)
  }

  // New tables also run on the flushed worksheet XML: the <tableParts>
  // element and overlap checks see the final sheet content.
  if (tableAdditions.length > 0) {
    const resolvedTables = []
    for (const addition of tableAdditions) {
      resolvedTables.push({
        worksheetPath:
          additionPaths.get(addition.sheetName) ??
          (await resolveWorksheetPath(pkg, addition.sheetName)),
        area: addition.area,
        name: addition.name,
        columnNames: addition.columnNames,
        style: addition.style,
        bandedRows: addition.bandedRows,
      })
    }
    await applyTableAdditions(pkg, resolvedTables, touchedEntries)
  }

  const columnRenames = new Map<string, Map<string, string>>()
  for (const sheetName of cellMutationSheets) {
    const written = [fillsBySheet.get(sheetName) ?? [], editsBySheet.get(sheetName) ?? []] as const
    const path = worksheetPaths.get(sheetName)
    if (path) await syncTableHeaders(pkg, path, ...written, columnRenames, touchedEntries)
  }
  if (columnRenames.size > 0) {
    for (const path of [...sheetParts, ...addedSheetPaths, ...(await partsNamedBy(pkg, 'table'))]) {
      // a part too large to load stops the save only when it may name a column
      if (!(await pkg.canPatch(path)) && !(await pkg.containsText(path, '['))) continue
      const xml = await pkg.readText(path)
      const renamed = editFormulaLocations(xml, (text, kind) =>
        kind === 'location' ? text : renameColumnsInFormula(text, columnRenames),
      )
      if (renamed === xml) continue
      pkg.write(path, renamed)
      touchedEntries.add(path)
    }
  }

  // New sparklines also run on the flushed worksheet XML (extLst is the
  // worksheet's last element, after tableParts).
  if (sparklineAdditions.length > 0) {
    const groupsBySheet = new Map<string, SparklineGroupAdd[]>()
    for (const { sheetName, ...group } of sparklineAdditions) {
      const groups = groupsBySheet.get(sheetName) ?? []
      groups.push(group)
      groupsBySheet.set(sheetName, groups)
    }
    for (const [sheetName, groups] of groupsBySheet) {
      const worksheetPath =
        additionPaths.get(sheetName) ?? (await resolveWorksheetPath(pkg, sheetName))
      pkg.write(worksheetPath, applySparklineAdditions(await pkg.readText(worksheetPath), groups))
      touchedEntries.add(worksheetPath)
    }
  }

  // Any worksheet edit can invalidate the calculation chain — not just
  // structural shifts: overwriting a formula cell with a literal leaves a
  // calcChain entry pointing at a cell with no <f>, which Excel repairs with
  // a scary prompt. calcChain is a pure recalculation-order cache, so
  // drop it (with its content-type and relationship) whenever this save wrote
  // any worksheet part and let Excel rebuild it on open. Sheet set changes
  // are kept as an extra trigger (a removal-only save may touch no part).
  const sheetSetChanged =
    sheetPlan !== undefined &&
    (sheetPlan.additions.length > 0 ||
      sheetPlan.removals.length > 0 ||
      sheetPlan.orderChanged === true)
  const worksheetTouched = [...touchedEntries].some((path) => isWorksheetPart(path))
  if (worksheetTouched || sheetSetChanged) {
    await dropCalcChain(pkg, touchedEntries)
  }

  // Sheet additions, removals and the tab order run last: every worksheet and chart part
  // is already in its final content, so removal guards see the saved state. (Renames
  // ran first, in phase 1.)
  if (sheetPlan !== undefined) {
    workbookXml = await applySheetPlanToPackage(
      pkg,
      sheetPlan,
      additions,
      workbookXml,
      touchedEntries,
    )
  }

  if (definedNamesState !== null) {
    workbookXml = applyDefinedNamesState(workbookXml, definedNamesState)
  }
  if (columnRenames.size > 0) {
    workbookXml = editDefinedNameBodies(workbookXml, (formula) =>
      renameColumnsInFormula(formula, columnRenames),
    )
  }

  if (workbookProtectionState !== null) {
    workbookXml = applyWorkbookProtection(workbookXml, workbookProtectionState.lockStructure)
  }

  if (themeState !== null) {
    const themePath = 'xl/theme/theme1.xml'
    if (!(await pkg.has(themePath))) {
      throw new Error('The workbook has no theme part — theme changes cannot be saved.')
    }
    pkg.write(themePath, applyThemeState(await pkg.readText(themePath), themeState))
    touchedEntries.add(themePath)
  }

  // Print areas / title rows are sheet-scoped _xlnm names; they apply to the
  // final workbook.xml (post sheet-plan, post defined-names rewrite — which
  // keeps _xlnm entries verbatim).
  const printAreas = pageSetupStates
    .filter((state) => state.printArea !== undefined || state.printTitles !== undefined)
    .map((state) => ({
      sheetName: state.sheetName,
      printArea: state.printArea,
      printTitles: state.printTitles,
    }))
  if (printAreas.length > 0) {
    workbookXml = applyPrintAreas(workbookXml, printAreas)
  }

  // New pivots run last: their worksheet rels ride the package overlay, and
  // the <pivotCaches> entry lands on the final workbook XML string.
  if (pivotAdditions.length > 0) {
    const resolvedPivots = []
    for (const addition of pivotAdditions) {
      resolvedPivots.push({
        worksheetPath:
          additionPaths.get(addition.sheetName) ??
          (await resolveWorksheetPath(pkg, addition.sheetName)),
        sourceSheetName: addition.sourceSheetName,
        sourceArea: addition.sourceArea,
        location: addition.location,
        name: addition.name,
        fieldNames: addition.fieldNames,
        rowFieldIndices: addition.rowFieldIndices,
        columnFieldIndex: addition.columnFieldIndex,
        pageFieldIndices: addition.pageFieldIndices,
        rowItems: addition.rowItems,
        rowLevelItems: addition.rowLevelItems,
        rowLines: addition.rowLines,
        columnItems: addition.columnItems,
        columnFieldIndices: addition.columnFieldIndices,
        colLevelItems: addition.colLevelItems,
        colLines: addition.colLines,
        groupings: addition.groupings,
        filters: addition.filters,
        rowHiddenItems: addition.rowHiddenItems,
        colHiddenItems: addition.colHiddenItems,
        values: addition.values,
      })
    }
    workbookXml = await applyPivotAdditions(pkg, resolvedPivots, workbookXml, touchedEntries)
  }

  // Excel trusts cached formula values on open, so formulas that depend on an
  // edited cell would show stale results without a forced recalculation.
  if (touchedEntries.size > 0 || workbookXml !== originalWorkbookXml) {
    workbookXml = ensureFullCalcOnLoad(workbookXml)
  }
  if (workbookXml !== originalWorkbookXml) {
    pkg.write(workbookPath, workbookXml)
    touchedEntries.add(workbookPath)
  }
  if (touchedEntries.size > 0) {
    const parts = {
      read: async (path: string) => ((await pkg.has(path)) ? pkg.readText(path) : undefined),
      write: (path: string, xml: string) => {
        pkg.write(path, xml)
        touchedEntries.add(path)
      },
      remove: async (path: string) => {
        if (await pkg.has(path)) pkg.remove(path)
      },
    }
    await dropOldContent(parts, 'xlsx')
  }

  await pkg.assertNoCaseCollisions()
  return pkg.toPlan(touchedEntries)
}

/// Assigns non-colliding part paths, sheetId attributes, and relationship
/// ids to the sheets being added.
async function allocateAddedSheets(
  pkg: PackageEditor,
  names: readonly string[],
): Promise<SheetAllocation[]> {
  if (names.length === 0) return []
  const workbookXml = await pkg.readText('xl/workbook.xml')
  // GladOffice: each new part is sheet{k}.xml with the smallest k whose name, letter case
  // ignored, no entry of the package has, neither the part nor its relationships part (the
  // parts this save removes are still there); no number in another part's name is read
  // (Codex reviews 14 to 16)
  const taken = new Set((await pkg.paths()).map((path) => path.replace(/^\//, '').toLowerCase()))
  const partPaths: string[] = []
  for (let k = 1; partPaths.length < names.length; k++) {
    const path = `xl/worksheets/sheet${k}.xml`
    if (!taken.has(path) && !taken.has(`xl/worksheets/_rels/sheet${k}.xml.rels`))
      partPaths.push(path)
  }
  const nextSheetId = maxSheetIdInWorkbook(workbookXml) + 1
  // reserved now, written at the end of the save: later relationships never take them
  const relationshipIds = await pkg.reserveRelationshipIds(
    'xl/_rels/workbook.xml.rels',
    names.length,
  )
  return names.map((name, index) => ({
    name,
    path: partPaths[index]!,
    sheetId: nextSheetId + index,
    relationshipId: relationshipIds[index]!,
  }))
}

/// Never a legal sheet name ('?'): a temporary name cannot meet a real one.
const RENAME_TEMPORARY = 'GladOffice?rename?'

/// Excel resolves sheet names without regard to letter case: two tabs may not share one.
function assertDistinctSheetNames(names: readonly string[]): void {
  if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) {
    throw new SheetEditError('Two sheets would end up with the same name — aborted.')
  }
}

/// A part too large to read whole is scanned for the name in any letter case, in text
/// and attributes; a quoted name doubles its apostrophes, so the longest piece without
/// one is what the scan looks for. A hit means the part cannot be rewritten safely.
async function mayReferenceSheet(
  pkg: PackageEditor,
  path: string,
  sheetName: string,
): Promise<boolean> {
  const needle = sheetName
    .split("'")
    .reduce((longest, piece) => (piece.length > longest.length ? piece : longest), '')
  return needle === '' || (await pkg.containsText(path, needle))
}

/// Phase 1 of a save that renames sheets: the renames alone, on the file as it was opened.
/// Every old name goes to a temporary name of its own and then every temporary name to its
/// final name, so a chain (Data → Other, Other → Archive) or a swap rewrites each reference
/// once and to its own sheet. Every formula location of worksheets, tables and charts,
/// defined names (print areas included), pivot sources and the sheet list are rewritten
/// here; the rest of the save sees final names only.
async function applySheetRenames(
  pkg: PackageEditor,
  plan: SheetEditPlan,
  touchedEntries: Set<string>,
): Promise<void> {
  const workbookPath = 'xl/workbook.xml'
  const workbookXml = await pkg.readText(workbookPath)
  const fileNames = parseSheetElements(workbookXml).map((element) => element.name)
  const renameByOriginal = new Map(plan.renames.map((rename) => [rename.sheetName, rename.newName]))
  for (const rename of plan.renames) {
    validateSheetName(rename.newName)
    if (!fileNames.includes(rename.sheetName)) {
      throw new SheetEditError(`Sheet "${rename.sheetName}" was not found in the workbook.`)
    }
    if (plan.removals.includes(rename.sheetName)) {
      throw new SheetEditError(
        `Sheet "${rename.sheetName}" cannot be renamed and removed in one save.`,
      )
    }
  }
  assertDistinctSheetNames(fileNames.map((name) => renameByOriginal.get(name) ?? name))
  const steps: [from: string, to: string][] = []
  const back: [from: string, to: string][] = []
  for (const [index, rename] of plan.renames.entries()) {
    const temporary = `${RENAME_TEMPORARY}${index}`
    steps.push([rename.sheetName, temporary])
    back.push([temporary, rename.newName])
  }
  steps.push(...back)
  const rewrite = (xml: string, edit: (text: string, from: string, to: string) => string) => {
    const renamed = steps.reduce((text, [from, to]) => edit(text, from, to), xml)
    if (renamed.includes(RENAME_TEMPORARY) && !xml.includes(RENAME_TEMPORARY)) {
      throw new SheetEditError('A sheet rename could not be applied to every reference — aborted.')
    }
    return renamed
  }
  const update = async (
    path: string,
    edit: (text: string, from: string, to: string) => string,
  ): Promise<void> => {
    const xml = await pkg.readText(path)
    const renamed = rewrite(xml, edit)
    if (renamed === xml) return
    pkg.write(path, renamed)
    touchedEntries.add(path)
  }

  const sheetParts = await worksheetPartPaths(pkg)
  for (const path of sheetParts) {
    if (!(await pkg.canPatch(path))) {
      for (const rename of plan.renames) {
        if (await mayReferenceSheet(pkg, path, rename.sheetName)) {
          throw new SheetEditError(
            `${path} references "${rename.sheetName}" but is too large to rewrite — ` +
              'renaming this sheet cannot be saved.',
          )
        }
      }
      continue
    }
    await update(path, renameSheetReferencesInWorksheet)
  }
  for (const path of await partsNamedBy(pkg, 'chart')) {
    if (!sheetParts.has(path)) await update(path, renameSheetReferencesInChart)
  }
  // a table's calculated column and totals formulas
  for (const path of await partsNamedBy(pkg, 'table')) {
    if (!sheetParts.has(path)) await update(path, renameSheetReferencesInWorksheet)
  }
  for (const path of await partsNamedBy(pkg, 'pivotCacheDefinition')) {
    await update(path, renameSheetInPivotCacheSource)
  }

  // the sheet list's names by attribute, then every defined name's body
  let result = spliceSpans(
    workbookXml,
    workbookElements(workbookXml, ['sheets', 'sheet']).flatMap((sheet) => {
      const newName = renameByOriginal.get(sheet.attributes.get('name') ?? '')
      if (newName === undefined) return []
      return [
        {
          start: sheet.start,
          end: sheet.contentStart,
          text: setAttribute(workbookXml.slice(sheet.start, sheet.contentStart), 'name', newName),
        },
      ]
    }),
  )
  result = rewrite(result, renameSheetReferencesInDefinedNames)
  if (result !== workbookXml) {
    pkg.write(workbookPath, result)
    touchedEntries.add(workbookPath)
  }
}

async function applySheetPlanToPackage(
  pkg: PackageEditor,
  plan: SheetEditPlan,
  additions: readonly SheetAllocation[],
  workbookXml: string,
  touchedEntries: Set<string>,
): Promise<string> {
  if (plan.renames.length > 0) throw new Error('Renames run in phase 1 (applySheetRenames).')
  const elements = parseSheetElements(workbookXml)
  const originalNames = elements.map((element) => element.name)
  const originalSet = new Set(originalNames)
  for (const addition of additions) validateSheetName(addition.name)
  for (const removal of plan.removals) {
    if (!originalSet.has(removal)) {
      throw new SheetEditError(`Sheet "${removal}" was not found in the workbook.`)
    }
  }
  assertDistinctSheetNames([
    ...originalNames.filter((name) => !plan.removals.includes(name)),
    ...additions.map((addition) => addition.name),
  ])

  const removalPaths = new Map<string, string>()
  for (const removal of plan.removals) {
    removalPaths.set(removal, await resolveWorksheetPath(pkg, removal, 'any'))
  }
  const removedPathSet = new Set(removalPaths.values())
  const packagePaths = await pkg.paths()
  // one lookup for every part a relationship names (stored spelling, exact first)
  const names = new PartNames(packagePaths)
  // worksheets and charts are the parts relationships of those types name, under any
  // name and letter case; a file name names nothing. The sheets this save adds (their
  // parts are already in place) are worksheets too, so renames and removal guards cover
  // the duplicates.
  const sheetParts = await worksheetPartPaths(pkg)
  const survivingWorksheetPaths = [
    ...[...sheetParts].filter((path) => !removedPathSet.has(path)),
    ...additions.map((addition) => addition.path).filter((path) => !sheetParts.has(path)),
  ]
  const chartPaths = [...(await partsNamedBy(pkg, 'chart'))].filter((path) => !sheetParts.has(path))
  // pivot caches too are the parts their Office relationship names, under any name
  const pivotCacheDefinitionPaths = [...(await partsNamedBy(pkg, 'pivotCacheDefinition'))]

  // Satellite parts owned by the removed sheets — drawings with their images
  // and charts, legacy VML, comments, tables — die with the sheet. The
  // closure walks each owned part's own relationships; unsupported sheet
  // relationships (pivot tables, slicers) fail closed inside
  // classifyRemovedSheetRels.
  const removalRelsPaths = new Map<string, string>()
  const ownedPartsByRemoval = new Map<string, ReadonlySet<string>>()
  const removedOwnedParts = new Set<string>()
  for (const removal of plan.removals) {
    const removalPath = removalPaths.get(removal) ?? ''
    // its relationships part in whatever letter case the package spells it (Codex review 16)
    const relsFolded = relsPathFor(removalPath).toLowerCase()
    const relsPath =
      packagePaths.find((path) => path.toLowerCase() === relsFolded) ?? relsPathFor(removalPath)
    removalRelsPaths.set(removal, relsPath)
    const owned = new Set<string>()
    if (await pkg.has(relsPath)) {
      const targets = classifyRemovedSheetRels(await pkg.readText(relsPath), removal)
      const queue = targets.flatMap((target) => names.target(removalPath, target) ?? [])
      while (queue.length > 0) {
        const part = queue.pop() as string
        if (owned.has(part)) continue
        owned.add(part)
        const childRelsPath = names.find(relsPathFor(part))
        if (childRelsPath === undefined) continue
        owned.add(childRelsPath)
        for (const entry of await relationshipsOf(pkg, childRelsPath)) {
          const target = entry.external ? undefined : names.target(part, entry.target)
          if (target !== undefined) queue.push(target)
        }
      }
    }
    ownedPartsByRemoval.set(removal, owned)
    for (const part of owned) removedOwnedParts.add(part)
  }

  // A part in the closure may also be referenced from a part that survives —
  // an image placed on two sheets shares one xl/media entry. Walk every
  // surviving rels part and pull such targets (with their own subtrees) back
  // out of the removal set.
  const dyingRelsParts = new Set([
    ...removalRelsPaths.values(),
    ...[...removedOwnedParts].filter((part) => part.endsWith('.rels')),
  ])
  // Both sides are stored names from one lookup, so `../media/Image1.png` keeps the entry
  // stored as `xl/media/image1.png`.
  const keepQueue: string[] = []
  for (const relsPath of removedOwnedParts.size > 0 ? packagePaths : []) {
    if (!/\.rels$/i.test(relsPath) || dyingRelsParts.has(relsPath)) continue
    const owner = names.find(partPathForRels(relsPath)) ?? partPathForRels(relsPath)
    if (removedPathSet.has(owner)) continue
    for (const entry of await relationshipsOf(pkg, relsPath)) {
      if (entry.external) continue
      const target = names.target(owner, entry.target)
      if (target !== undefined && removedOwnedParts.has(target)) keepQueue.push(target)
    }
  }
  while (keepQueue.length > 0) {
    const part = keepQueue.pop() as string
    if (!removedOwnedParts.delete(part)) continue
    const childRelsPath = names.find(relsPathFor(part))
    if (childRelsPath !== undefined && removedOwnedParts.delete(childRelsPath)) {
      for (const entry of await relationshipsOf(pkg, childRelsPath)) {
        const target = entry.external ? undefined : names.target(part, entry.target)
        if (target !== undefined) keepQueue.push(target)
      }
    }
  }

  // Removals fail closed while every reference to the sheet is still intact.
  const removedLocalIds = new Set(
    originalNames.flatMap((name, index) => (plan.removals.includes(name) ? [index] : [])),
  )
  for (const removal of plan.removals) {
    for (const path of survivingWorksheetPaths) {
      if (!(await pkg.canPatch(path))) {
        if (await mayReferenceSheet(pkg, path, removal)) {
          throw new SheetEditError(
            `Another sheet's formulas reference "${removal}" — deleting it is not allowed.`,
          )
        }
        continue
      }
      if (worksheetReferencesSheet(await pkg.readText(path), removal)) {
        throw new SheetEditError(
          `Another sheet's formulas reference "${removal}" — deleting it is not allowed.`,
        )
      }
    }
    for (const chartPath of chartPaths) {
      // Charts dying with a removed sheet chart that sheet's own data; only
      // surviving charts can hold a genuinely dangling reference.
      if (removedOwnedParts.has(chartPath)) continue
      if (chartReferencesSheet(await pkg.readText(chartPath), removal)) {
        throw new SheetEditError(
          `A chart reads its data from "${removal}" — deleting it is not allowed.`,
        )
      }
    }
    if (definedNamesReferenceSheet(workbookXml, removal, removedLocalIds)) {
      throw new SheetEditError(
        `A workbook defined name references "${removal}" — deleting it is not allowed.`,
      )
    }
    // A pivot hosted on a surviving sheet may read its source rows from the
    // removed sheet; only the pivotCacheDefinition records that link
    // (cacheSource/worksheetSource@sheet), so the hosting-sheet pivotTable
    // fail-close in classifyRemovedSheetRels cannot catch it.
    for (const cachePath of pivotCacheDefinitionPaths) {
      if (pivotCacheReadsFromSheet(await pkg.readText(cachePath), removal)) {
        throw new SheetEditError(
          `A pivot table reads its source data from "${removal}" — deleting it is not allowed.`,
        )
      }
    }
    // Structured references (DecoTable[Amount]) into a removed table are not
    // sheet-qualified, so the sheet-name checks above cannot catch them.
    // Excel treats table names as case-insensitive, so the scan must too;
    // entries too large to patch fall back to the sidecar's exact-case scan.
    // the sheet's tables by relationship, stored in any capitals
    for (const [part, name] of await tablesOnSheet(pkg, removalPaths.get(removal))) {
      if (!removedOwnedParts.has(part)) continue
      // a pivot whose cache reads the table by name (worksheetSource@name)
      for (const cachePath of pivotCacheDefinitionPaths) {
        if (
          pivotCacheReadsFromTable(await pkg.readText(cachePath), new Set([name.toLowerCase()]))
        ) {
          throw new SheetEditError(
            `A pivot table reads its source data from table "${name}" on "${removal}" — deleting it is not allowed.`,
          )
        }
      }
      const needle = `${name}[`
      const needleLower = needle.toLowerCase()
      for (const path of survivingWorksheetPaths) {
        const referenced = (await pkg.canPatch(path))
          ? (await pkg.readText(path)).toLowerCase().includes(needleLower)
          : await pkg.containsText(path, needle)
        if (referenced) {
          throw new SheetEditError(
            `Another sheet's formulas use table "${name}" on "${removal}" — deleting it is not allowed.`,
          )
        }
      }
      // Defined names scoped to a removed sheet die with it (matching the
      // sheet-name check above), so only surviving names can block.
      if (definedNamesUseToken(workbookXml, needle, removedLocalIds)) {
        throw new SheetEditError(
          `A workbook defined name uses table "${name}" on "${removal}" — deleting it is not allowed.`,
        )
      }
    }
  }

  for (const removal of plan.removals) {
    const relsPath = removalRelsPaths.get(removal) ?? ''
    if (await pkg.has(relsPath)) pkg.remove(relsPath)
    pkg.remove(removalPaths.get(removal) ?? '')
  }
  for (const part of removedOwnedParts) pkg.remove(part)

  const relationshipsPath = 'xl/_rels/workbook.xml.rels'
  const originalRelationships = await pkg.readText(relationshipsPath)
  let relationshipsXml = originalRelationships
  for (const removal of plan.removals) {
    const relationshipId = elements.find((element) => element.name === removal)?.relationshipId
    if (relationshipId) relationshipsXml = removeRelationshipById(relationshipsXml, relationshipId)
  }
  for (const addition of additions) {
    relationshipsXml = addWorksheetRelationship(
      relationshipsXml,
      addition.relationshipId,
      addition.path.replace(/^xl\//, ''),
    )
  }
  if (relationshipsXml !== originalRelationships) {
    pkg.write(relationshipsPath, relationshipsXml)
    touchedEntries.add(relationshipsPath)
  }

  // only parts added or removed change the content types (that part may be too large to
  // materialise, and a rename never needs it)
  if (plan.removals.length > 0 || additions.length > 0) {
    const contentTypesPath = '[Content_Types].xml'
    const originalContentTypes = await pkg.readText(contentTypesPath)
    // every removed part's override in one pass
    let contentTypesXml = removePartOverrides(
      originalContentTypes,
      [...removalPaths.values(), ...removedOwnedParts],
      packagePaths,
    )
    for (const addition of additions) {
      contentTypesXml = addWorksheetOverride(contentTypesXml, addition.path)
    }
    if (contentTypesXml !== originalContentTypes) {
      pkg.write(contentTypesPath, contentTypesXml)
      touchedEntries.add(contentTypesPath)
    }
  }

  return applySheetPlanToWorkbookXml(workbookXml, plan, additions)
}

/// Fails closed when a mutation altered any package entry it did not intend
/// to touch, or dropped/created entries beyond the declared removals and
/// additions.
export function assertOnlyTouchedEntriesChanged(mutation: XlsxMutation): void {
  const touched = new Set(mutation.touchedEntries)
  const removed = new Set(mutation.removedEntries)
  const added = new Set(mutation.addedEntries)
  const before = new Set(mutation.beforeEntries.map((entry) => entry.path))
  const after = new Map(mutation.afterEntries.map((entry) => [entry.path, entry.sha256]))
  if (mutation.beforeEntries.length !== mutation.afterEntries.length + removed.size - added.size) {
    throw new Error('Saving would change the workbook package structure — aborted.')
  }
  for (const entry of mutation.beforeEntries) {
    const afterHash = after.get(entry.path)
    if (afterHash === undefined) {
      if (removed.has(entry.path)) continue
      throw new Error(`Saving would drop ${entry.path} — aborted.`)
    }
    if (removed.has(entry.path)) {
      throw new Error(`Saving should have removed ${entry.path} but did not — aborted.`)
    }
    if (!touched.has(entry.path) && afterHash !== entry.sha256) {
      throw new Error(`Saving would unexpectedly modify ${entry.path} — aborted.`)
    }
  }
  for (const path of added) {
    if (before.has(path)) {
      throw new Error(`Saving should have created ${path} but it already existed — aborted.`)
    }
    if (!after.has(path)) {
      throw new Error(`Saving should have created ${path} but did not — aborted.`)
    }
  }
  for (const entry of mutation.afterEntries) {
    if (!before.has(entry.path) && !added.has(entry.path)) {
      throw new Error(`Saving would unexpectedly create ${entry.path} — aborted.`)
    }
  }
}

export function toA1Address(row: number, column: number): string {
  if (!Number.isInteger(row) || row < 0 || !Number.isInteger(column) || column < 0) {
    throw new Error(`Invalid cell coordinates: ${row},${column}`)
  }
  let letters = ''
  let remaining = column + 1
  while (remaining > 0) {
    remaining -= 1
    letters = String.fromCharCode(65 + (remaining % 26)) + letters
    remaining = Math.floor(remaining / 26)
  }
  return `${letters}${row + 1}`
}

/**
 * Flush a freshly written file before it is renamed into place. The handle
 * must be writable — Windows' FlushFileBuffers rejects read-only handles
 * with EPERM (#356) — and the flush is best-effort on top of that: inside
 * cloud-sync folders (OneDrive/Dropbox) or under AV locks, reopening or
 * syncing can still be refused with EPERM/EACCES/EBUSY. The bytes are
 * already written at this point, so a refused flush only weakens crash
 * durability and must not fail the save itself.
 */
export function sha256(input: Buffer | string): string {
  return bytesToHex(digest(typeof input === 'string' ? new TextEncoder().encode(input) : input))
}

/// Package-relative form of a ZIP entry name, null when it escapes the root.
/// '\' separators, a leading '/' and empty segments are producer quirks Excel
/// tolerates (gladoffice#196 shipped `/xl/workbook.xml`); folding them keeps
/// lookups and the saved package on conformant names.
function canonicalEntryName(raw: string): string | null {
  if (raw.includes('\0')) return null
  const segments: string[] = []
  for (const segment of raw.split(/[/\\]/)) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (segments.pop() === undefined) return null
      continue
    }
    segments.push(segment)
  }
  const name = segments.join('/')
  return name && /[/\\]$/.test(raw) ? `${name}/` : name
}

async function loadSafeZip(buffer: Buffer, checkCRC32 = true): Promise<JSZip> {
  const zip = await JSZip.loadAsync(buffer, { checkCRC32 })
  const paths = Object.keys(zip.files)
  if (paths.length > MAX_ENTRY_COUNT) throw new Error('Workbook contains too many ZIP entries.')
  // Snapshot first: removing a folder entry such as "/" drops its children too.
  const files = paths.map((path) => [path, zip.files[path]] as const)
  for (const [path, file] of files) {
    const canonical = canonicalEntryName(path)
    if (canonical === null) throw new Error('Workbook contains an unsafe ZIP path.')
    if (canonical === path) continue
    zip.remove(path)
    if (file && !file.dir && canonical && !zip.files[canonical]) {
      // GladOffice: checked here, as the lazy reader cannot check it once renamed
      const bytes = checkCRC32
        ? await file.async('uint8array')
        : await checkedEntryBytes(file, path)
      zip.file(canonical, bytes, { createFolders: false, date: file.date })
    }
  }
  return zip
}

async function readTextEntry(zip: JSZip, path: string): Promise<string> {
  const entry = zip.file(path)
  if (!entry) throw new Error(`Workbook is missing ${path}.`)
  return entry.async('text')
}

/// Drawing anchors, table ranges and OLE objects' legacy VML anchors live in
/// sibling parts wired through the worksheet rels; they must shift with the
/// same structural op batch or the sheet's visuals and tables would drift.
async function shiftAnchoredSheetParts(
  pkg: PackageEditor,
  worksheetPath: string,
  worksheetXml: string,
  ops: readonly StructuralOp[],
  touchedEntries: Set<string>,
  tableInsertions?: Array<{ partPath: string; insertions: TableColumnInsertion[] }>,
): Promise<void> {
  if (!ops.some(isShiftingOp)) return
  const parts: Array<{ relId: string; kind: 'drawing' | 'table' | 'vml' }> = []
  const drawingRelId = /<drawing\b[^>]*\br:id="([^"]+)"/.exec(worksheetXml)?.[1]
  if (drawingRelId !== undefined) parts.push({ relId: drawingRelId, kind: 'drawing' })
  for (const match of worksheetXml.matchAll(/<tablePart\b[^>]*\br:id="([^"]+)"/g)) {
    if (match[1] !== undefined) parts.push({ relId: match[1], kind: 'table' })
  }
  // The legacy VML part holds the OLE objects' fallback anchors; only needed
  // when the sheet actually has <oleObjects> (notes-only VML stays untouched).
  const legacyRelId = /<legacyDrawing\b[^>]*\br:id="([^"]+)"/.exec(worksheetXml)?.[1]
  if (legacyRelId !== undefined && worksheetXml.includes('<oleObjects')) {
    parts.push({ relId: legacyRelId, kind: 'vml' })
  }
  if (parts.length === 0) return
  const relsPath = relsPathFor(worksheetPath)
  if (!(await pkg.has(relsPath))) {
    throw new StructuralShiftError(
      `${worksheetPath} has anchored parts but ${relsPath} is missing — ` +
        'rows/columns cannot shift here.',
    )
  }
  const relationships = await relationshipsOf(pkg, relsPath)
  for (const { relId, kind } of parts) {
    // read as XML: attributes in any order (openpyxl puts Target before Id), either quote
    const target = relationships.find((rel) => rel.id === relId)?.target
    if (target === undefined) {
      throw new StructuralShiftError(
        `${worksheetPath} references ${kind} ${relId} but its relationship is missing — ` +
          'rows/columns cannot shift here.',
      )
    }
    const partPath = resolveRelTarget(worksheetPath, target)
    if (!(await pkg.canPatch(partPath))) {
      throw new StructuralShiftError(
        `${partPath} is too large to rewrite — rows/columns cannot shift here.`,
      )
    }
    const xml = await pkg.readText(partPath)
    const insertions: TableColumnInsertion[] = []
    const shifted =
      kind === 'drawing'
        ? shiftDrawingAnchors(xml, ops)
        : kind === 'vml'
          ? shiftVmlObjectAnchors(xml, ops)
          : shiftTablePart(xml, ops, insertions)
    if (insertions.length > 0) tableInsertions?.push({ partPath, insertions })
    if (shifted === xml) continue
    pkg.write(partPath, shifted)
    touchedEntries.add(partPath)
  }
}

/// Attribute order and entity encoding in <sheet> elements vary by producer,
/// so never pattern-match the serialized XML for a name — parse each element
/// and compare decoded names instead (issue #10: valid workbooks failed to
/// save because r:id preceded name, or the name used numeric char refs).
function findSheetElement(workbookXml: string, sheetName: string): SheetElement | undefined {
  return parseSheetElements(workbookXml).find((element) => element.name === sheetName)
}

type WorkbookReader = Pick<EntrySource, 'readText' | 'paths'>
interface WorkbookTarget {
  readonly id: string | undefined
  readonly type: string
  /// the part as the package stores it (part names ignore letter case)
  readonly path: string
  /// the relationship's span in the workbook relationships part
  readonly start: number
  readonly end: number
}
interface WorkbookIndex {
  readonly workbookXml: string
  readonly relsXml: string
  readonly sheets: ReadonlyMap<string, SheetElement>
  readonly targets: readonly WorkbookTarget[]
  readonly byId: ReadonlyMap<string, ParsedRelationship>
  readonly names: PartNames
}
const workbookIndexes = new WeakMap<WorkbookReader, WorkbookIndex>()
const parsedRelationships = new WeakMap<
  WorkbookReader,
  Map<string, { readonly text: string; readonly rels: ParsedRelationship[] }>
>()

/// A relationships part's relationships, parsed once per reader while its text is unchanged
/// (a save reads the workbook's for every lookup, chart discovery and the removal scans).
/// The tables a worksheet's relationships name (stored part → table name), wherever and in
/// whatever capitals the table parts are stored.
async function tablesOnSheet(
  pkg: PackageEditor,
  worksheetPath: string | undefined,
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (worksheetPath === undefined) return out
  const names = new PartNames(await pkg.paths())
  const relsPath = names.find(relsPathFor(worksheetPath))
  if (relsPath === undefined) return out
  for (const rel of await relationshipsOf(pkg, relsPath)) {
    if (rel.external || officeRelationshipKind(rel.type) !== 'table') continue
    const part = names.target(worksheetPath, rel.target)
    const name = part === undefined ? undefined : tableDisplayName(await pkg.readText(part))
    if (part !== undefined && name !== undefined) out.set(part, name)
  }
  return out
}

async function relationshipsOf(
  reader: WorkbookReader,
  path: string,
): Promise<ParsedRelationship[]> {
  const text = await reader.readText(path)
  let byPath = parsedRelationships.get(reader)
  if (!byPath) parsedRelationships.set(reader, (byPath = new Map()))
  const cached = byPath.get(path)
  if (cached?.text === text) return cached.rels
  const rels = parseRelationships(text)
  byPath.set(path, { text, rels })
  return rels
}

/// The workbook's sheets and relationships, parsed once per reader while neither part's
/// text changes (one save reads them for every sheet it touches).
async function workbookIndex(reader: WorkbookReader): Promise<WorkbookIndex> {
  const workbookXml = await reader.readText('xl/workbook.xml')
  const relsXml = await reader.readText('xl/_rels/workbook.xml.rels')
  const cached = workbookIndexes.get(reader)
  if (cached?.workbookXml === workbookXml && cached.relsXml === relsXml) return cached
  const names = new PartNames(await reader.paths())
  const rels = await relationshipsOf(reader, 'xl/_rels/workbook.xml.rels')
  const targets: WorkbookTarget[] = []
  for (const rel of rels) {
    if (rel.external) continue
    let path = names.target('xl/workbook.xml', rel.target)
    try {
      // a target no entry has keeps its decoded name (a dangling chain still goes)
      path ??= resolveRelTarget('xl/workbook.xml', rel.target)
    } catch {
      // an unusable target names no part
    }
    if (path !== undefined)
      targets.push({ id: rel.id, type: rel.type, path, start: rel.start, end: rel.end })
  }
  const index: WorkbookIndex = {
    workbookXml,
    relsXml,
    sheets: new Map(parseSheetElements(workbookXml).map((sheet) => [sheet.name, sheet])),
    targets,
    byId: new Map(rels.flatMap((rel) => (rel.id === undefined ? [] : [[rel.id, rel]]))),
    names,
  }
  workbookIndexes.set(reader, index)
  return index
}

/// Every worksheet part the workbook's worksheet relationships name, as stored.
async function worksheetPartPaths(reader: WorkbookReader): Promise<Set<string>> {
  const { targets } = await workbookIndex(reader)
  return new Set(
    targets
      .filter((rel) => officeRelationshipKind(rel.type) === 'worksheet')
      .map((rel) => rel.path),
  )
}

/// Every part a relationship of Office's `kind` names from any relationships part, as stored.
async function partsNamedBy(pkg: PackageEditor, kind: string): Promise<Set<string>> {
  const paths = await pkg.paths()
  const names = new PartNames(paths)
  const named = new Set<string>()
  for (const relsPath of paths) {
    if (!/(^|\/)_rels\/[^/]*\.rels$/i.test(relsPath)) continue
    const owner = names.find(partPathForRels(relsPath)) ?? partPathForRels(relsPath)
    for (const rel of await relationshipsOf(pkg, relsPath)) {
      if (rel.external || officeRelationshipKind(rel.type) !== kind) continue
      const path = names.target(owner, rel.target)
      if (path !== undefined) named.add(path)
    }
  }
  return named
}

/// The calculation chain's relationship type, transitional and strict.
const CALC_CHAIN_TYPES = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain',
  'http://purl.oclc.org/ooxml/officeDocument/relationships/calcChain',
])

/// Drops the calculation chain: the part the workbook's calcChain relationship names (any
/// path, any letter case), with its content-type override and relationship. Only that
/// relationship type names the chain, never a file name, and a part another workbook
/// relationship also names (a worksheet stored under that name) is never the chain.
async function dropCalcChain(pkg: PackageEditor, touched: Set<string>) {
  const { targets } = await workbookIndex(pkg)
  const isChain = (type: string) => CALC_CHAIN_TYPES.has(type)
  const otherTargets = new Set(targets.filter((rel) => !isChain(rel.type)).map((rel) => rel.path))
  const chains = targets.filter((rel) => isChain(rel.type) && !otherTargets.has(rel.path))
  // nothing to drop: no content-types read (that part may be too large to materialise)
  if (chains.length === 0) return
  // exactly the entries the relationships resolved to: a part stored under the same name in
  // other capitals is another part and stays
  const wanted = new Set(chains.map((rel) => rel.path))
  const contentTypesPath = '[Content_Types].xml'
  const contentTypes = await pkg.readText(contentTypesPath)
  const paths = await pkg.paths()
  for (const path of wanted) if (await pkg.has(path)) pkg.remove(path)
  const strippedTypes = removePartOverrides(contentTypes, wanted, paths)
  if (strippedTypes !== contentTypes) {
    pkg.write(contentTypesPath, strippedTypes)
    touched.add(contentTypesPath)
  }
  // removed by the spans the index read them at (the same text): no second parse
  const workbookRelsPath = 'xl/_rels/workbook.xml.rels'
  const workbookRels = await pkg.readText(workbookRelsPath)
  const strippedRels = withoutSpans(workbookRels, chains)
  if (strippedRels !== workbookRels) {
    pkg.write(workbookRelsPath, strippedRels)
    touched.add(workbookRelsPath)
  }
}

// GladOffice: the one lookup every save path uses (workbook-parts.ts): the <sheet>'s id in
// the Office relationships namespace, a relationship of exactly a sheet type, through the
// canonical reader (Codex reviews 11 and 12). Built once per state of the workbook and its
// relationships, not once per sheet (Codex review 13).
const resolvedParts = new WeakMap<
  object,
  { workbook: string; relationships: string; parts: Promise<WorkbookParts> }
>()
async function savedParts(reader: Pick<EntrySource, 'readText' | 'paths'>): Promise<WorkbookParts> {
  // the memo's key; workbookParts itself finds both by the package's relationships
  const workbook = await reader.readText('xl/workbook.xml').catch(() => '')
  const relationships = await reader.readText('xl/_rels/workbook.xml.rels').catch(() => '')
  const known = resolvedParts.get(reader)
  if (known && known.workbook === workbook && known.relationships === relationships)
    return known.parts
  const parts = plannedParts(reader)
  resolvedParts.set(reader, { workbook, relationships, parts })
  return parts
}

/**
 * The parts as the save resolves them; where the strict resolver refuses the package's
 * relationships, as a read resolves them (the workbook at xl/workbook.xml), so a save that
 * writes no values goes through as the writers always took it and the values pass refuses
 * the rest. A part stored twice in different letter case refuses every save.
 */
async function plannedParts(reader: Pick<EntrySource, 'readText' | 'paths'>) {
  try {
    return await workbookParts(reader)
  } catch (error) {
    if (!(reader instanceof PackageEditor) || reader.strict) throw error
    const ambiguous = error instanceof FormulaResultsError && error.why === STORED_TWICE
    if (ambiguous || !(error instanceof NonCanonicalPart || error instanceof FormulaResultsError))
      throw error
    return workbookParts(reader, { read: true })
  }
}

/**
 * A sheet's part for an edit: a worksheet, or a refusal naming the sheet; a chart, dialog
 * or macro sheet is edited by no write path (Codex review 14). `any` is for the removal of
 * a sheet, which takes every kind.
 */
async function resolveWorksheetPath(
  reader: Pick<EntrySource, 'readText' | 'paths'>,
  sheetName: string,
  kind: 'worksheet' | 'any' = 'worksheet',
): Promise<string> {
  const parts = await savedParts(reader)
  const part = parts.sheets.get(sheetName)
  if (part === undefined) throw new Error(`Sheet "${sheetName}" was not found in workbook.xml.`)
  const tab = parts.kinds.get(sheetName)
  if (kind === 'worksheet' && tab !== 'worksheet')
    throw new SheetEditError(
      tab === 'chartsheet'
        ? `"${sheetName}" is a chart sheet; its cells cannot be edited.`
        : `"${sheetName}" is a dialog or macro sheet; its cells cannot be edited or duplicated.`,
    )
  return part
}

function replaceSheetName(workbookXml: string, before: string, after: string): string {
  const element = findSheetElement(workbookXml, before)
  if (!element) throw new Error(`Sheet "${before}" was not found.`)
  // the name in either quote, the element replaced by its span
  const renamedXml = element.xml.replace(
    /(?:^|(?<=\s))name\s*=\s*(?:"[^"]*"|'[^']*')/,
    () => `name="${escapeXmlAttribute(after)}"`,
  )
  return spliceSpans(workbookXml, [{ start: element.start, end: element.end, text: renamedXml }])
}

function patchCell(worksheetXml: string, address: string, cell: CellState): string {
  // Lazy trailing attributes: greedy `[^>]*` swallows the "/" of a
  // self-closing <c/>, so `/>` never matches and the match runs on to the
  // next </c>, taking the sibling cell with it.
  const cellPattern = new RegExp(`<c\\b[^>]*?\\br="${address}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`)
  const replacement = serializeCell(address, cell)
  if (cellPattern.test(worksheetXml)) {
    return worksheetXml.replace(cellPattern, () => replacement)
  }
  if (replacement === '') return worksheetXml

  const rowNumber = address.match(/[1-9][0-9]*$/)?.[0]
  if (!rowNumber) throw new Error(`Invalid cell address: ${address}`)
  const rowPattern = new RegExp(
    `<row\\b([^>]*?\\br="${rowNumber}"[^>]*?)(?:/>|>([\\s\\S]*?)</row>)`,
  )
  const row = rowPattern.exec(worksheetXml)
  if (row) {
    return worksheetXml.replace(
      rowPattern,
      () => `<row${row[1] ?? ''}>${row[2] ?? ''}${replacement}</row>`,
    )
  }
  const newRow = `<row r="${rowNumber}">${replacement}</row>`
  if (worksheetXml.includes('</sheetData>')) {
    return worksheetXml.replace('</sheetData>', () => `${newRow}</sheetData>`)
  }
  const emptySheetData = /<sheetData\s*\/>/
  if (emptySheetData.test(worksheetXml)) {
    return worksheetXml.replace(emptySheetData, () => `<sheetData>${newRow}</sheetData>`)
  }
  throw new Error('Worksheet has no sheetData element.')
}

type HeaderCellText =
  | { kind: 'blank' }
  /// plain=true when the cell stores this exact string (rewritable); numbers
  /// and booleans surface their text but the stored value stays untouched.
  | { kind: 'text'; text: string; plain: boolean }
  | { kind: 'opaque' }

/// Display text of a table header cell. 'opaque' (formula or error cells)
/// means the text cannot be derived safely — leave both sides alone.
function readHeaderCellText(
  worksheetXml: string,
  address: string,
  sharedStrings: readonly string[],
): HeaderCellText {
  const match = new RegExp(`<c\\b([^>]*)\\br="${address}"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`).exec(
    worksheetXml,
  )
  if (!match) return { kind: 'blank' }
  const attributes = `${match[1] ?? ''} ${match[2] ?? ''}`
  const body = match[3] ?? ''
  if (/<f[\s/>]/.test(body)) return { kind: 'opaque' }
  const type = readXmlAttribute(attributes, 't')
  if (type === 'e') return { kind: 'opaque' }
  if (type === 'inlineStr') {
    const text = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
      .map((textMatch) => decodeCellText(textMatch[1] ?? ''))
      .join('')
    return text === '' ? { kind: 'blank' } : { kind: 'text', text, plain: true }
  }
  const rawValue = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1]
  if (rawValue === undefined) return { kind: 'blank' }
  if (type === 's') {
    const text = sharedStrings[Number(rawValue)] ?? ''
    return text === '' ? { kind: 'blank' } : { kind: 'text', text, plain: true }
  }
  if (type === 'b') return { kind: 'text', text: rawValue === '1' ? 'TRUE' : 'FALSE', plain: false }
  const text = type === 'str' ? decodeCellText(rawValue) : decodeXmlText(rawValue)
  if (text === '') return { kind: 'blank' }
  return { kind: 'text', text, plain: type === 'str' }
}

/// Rewrites a cell to hold plain text, keeping its style index (table header
/// formatting) intact.
function writeHeaderCellText(worksheetXml: string, address: string, text: string): string {
  const pattern = new RegExp(`<c\\b([^>]*)\\br="${address}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`)
  const match = pattern.exec(worksheetXml)
  const body = `<is><t xml:space="preserve">${escapeCellText(text)}</t></is>`
  if (match) {
    const style = readXmlAttribute(`${match[1] ?? ''} ${match[2] ?? ''}`, 's')
    const cell = `<c r="${address}"${style === undefined ? '' : ` s="${style}"`} t="inlineStr">${body}</c>`
    return (
      worksheetXml.slice(0, match.index) + cell + worksheetXml.slice(match.index + match[0].length)
    )
  }
  // Missing cell: splice into its row in column order (patchCell would append
  // it after the row's last cell).
  const rowNumber = address.match(/[1-9][0-9]*$/)?.[0]
  const rowMatch =
    rowNumber === undefined
      ? null
      : new RegExp(`<row\\b[^>]*\\br="${rowNumber}"[^>]*?(/>|>)`).exec(worksheetXml)
  if (!rowMatch) return patchCell(worksheetXml, address, { value: text })
  const cell = `<c r="${address}" t="inlineStr">${body}</c>`
  const rowStart = rowMatch.index + rowMatch[0].length
  if (rowMatch[1] === '/>') {
    const opened = rowMatch[0].slice(0, -2) + '>'
    return (
      worksheetXml.slice(0, rowMatch.index) +
      `${opened}${cell}</row>` +
      worksheetXml.slice(rowStart)
    )
  }
  const rowEnd = worksheetXml.indexOf('</row>', rowStart)
  if (rowEnd === -1) return patchCell(worksheetXml, address, { value: text })
  const column = parseA1Column(address)
  const siblings = worksheetXml.slice(rowStart, rowEnd)
  let insertAt = rowEnd
  for (const sibling of siblings.matchAll(/<c\b[^>]*?\br="([A-Z]{1,3})[0-9]+"/g)) {
    if (parseA1Column(`${sibling[1]}1`) > column) {
      insertAt = rowStart + sibling.index
      break
    }
  }
  return worksheetXml.slice(0, insertAt) + cell + worksheetXml.slice(insertAt)
}

/// Excel-style de-duplication: a clashing header gets a numeric suffix. The
/// column's own generated name never counts as a clash.
function uniqueTableColumnName(text: string, taken: Set<string>, ownName: string): string {
  const isFree = (candidate: string): boolean =>
    candidate.toLowerCase() === ownName.toLowerCase() || !taken.has(candidate.toLowerCase())
  if (isFree(text)) return text
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${text}${suffix}`
    if (isFree(candidate)) return candidate
  }
}

/// Excel keeps a table's header cell and its column's name one text, and repairs a file where
/// they differ: an edited header names its column, as text, unique, and never empty.
async function syncTableHeaders(
  pkg: PackageEditor,
  worksheetPath: string,
  fills: readonly BulkConstantFill[],
  edits: readonly CellEdit[],
  renames: Map<string, Map<string, string>>,
  touched: Set<string>,
): Promise<void> {
  for (const [partPath, tableName] of await tablesOnSheet(pkg, worksheetPath)) {
    let tableXml = await pkg.readText(partPath)
    const { headerRows, startRow: row, startColumn } = parseTablePart(tableXml)
    const cells = edits.filter((edit) => edit.writeValue && edit.row === row)
    const spans = fills.filter((fill) => fill.startRow <= row && row <= fill.endRow)
    if (headerRows === 0 || cells.length + spans.length === 0) continue
    const sharedStrings = await readSharedStrings(pkg)
    const columns = listTableColumns(tableXml).map(({ id, name }, index) => {
      const at = startColumn + index
      const edited =
        cells.some((edit) => edit.column === at) ||
        spans.some((fill) => fill.startColumn <= at && at <= fill.endColumn)
      return { id, at, edited, name: decodeXlsxEscapes(name) }
    })
    const taken = new Set(columns.filter((c) => !c.edited).map((c) => c.name.toLowerCase()))
    for (const { id, at, name } of columns.filter((column) => column.edited)) {
      const address = toA1Address(row, at)
      const worksheetXml = await pkg.readText(worksheetPath)
      const header = readHeaderCellText(worksheetXml, address, sharedStrings)
      // a formula's result is not known here: the cell and the name stay
      if (header.kind === 'opaque') {
        taken.add(name.toLowerCase())
        continue
      }
      const shown = header.kind === 'text' ? header : { text: '', plain: false }
      let { text } = shown
      const pattern = cells.find((edit) => edit.column === at)?.style?.numberFormat
      if (pattern && text !== '' && Number.isFinite(Number(text)) && !shown.plain) {
        text = numfmt.format(pattern, Number(text), { throws: false })
      }
      for (let n = 1; text === ''; n += 1) if (!taken.has(`column${n}`)) text = `Column${n}`
      const unique = uniqueTableColumnName(text, taken, '')
      taken.add(unique.toLowerCase())
      if (!shown.plain || unique !== shown.text) {
        pkg.write(worksheetPath, writeHeaderCellText(worksheetXml, address, unique))
        touched.add(worksheetPath)
      }
      if (unique === name) continue
      tableXml = renameTableColumn(tableXml, id, unique)
      const key = tableName.toLowerCase()
      renames.set(key, (renames.get(key) ?? new Map()).set(name.toLowerCase(), unique))
    }
    pkg.write(partPath, tableXml)
    touched.add(partPath)
  }
}

function renameTableColumn(tableXml: string, id: number, name: string): string {
  return tableXml.replace(
    new RegExp(`(<tableColumn\\b[^>]*?\\bid="${id}"[^>]*?\\bname=")[^"]*(")`),
    (_m, prefix: string, suffix: string) =>
      `${prefix}${escapeXmlAttribute(columnNameText(name))}${suffix}`,
  )
}

function readCellStyleIndex(worksheetXml: string, address: string): number | undefined {
  const match = new RegExp(`<c\\b([^>]*)\\br="${address}"([^>]*?)[/>]`).exec(worksheetXml)
  if (!match) return undefined
  const index = readXmlAttribute(`${match[1] ?? ''} ${match[2] ?? ''}`, 's')
  return index === undefined ? undefined : Number(index)
}

/// Sets only the style index of a cell, leaving its stored content (value,
/// type, formula) byte-for-byte untouched. Missing cells become empty styled
/// cells so formatting applies to blanks too.
function patchCellStyleOnly(
  worksheetXml: string,
  address: string,
  styleIndex: number | undefined,
): string {
  if (styleIndex === undefined) return worksheetXml
  const cellPattern = new RegExp(`(<c\\b[^>]*?\\br="${address}"[^>]*?)(\\s*/>|>)`)
  const existing = cellPattern.exec(worksheetXml)
  if (existing) {
    const opening = existing[1] ?? ''
    const patched = /\bs="[^"]*"/.test(opening)
      ? opening.replace(/\bs="[^"]*"/, () => `s="${styleIndex}"`)
      : opening.replace(`r="${address}"`, () => `r="${address}" s="${styleIndex}"`)
    return worksheetXml.replace(cellPattern, () => `${patched}${existing[2] ?? ''}`)
  }
  return insertMissingCell(worksheetXml, address, `<c r="${address}" s="${styleIndex}"/>`)
}

/// Rewrites one cell in worksheet XML. The original cell's style index is
/// kept (or replaced by styleOverride) so edits don't strip formatting, and
/// missing cells or rows are inserted in ascending order (Excel expects
/// sorted sheetData).
function patchCellKeepingStyle(
  worksheetXml: string,
  address: string,
  cell: CellState,
  styleOverride?: number,
  rich?: readonly WorkbookRichRun[],
): string {
  const existing = findCell(worksheetXml, address)
  const styleIndex =
    styleOverride !== undefined
      ? String(styleOverride)
      : existing
        ? readXmlAttribute(`${existing[1] ?? ''} ${existing[3] ?? ''}`, 's')
        : undefined
  const replacement = serializeStyledCell(
    address,
    cell,
    styleIndex,
    rich,
    existingArrayRef(existing?.[0] ?? '', cell.formula),
  )
  // Function replacements throughout: user text can contain `$1`/`$&`, which
  // string replacements would expand as backreferences and corrupt the XML.
  if (existing)
    return (
      worksheetXml.slice(0, existing.index) +
      replacement +
      worksheetXml.slice(existing.index + existing[0].length)
    )
  if (replacement === '') return worksheetXml
  return insertMissingCell(worksheetXml, address, replacement)
}

/// One pattern for every cell, its address checked after the match: a RegExp
/// built per address costs a compilation per edited cell, which at 100k edits
/// was most of a save (tests/xlsx-save-edits.test.ts, large edit batches).
const ANY_CELL = /<c\b([^>]*)\br="([^"]*)"([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/g

/// The first `<c>` whose r attribute is `address`, like the per-address pattern did.
function findCell(xml: string, address: string): RegExpExecArray | null {
  ANY_CELL.lastIndex = 0
  for (let match = ANY_CELL.exec(xml); match; match = ANY_CELL.exec(xml)) {
    if (match[2] === address) return match
  }
  return null
}

/**
 * Refresh a formula cell's cached value: replace (or insert) <v> inside the existing
 * <c>, keeping <f> and every attribute. Cells that don't exist or aren't formulas are
 * left alone — the recalc overlay only ever names formula cells, and a cell the user
 * turned into a literal must keep the literal.
 */
export function patchFormulaCachedValue(
  cellXml: string,
  _address: string,
  value: FormulaCachedValue,
): string {
  // GladOffice: one cell read with the tag reader (@gladoffice/platform/xml-tag), so a
  // single-quoted type is replaced, never written twice (`t='str' t="str"`), and an array
  // or data-table formula is recognised however its type is spelled (`t="arr&#97;y"`).
  // Markup it cannot read is left as it is.
  const tags = readXmlTags(cellXml)
  const cell = tags?.[0]
  // A self-closing <c/> has no formula to keep.
  if (!tags || cell?.local !== 'c' || cell.selfClosing || tags.at(-1)?.end !== cellXml.length)
    return cellXml
  const children = tags.filter((tag) => tag.depth === 1 && tag.kind === 'start')
  const formula = children.find((tag) => tag.local === 'f')
  if (!formula) return cellXml
  // array and data-table formulas keep what the file stores
  const kind = attributeValue(formula, 't')
  if (kind === 'array' || kind === 'dataTable') return cellXml
  // Formula results carry t="str" for text, t="e" for an engine-typed error,
  // no t (numeric default) otherwise; booleans use t="b" with 1/0. A null
  // result drops the cached value entirely.
  let type: string | null = null
  let valueXml = ''
  if (typeof value === 'number' && Number.isFinite(value)) {
    valueXml = `<v>${value}</v>`
  } else if (typeof value === 'boolean') {
    type = 'b'
    valueXml = `<v>${value ? 1 : 0}</v>`
  } else if (typeof value === 'object' && value !== null) {
    type = 'e'
    valueXml = `<v>${escapeCellText(value.error)}</v>`
  } else if (value !== null && value !== undefined && value !== '') {
    type = 'str'
    valueXml = `<v>${escapeCellText(String(value))}</v>`
  }
  // Keep <f> (and any other children apart from the cached value) verbatim; the new value
  // goes right after </f>, in CT_Cell order (f, v, is, extLst).
  const close = tags.at(-1)!
  const endOf = (child: XmlTag) =>
    child.selfClosing
      ? child.end
      : tags.find((tag) => tag.kind === 'end' && tag.depth === 1 && tag.start > child.start)!.end
  const formulaEnd = endOf(formula)
  let body = ''
  let at = cell.end
  // where </f> ends inside the body, less any <v> cut before it
  let split = formulaEnd - cell.end
  for (const child of children.filter((tag) => tag.local === 'v')) {
    body += cellXml.slice(at, child.start)
    at = endOf(child)
    if (at <= formulaEnd) split -= at - child.start
  }
  body += cellXml.slice(at, close.start)
  const start = startTagText(cellXml, cell, { t: type })
  return `${start}${body.slice(0, split)}${valueXml}${body.slice(split)}${cellXml.slice(close.start)}`
}

/// Row number (1-based, as in <row r=…>) → column (0-based) → the pending
/// item for that cell (edits, a cached formula value, …). One applier
/// function per sheet consumes the items — deliberately not a closure per
/// cell, which at millions of edits costs more memory than the edits
/// themselves. '' in = the cell does not exist; '' out = the cell is removed
/// (or stays absent).
type SheetCellItems<T> = Map<number, Map<number, T>>
type CellItemApply<T> = (cellXml: string, rowNumber: number, column: number, item: T) => string

/// One journaled edit applied to a single cell's XML — the same
/// patchCellKeepingStyle / patchCellStyleOnly semantics the save path always
/// had, minus the whole-worksheet rescan per edit.
function applyEditToCellXml(
  cellXml: string,
  address: string,
  edit: CellEdit,
  stylesheet: StylesheetEditor | null,
): string {
  let styleOverride: number | undefined
  if (edit.styleReset) {
    styleOverride = edit.style && stylesheet ? stylesheet.resolveStyle(0, edit.style) : 0
  } else if (edit.style && stylesheet) {
    const baseIndex = (cellXml === '' ? undefined : readCellStyleIndex(cellXml, address)) ?? 0
    styleOverride = stylesheet.resolveStyle(baseIndex, edit.style)
  }
  if (edit.writeValue) {
    if (cellXml !== '') {
      return patchCellKeepingStyle(cellXml, address, edit.cell, styleOverride, edit.rich)
    }
    const styleIndex = styleOverride === undefined ? undefined : String(styleOverride)
    return serializeStyledCell(address, edit.cell, styleIndex, edit.rich)
  }
  if (styleOverride === undefined) return cellXml
  if (cellXml === '') return `<c r="${address}" s="${styleOverride}"/>`
  return patchCellStyleOnly(cellXml, address, styleOverride)
}

function groupBySheet<T extends { readonly sheetName: string }>(
  items: readonly T[],
): Map<string, T[]> {
  const grouped = new Map<string, T[]>()
  for (const item of items) {
    const sheetItems = grouped.get(item.sheetName) ?? []
    sheetItems.push(item)
    grouped.set(item.sheetName, sheetItems)
  }
  return grouped
}

interface CellMutation {
  fill?: BulkConstantFill
  edits?: CellEdit | CellEdit[]
}

/// Rewriting a shared-formula master as a plain formula orphans its
/// followers: a bare `<f t="shared" si="N"/>` carries no text of its own, so
/// the saved file reopens with empty formulas in every untouched follower.
/// Before the edits apply, expand each affected group's followers into plain
/// translated formulas (cached <v> and attributes stay untouched).
function materializeEditedSharedFormulaGroups(
  worksheetXml: string,
  cellMutations: SheetCellItems<CellMutation>,
): string {
  if (!worksheetXml.includes('t="shared"')) return worksheetXml
  const rewritten = rewrittenAddresses(cellMutations)
  if (rewritten.size === 0) return worksheetXml

  interface SharedFragment {
    start: number
    end: number
    address: string
    row: number
    column: number
    si: string
    isMaster: boolean
    body: string
  }
  const fragments: SharedFragment[] = []
  // GladOffice: the formula elements are read with the tag reader (worksheetCells), so a
  // master is found whatever its attribute order, quotes or prefix, never in a comment.
  for (const cell of worksheetCells(worksheetXml)) {
    const formula = cell.formula
    const address = cell.address
    if (formula?.type !== 'shared' || formula.si === undefined) continue
    if (address === undefined || !isGridCellAddress(address)) continue
    fragments.push({
      start: formula.start,
      end: formula.end,
      address,
      row: Number(/[0-9]+$/.exec(address)![0]) - 1,
      column: parseA1Column(address),
      si: formula.si,
      isMaster: formula.ref !== undefined,
      body: formula.text,
    })
  }

  const killedMasters = new Map<string, SharedFragment>()
  for (const fragment of fragments) {
    if (fragment.isMaster && fragment.body !== '' && rewritten.has(fragment.address)) {
      killedMasters.set(fragment.si, fragment)
    }
  }
  if (killedMasters.size === 0) return worksheetXml

  const parts: string[] = []
  let cursor = 0
  for (const fragment of fragments) {
    const master = killedMasters.get(fragment.si)
    if (
      master === undefined ||
      fragment.isMaster ||
      fragment.body !== '' ||
      rewritten.has(fragment.address)
    ) {
      continue
    }
    const translated = translateSharedFormula(
      decodeXmlText(master.body),
      fragment.row - master.row,
      fragment.column - master.column,
    )
    parts.push(worksheetXml.slice(cursor, fragment.start))
    // Untranslatable follower (a shifted reference would leave the sheet —
    // impossible for a group Excel itself wrote, but never leave a bare
    // shared tag): degrade to its cached static value instead.
    if (translated !== null) parts.push(`<f>${escapeXmlText(translated)}</f>`)
    cursor = fragment.end
  }
  if (parts.length === 0) return worksheetXml
  parts.push(worksheetXml.slice(cursor))
  return parts.join('')
}

/// The addresses (A1) whose stored content the mutations rewrite.
function rewrittenAddresses(cellMutations: SheetCellItems<CellMutation>): Set<string> {
  const rewritten = new Set<string>()
  for (const [rowNumber, columns] of cellMutations) {
    for (const [column, mutation] of columns) {
      const edits =
        mutation.edits === undefined
          ? []
          : Array.isArray(mutation.edits)
            ? mutation.edits
            : [mutation.edits]
      if (mutation.fill !== undefined || edits.some((edit) => edit.writeValue)) {
        rewritten.add(toA1Address(rowNumber - 1, column))
      }
    }
  }
  return rewritten
}

/// GladOffice: a value or formula written over an array or data-table formula's anchor
/// removes the other cells of its former range (read from the part before the edit), as
/// Excel clears a spill when its anchor changes; they would otherwise stay as literals no
/// formula owns. This runs before the batch's own edits, so a value the batch writes into
/// the former range stays. The cells are read with the tag reader (worksheetCells); the part
/// has the canonical spelling here (canonical-xml.ts), so the quick check
/// for a type can be a text search.
function clearRewrittenArrayRanges(
  worksheetXml: string,
  cellMutations: SheetCellItems<CellMutation>,
): string {
  if (!/\bt="(?:array|dataTable)"/.test(worksheetXml)) return worksheetXml
  const rewritten = rewrittenAddresses(cellMutations)
  if (rewritten.size === 0) return worksheetXml
  const cells = [...worksheetCells(worksheetXml)]
  const ranges: { anchor: string; area: { r1: number; c1: number; r2: number; c2: number } }[] = []
  for (const { address, formula } of cells) {
    if (formula?.type !== 'array' && formula?.type !== 'dataTable') continue
    if (address === undefined || !rewritten.has(address) || formula.ref === undefined) continue
    const [start, end = start] = formula.ref.split(':')
    if (!start || !isGridCellAddress(start) || !end || !isGridCellAddress(end)) continue
    const cell = (reference: string) => ({
      row: Number(/[0-9]+$/.exec(reference)![0]) - 1,
      column: parseA1Column(reference),
    })
    const a = cell(start)
    const b = cell(end)
    ranges.push({
      anchor: address,
      area: {
        r1: Math.min(a.row, b.row),
        c1: Math.min(a.column, b.column),
        r2: Math.max(a.row, b.row),
        c2: Math.max(a.column, b.column),
      },
    })
  }
  if (ranges.length === 0) return worksheetXml
  const parts: string[] = []
  let cursor = 0
  for (const { start, end, address, style } of cells) {
    if (address === undefined || !isGridCellAddress(address)) continue
    const row = Number(/[0-9]+$/.exec(address)![0]) - 1
    const column = parseA1Column(address)
    const owned = ranges.some(
      ({ anchor, area }) =>
        anchor !== address &&
        row >= area.r1 &&
        row <= area.r2 &&
        column >= area.c1 &&
        column <= area.c2,
    )
    if (!owned) continue
    // the former result goes; a cell's own formatting stays
    parts.push(
      worksheetXml.slice(cursor, start),
      style === undefined ? '' : `<c r="${address}" s="${escapeXmlAttribute(style)}"/>`,
    )
    cursor = end
  }
  if (parts.length === 0) return worksheetXml
  parts.push(worksheetXml.slice(cursor))
  return parts.join('')
}

function groupCellMutations(
  fills: readonly BulkConstantFill[],
  edits: readonly CellEdit[],
): SheetCellItems<CellMutation> {
  const cells: SheetCellItems<CellMutation> = new Map()
  for (const fill of fills) {
    for (let row = fill.startRow; row <= fill.endRow; row += 1) {
      const rowNumber = row + 1
      let columns = cells.get(rowNumber)
      if (!columns) {
        columns = new Map()
        cells.set(rowNumber, columns)
      }
      for (let column = fill.startColumn; column <= fill.endColumn; column += 1) {
        columns.set(column, { ...columns.get(column), fill })
      }
    }
  }
  for (const edit of edits) {
    const rowNumber = edit.row + 1
    let columns = cells.get(rowNumber)
    if (!columns) {
      columns = new Map()
      cells.set(rowNumber, columns)
    }
    const mutation = columns.get(edit.column) ?? {}
    const existing = mutation.edits
    mutation.edits =
      existing === undefined
        ? edit
        : Array.isArray(existing)
          ? [...existing, edit]
          : [existing, edit]
    columns.set(edit.column, mutation)
  }
  return cells
}

function applyCellEdits(
  cellXml: string,
  rowNumber: number,
  column: number,
  item: CellEdit | CellEdit[],
  stylesheet: StylesheetEditor | null,
): string {
  const address = toA1Address(rowNumber - 1, column)
  if (!Array.isArray(item)) return applyEditToCellXml(cellXml, address, item, stylesheet)
  return item.reduce(
    (current, edit) => applyEditToCellXml(current, address, edit, stylesheet),
    cellXml,
  )
}

function groupFormulaValuesByCell(
  cells: SheetFormulaValues['cells'],
): SheetCellItems<SheetFormulaValues['cells'][number]['value']> {
  const valuesByCell: SheetCellItems<SheetFormulaValues['cells'][number]['value']> = new Map()
  for (const cell of cells) {
    const rowNumber = cell.row + 1
    let columns = valuesByCell.get(rowNumber)
    if (columns === undefined) {
      columns = new Map()
      valuesByCell.set(rowNumber, columns)
    }
    columns.set(cell.column, cell.value)
  }
  return valuesByCell
}

/// Applies all cell transforms to a worksheet in one pass over <sheetData>,
/// instead of one whole-XML rewrite per cell (which made large saves
/// O(edits × sheet size)). Rows and cells are assumed to carry r attributes
/// in ascending order, as Excel and this gateway write them. With
/// insertMissing, transforms for absent rows/cells run against '' and any
/// non-empty result is inserted in document order.
function transformWorksheetCells<T>(
  worksheetXml: string,
  cellItems: SheetCellItems<T>,
  applyItem: CellItemApply<T>,
  insertMissing: boolean,
  /// Applied to the document prefix (everything before the sheetData body)
  /// while the output is being assembled, so metadata like <dimension> is
  /// patched inside the same single-copy pass instead of respliced into one
  /// more full-size generation afterwards.
  patchPrefix?: (prefix: string) => string,
): string {
  if (cellItems.size === 0) return worksheetXml
  worksheetXml = inferWorksheetAddresses(worksheetXml)
  const remainingRows = new Map(cellItems)
  const targetRows = [...cellItems.keys()].sort((left, right) => left - right)
  const buildRow = (rowNumber: number): string => {
    const rowItems = remainingRows.get(rowNumber)
    if (!rowItems) return ''
    remainingRows.delete(rowNumber)
    const cells = [...rowItems.entries()]
      .sort((left, right) => left[0] - right[0])
      .map(([column, item]) => applyItem('', rowNumber, column, item))
      .filter((cellXml) => cellXml !== '')
    return cells.length === 0 ? '' : `<row r="${rowNumber}">${cells.join('')}</row>`
  }

  const openIndex = worksheetXml.indexOf('<sheetData')
  const emptySheetData = /<sheetData\s*\/>/.exec(worksheetXml)
  if (emptySheetData || openIndex === -1) {
    if (!insertMissing) return worksheetXml
    const rowsXml = targetRows.map(buildRow).join('')
    if (rowsXml === '') return worksheetXml
    if (emptySheetData) {
      const grown = worksheetXml.replace(
        /<sheetData\s*\/>/,
        () => `<sheetData>${rowsXml}</sheetData>`,
      )
      return patchPrefix ? patchPrefix(grown) : grown
    }
    throw new Error('Worksheet has no sheetData element.')
  }
  const closeIndex = worksheetXml.lastIndexOf('</sheetData>')
  if (closeIndex === -1) throw new Error('Worksheet has no sheetData element.')
  const bodyStart = worksheetXml.indexOf('>', openIndex) + 1
  const body = worksheetXml.slice(bodyStart, closeIndex)

  const documentPrefix = worksheetXml.slice(0, bodyStart)
  const parts: string[] = [patchPrefix ? patchPrefix(documentPrefix) : documentPrefix]
  let cursor = 0
  let pendingIndex = 0
  const rowOpenPattern = /<row\b[^>]*>/g
  let openMatch: RegExpExecArray | null
  while ((openMatch = rowOpenPattern.exec(body)) !== null) {
    const openTag = openMatch[0]
    let rowEnd: number
    if (openTag.endsWith('/>')) {
      rowEnd = openMatch.index + openTag.length
    } else {
      const closePosition = body.indexOf('</row>', openMatch.index + openTag.length)
      if (closePosition === -1) break
      rowEnd = closePosition + '</row>'.length
    }
    const rowXml = body.slice(openMatch.index, rowEnd)
    parts.push(body.slice(cursor, openMatch.index))
    cursor = rowEnd
    rowOpenPattern.lastIndex = rowEnd
    const rowNumber = Number(/\br="([1-9][0-9]*)"/.exec(openTag)?.[1])
    if (!Number.isFinite(rowNumber)) {
      parts.push(rowXml)
      continue
    }
    if (insertMissing) {
      while (pendingIndex < targetRows.length && (targetRows[pendingIndex] ?? 0) < rowNumber) {
        parts.push(buildRow(targetRows[pendingIndex] ?? 0))
        pendingIndex += 1
      }
      if (targetRows[pendingIndex] === rowNumber) pendingIndex += 1
    }
    const rowItems = remainingRows.get(rowNumber)
    if (rowItems === undefined) {
      parts.push(rowXml)
      continue
    }
    remainingRows.delete(rowNumber)
    parts.push(transformRowCells(rowXml, rowNumber, rowItems, applyItem, insertMissing))
  }
  parts.push(body.slice(cursor))
  if (insertMissing) {
    while (pendingIndex < targetRows.length) {
      parts.push(buildRow(targetRows[pendingIndex] ?? 0))
      pendingIndex += 1
    }
  }
  parts.push(worksheetXml.slice(closeIndex))
  return parts.join('')
}

/// One row's share of transformWorksheetCells: walk the row's cells once,
/// transforming matches and (with insertMissing) splicing new cells in
/// column order.
function transformRowCells<T>(
  rowXml: string,
  rowNumber: number,
  rowItems: ReadonlyMap<number, T>,
  applyItem: CellItemApply<T>,
  insertMissing: boolean,
): string {
  const openEnd = rowXml.indexOf('>') + 1
  const selfClosing = rowXml.slice(0, openEnd).endsWith('/>')
  const openTag = selfClosing ? `${rowXml.slice(0, openEnd - 2)}>` : rowXml.slice(0, openEnd)
  const body = selfClosing ? '' : rowXml.slice(openEnd, rowXml.length - '</row>'.length)
  const remaining = new Map(rowItems)
  const targetColumns = [...rowItems.keys()].sort((left, right) => left - right)
  const insertColumn = (column: number): string => {
    const item = remaining.get(column)
    if (item === undefined) return ''
    remaining.delete(column)
    return applyItem('', rowNumber, column, item)
  }

  const parts: string[] = []
  let cursor = 0
  let pendingIndex = 0
  const cellOpenPattern = /<c\b[^>]*>/g
  let openMatch: RegExpExecArray | null
  while ((openMatch = cellOpenPattern.exec(body)) !== null) {
    const openCell = openMatch[0]
    let cellEnd: number
    if (openCell.endsWith('/>')) {
      cellEnd = openMatch.index + openCell.length
    } else {
      const closePosition = body.indexOf('</c>', openMatch.index + openCell.length)
      if (closePosition === -1) break
      cellEnd = closePosition + '</c>'.length
    }
    const cellXml = body.slice(openMatch.index, cellEnd)
    parts.push(body.slice(cursor, openMatch.index))
    cursor = cellEnd
    cellOpenPattern.lastIndex = cellEnd
    const letters = /\br="([A-Z]{1,3})[1-9][0-9]*"/.exec(openCell)?.[1]
    const column = letters === undefined ? undefined : lettersToColumn(letters)
    if (column === undefined) {
      parts.push(cellXml)
      continue
    }
    if (insertMissing) {
      while (pendingIndex < targetColumns.length && (targetColumns[pendingIndex] ?? 0) < column) {
        parts.push(insertColumn(targetColumns[pendingIndex] ?? 0))
        pendingIndex += 1
      }
      if (targetColumns[pendingIndex] === column) pendingIndex += 1
    }
    const item = remaining.get(column)
    if (item === undefined) {
      parts.push(cellXml)
      continue
    }
    remaining.delete(column)
    parts.push(applyItem(cellXml, rowNumber, column, item))
  }
  parts.push(body.slice(cursor))
  if (insertMissing) {
    while (pendingIndex < targetColumns.length) {
      parts.push(insertColumn(targetColumns[pendingIndex] ?? 0))
      pendingIndex += 1
    }
  }
  return `${openTag}${parts.join('')}</row>`
}

function insertMissingCell(worksheetXml: string, address: string, cellXml: string): string {
  const rowNumber = Number(/[1-9][0-9]*$/.exec(address)?.[0])
  if (!Number.isFinite(rowNumber)) throw new Error(`Invalid cell address: ${address}`)
  const targetColumn = parseA1Column(address)
  const rowPattern = new RegExp(`<row\\b([^>]*?\\br="${rowNumber}"[^>]*?)(/>|>([\\s\\S]*?)</row>)`)
  const rowMatch = rowPattern.exec(worksheetXml)
  if (rowMatch) {
    const attributes = rowMatch[1] ?? ''
    const body = rowMatch[2] === '/>' ? '' : (rowMatch[3] ?? '')
    return worksheetXml.replace(
      rowPattern,
      () => `<row${attributes}>${insertCellInColumnOrder(body, cellXml, targetColumn)}</row>`,
    )
  }
  return insertRowInOrder(worksheetXml, rowNumber, cellXml)
}

function insertCellInColumnOrder(rowBody: string, cellXml: string, targetColumn: number): string {
  const siblingPattern = /<c\b[^>]*?\br="([A-Z]{1,3})[1-9][0-9]*"/g
  let match: RegExpExecArray | null
  while ((match = siblingPattern.exec(rowBody)) !== null) {
    if (lettersToColumn(match[1] ?? '') > targetColumn) {
      return rowBody.slice(0, match.index) + cellXml + rowBody.slice(match.index)
    }
  }
  return rowBody + cellXml
}

function insertRowInOrder(worksheetXml: string, rowNumber: number, cellXml: string): string {
  const newRow = `<row r="${rowNumber}">${cellXml}</row>`
  const rowStartPattern = /<row\b[^>]*?\br="([1-9][0-9]*)"/g
  let match: RegExpExecArray | null
  while ((match = rowStartPattern.exec(worksheetXml)) !== null) {
    if (Number(match[1]) > rowNumber) {
      return worksheetXml.slice(0, match.index) + newRow + worksheetXml.slice(match.index)
    }
  }
  if (worksheetXml.includes('</sheetData>')) {
    return worksheetXml.replace('</sheetData>', () => `${newRow}</sheetData>`)
  }
  const emptySheetData = /<sheetData\s*\/>/
  if (emptySheetData.test(worksheetXml)) {
    return worksheetXml.replace(emptySheetData, () => `<sheetData>${newRow}</sheetData>`)
  }
  throw new Error('Worksheet has no sheetData element.')
}

function worksheetDimensionPatcher<T>(
  items: SheetCellItems<T>,
  worksheetXml: string,
): { patch: (prefix: string) => string; matched: () => boolean } | null {
  if (items.size === 0) return null
  let targetRow = 1
  let targetColumn = 0
  for (const [row, columns] of items) {
    targetRow = Math.max(targetRow, row)
    for (const column of columns.keys()) targetColumn = Math.max(targetColumn, column)
  }
  let sawDimension = false
  const patch = (prefix: string): string => {
    // Also consume a paired empty form (<dimension ref="..."></dimension>) —
    // replacing only the opening tag would orphan the closing tag and produce
    // malformed XML.
    const dimension = /<dimension\b[^>]*\bref="([^"]+)"[^>]*\/?>(?:\s*<\/dimension\s*>)?/.exec(
      prefix,
    )
    if (!dimension?.[1]) return prefix
    sawDimension = true
    let currentRow = 1
    let currentColumn = 0
    for (const reference of dimension[1].split(':')) {
      const cell = /^([A-Z]{1,3})([1-9][0-9]*)$/.exec(reference.replace(/\$/g, ''))
      if (!cell?.[1] || !cell[2]) continue
      currentRow = Math.max(currentRow, Number(cell[2]))
      currentColumn = Math.max(currentColumn, lettersToColumn(cell[1]))
    }
    if (currentRow >= targetRow && currentColumn >= targetColumn) return prefix
    // The stated ref did not even cover this save's writes, so it cannot be
    // trusted for anything else either (minimal writers ship A1:A1 over a
    // populated sheet). Rescan the real used range — an allocation-free
    // pointer walk, unlike the old whole-document rebuild — or cells outside
    // both the old ref and this mutation set would stay beyond the declared
    // extent and vanish from the streamed viewport on reopen.
    const used = scanExplicitCellBounds(worksheetXml)
    const start = dimension[1].replace(/\$/g, '').split(':')[0] ?? 'A1'
    const end = toA1Address(
      Math.max(currentRow, targetRow, used.row) - 1,
      Math.max(currentColumn, targetColumn, used.column),
    )
    return (
      prefix.slice(0, dimension.index) +
      `<dimension ref="${start}:${end}"/>` +
      prefix.slice(dimension.index + dimension[0].length)
    )
  }
  return { patch, matched: () => sawDimension }
}

/// Largest explicit ` r="XX9"` reference in the document (rows contribute
/// their number; cells contribute both axes) via a rolling pointer walk that
/// allocates nothing — implicit unaddressed cells are ignored, matching the
/// historical full-scan fidelity.
function scanExplicitCellBounds(xml: string): { row: number; column: number } {
  let row = 1
  let column = 0
  let at = xml.indexOf(' r="')
  while (at !== -1) {
    let index = at + 4
    let letters = 0
    let letterCount = 0
    while (index < xml.length) {
      const code = xml.charCodeAt(index)
      if (code < 65 || code > 90) break
      letters = letters * 26 + (code - 64)
      letterCount += 1
      index += 1
    }
    let digits = 0
    let sawDigit = false
    while (index < xml.length) {
      const code = xml.charCodeAt(index)
      if (code < 48 || code > 57) break
      digits = digits * 10 + (code - 48)
      sawDigit = true
      index += 1
    }
    // Only a clean `"`-terminated reference counts (letters are optional:
    // a row's own r attribute still advances the row bound).
    if (sawDigit && letterCount <= 3 && xml.charCodeAt(index) === 34) {
      row = Math.max(row, digits)
      if (letterCount > 0) column = Math.max(column, letters - 1)
    }
    at = xml.indexOf(' r="', index)
  }
  return { row, column }
}

/// The sidecar uses worksheet dimension metadata to choose the streamable
/// viewport. Some minimal workbooks start at A1:A1; after inserting cells the
/// dimension must grow too, or a successful save appears to lose every cell
/// outside A1 when the workbook is reopened.
function expandWorksheetDimensionToCells(worksheetXml: string): string {
  let maximumRow = 1
  let maximumColumn = 0
  const include = (reference: string): void => {
    const cleaned = reference.replace(/\$/g, '')
    const cell = /^([A-Z]{1,3})([1-9][0-9]*)$/.exec(cleaned)
    if (!cell?.[1] || !cell[2]) return
    const row = Number(cell[2])
    const column = lettersToColumn(cell[1])
    maximumRow = Math.max(maximumRow, row)
    maximumColumn = Math.max(maximumColumn, column)
  }

  const dimension = /<dimension\b[^>]*\bref="([^"]+)"[^>]*\/?>/.exec(worksheetXml)
  if (dimension?.[1]) {
    for (const reference of dimension[1].split(':')) include(reference)
  }
  for (const match of worksheetXml.matchAll(/<c\b[^>]*\br="([A-Z]{1,3}[1-9][0-9]*)"/g)) {
    if (match[1]) include(match[1])
  }

  const last = toA1Address(maximumRow - 1, maximumColumn)
  const reference = last === 'A1' ? 'A1' : `A1:${last}`
  if (dimension) {
    return worksheetXml.replace(/(<dimension\b[^>]*\bref=")[^"]+("[^>]*\/?>)/, `$1${reference}$2`)
  }
  return worksheetXml.replace(/(<worksheet\b[^>]*>)/, `$1<dimension ref="${reference}"/>`)
}

function serializeStyledCell(
  address: string,
  cell: CellState,
  styleIndex: string | undefined,
  rich?: readonly WorkbookRichRun[],
  arrayRef?: string,
): string {
  const style = styleIndex === undefined ? '' : ` s="${styleIndex}"`
  if (cell.formula) {
    return `<c r="${address}"${style}>${formulaXml(address, cell.formula.replace(/^=/, ''), arrayRef)}</c>`
  }
  if (cell.value === null) {
    // A cleared cell keeps its formatting only if it keeps a style index.
    return styleIndex === undefined ? '' : `<c r="${address}"${style}/>`
  }
  if (typeof cell.value === 'string') {
    if (rich && rich.length > 0) {
      const runs = rich
        .map(
          (run) =>
            `<r>${serializeRunProperties(run)}<t xml:space="preserve">${escapeCellText(run.text)}</t></r>`,
        )
        .join('')
      return `<c r="${address}"${style} t="inlineStr"><is>${runs}</is></c>`
    }
    return `<c r="${address}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeCellText(cell.value)}</t></is></c>`
  }
  if (typeof cell.value === 'boolean') {
    return `<c r="${address}"${style} t="b"><v>${cell.value ? 1 : 0}</v></c>`
  }
  // A non-finite number cannot be written to the numeric default type
  // (CT_Cell/v is xsd:double), so Excel rejects the part and the whole save is
  // lost to the repair prompt. Degrade to a string cell, the same fallback
  // patchFormulaCachedValue uses for a non-numeric formula result.
  if (!Number.isFinite(cell.value)) {
    return `<c r="${address}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeCellText(String(cell.value))}</t></is></c>`
  }
  return `<c r="${address}"${style}><v>${cell.value}</v></c>`
}

/// `<rPr>` for one inline-string run; empty string when the run is plain.
function serializeRunProperties(run: WorkbookRichRun): string {
  const parts: string[] = []
  if (run.bold) parts.push('<b/>')
  if (run.italic) parts.push('<i/>')
  if (run.strikethrough) parts.push('<strike/>')
  if (run.underline) parts.push('<u/>')
  if (run.size !== undefined) parts.push(`<sz val="${run.size}"/>`)
  if (run.color !== undefined) {
    const hex = run.color.replace(/^#/, '').toUpperCase()
    if (/^[0-9A-F]{6}$/.test(hex)) parts.push(`<color rgb="FF${hex}"/>`)
  }
  if (run.family !== undefined) {
    parts.push(`<rFont val="${escapeXmlAttribute(run.family)}"/>`)
  }
  if (run.vertAlign !== undefined) parts.push(`<vertAlign val="${run.vertAlign}"/>`)
  return parts.length === 0 ? '' : `<rPr>${parts.join('')}</rPr>`
}

/** `xl/workbook.xml` asking Excel to recalculate every formula on open. */
export function ensureFullCalcOnLoad(workbookXml: string): string {
  // workbook/calcPr found by path (any prefix, either quote; a comment names nothing). A
  // calcMode (manual included) is kept: ECMA-376 calcPr's fullCalcOnLoad has no exception.
  const calcPr = workbookElements(workbookXml, ['calcPr'])[0]
  if (calcPr) {
    const flag = calcPr.attributes.get('fullCalcOnLoad')?.trim()
    if (flag === '1' || flag === 'true') return workbookXml
    return editOpenTag(workbookXml, calcPr, (tag) => setAttribute(tag, 'fullCalcOnLoad', '1'))
  }
  // A new calcPr goes in schema order (after definedNames or sheets), written with the
  // workbook's own prefix, so a prefixed workbook with comments gets it too.
  if (workbookElements(workbookXml, ['sheets']).length === 0) return workbookXml
  return (
    insertWorkbookChild(workbookXml, 'calcPr', (prefix) =>
      elementMarkup(prefix, 'calcPr', [['fullCalcOnLoad', '1']]),
    ) ?? workbookXml
  )
}

/** The SpreadsheetML namespaces of a workbook part: Transitional, Strict and the 2007 beta. */
const WORKBOOK_NAMESPACES = new Set<string>(SPREADSHEETML_NAMESPACES)
/** Whether `xl/workbook.xml` asks Excel to recalculate every formula on open. */
export function hasFullCalcOnLoad(workbookXml: string): boolean {
  const tags = readXmlTags(workbookXml)
  const root = tags?.[0]
  if (!tags || root?.local !== 'workbook' || !WORKBOOK_NAMESPACES.has(root.namespace ?? ''))
    return false
  const calcPr = tags.find(
    (tag) =>
      tag.kind === 'start' &&
      tag.depth === 1 &&
      tag.local === 'calcPr' &&
      tag.namespace === root.namespace,
  )
  return calcPr !== undefined && calcFlagSet(calcPr)
}

const calcFlagSet = (calcPr: XmlTag) => {
  const flag = attributeValue(calcPr, 'fullCalcOnLoad')?.trim()
  return flag === '1' || flag === 'true'
}

function parseA1Column(address: string): number {
  const letters = /^[A-Z]{1,3}/.exec(address)?.[0]
  if (!letters) throw new Error(`Invalid cell address: ${address}`)
  return lettersToColumn(letters)
}

function lettersToColumn(letters: string): number {
  let column = 0
  for (const character of letters) {
    column = column * 26 + character.charCodeAt(0) - 64
  }
  return column - 1
}

/// The `ref` of an existing `<f t="array" ref="…">` master, or undefined when
/// the cell holds no array formula. `spillsDynamicArray` only recognises modern
/// spilling functions, so a legacy CSE master such as `=SUM(A1:C1*A2:C2)` has
/// no marker of its own: without carrying its extent, re-serializing the master
/// drops t="array" and turns it into an ordinary formula while its followers
/// keep stale cached values.
///
/// GladOffice: read with the tag reader (attribute order and quotes free). A dynamic-array
/// anchor (a cell with `cm`) keeps its extent only for a formula that still spills: a
/// scalar formula written over a spill is a plain formula, never an array over the former
/// range (Codex review 10). A legacy CSE master keeps its extent.
function existingArrayRef(cellXml: string, formula: string | undefined): string | undefined {
  if (cellXml === '') return undefined
  const tags = readXmlTags(cellXml)
  const cell = tags?.[0]
  if (!tags || cell?.local !== 'c') return undefined
  const master = tags.find((tag) => tag.kind === 'start' && tag.depth === 1 && tag.local === 'f')
  if (master === undefined || attributeValue(master, 't') !== 'array') return undefined
  const ref = attributeValue(master, 'ref')
  if (ref === undefined) return undefined
  if (attributeValue(cell, 'cm') !== undefined && !(formula && spillsDynamicArray(formula)))
    return undefined
  // The extent must name a real range; anything else is left to the default
  // spelling rather than written out as a broken array master.
  const [start, end] = ref.split(':')
  if (start === undefined || !isGridCellAddress(start)) return undefined
  if (end !== undefined && !isGridCellAddress(end)) return undefined
  return ref
}

function formulaXml(address: string, formula: string, arrayRef?: string): string {
  const text = escapeXmlText(withFutureFunctionMarkers(formula))
  // An existing array extent wins over the spill heuristic, which can only
  // guess the master's own address.
  const ref = arrayRef ?? (spillsDynamicArray(formula) ? address : undefined)
  return ref === undefined ? `<f>${text}</f>` : `<f t="array" ref="${ref}">${text}</f>`
}

function serializeCell(address: string, cell: CellState): string {
  if (cell.formula) {
    return `<c r="${address}">${formulaXml(address, cell.formula.slice(1))}</c>`
  }
  if (cell.value === null) return ''
  if (typeof cell.value === 'string') {
    return `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${escapeCellText(cell.value)}</t></is></c>`
  }
  if (typeof cell.value === 'boolean') {
    return `<c r="${address}" t="b"><v>${cell.value ? 1 : 0}</v></c>`
  }
  // Non-finite numbers are not valid xsd:double; degrade to a string cell
  // rather than writing <v>NaN</v> into the numeric default type.
  if (!Number.isFinite(cell.value)) {
    return `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${escapeCellText(String(cell.value))}</t></is></c>`
  }
  return `<c r="${address}"><v>${cell.value}</v></c>`
}

function parseCell(worksheetXml: string, address: string): CellState {
  const cellPattern = new RegExp(`<c\\b([^>]*?)\\br="${address}"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`)
  const match = cellPattern.exec(worksheetXml)
  if (!match) return { value: null }
  const attributes = `${match[1] ?? ''}${match[2] ?? ''}`
  const body = match[3] ?? ''
  const formula = /<f(?:\s[^>]*[^/>])?>([\s\S]*?)<\/f>/.exec(body)?.[1]
  if (formula !== undefined) return { value: null, formula: `=${decodeXmlText(formula)}` }
  const type = /\bt="([^"]+)"/.exec(attributes)?.[1]
  if (type === 's') throw new Error(`Shared-string cell ${address} is not writable in this PoC.`)
  if (type === 'inlineStr') {
    const text = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/.exec(body)?.[1] ?? ''
    return { value: decodeCellText(text) }
  }
  const rawValue = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1]
  if (rawValue === undefined) return { value: null }
  if (type === 'b') return { value: rawValue === '1' }
  const numericValue = Number(rawValue)
  if (!Number.isFinite(numericValue))
    throw new Error(`Cell ${address} has an unsupported numeric value.`)
  return { value: numericValue }
}

function parseWorksheetCells(
  worksheetXml: string,
  sharedStrings: readonly string[],
): Readonly<Record<string, CellState>> {
  const cells: Record<string, CellState> = {}
  const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
  let match: RegExpExecArray | null
  while ((match = cellPattern.exec(worksheetXml)) !== null) {
    const attributes = match[1] ?? ''
    const address = readXmlAttribute(attributes, 'r')
    if (!address || !isGridCellAddress(address)) continue
    const body = match[2] ?? ''
    const formula = /<f(?:\s[^>]*[^/>])?>([\s\S]*?)<\/f>/.exec(body)?.[1]
    if (formula !== undefined) {
      cells[address] = { value: null, formula: `=${decodeXmlText(formula)}` }
      continue
    }
    const type = readXmlAttribute(attributes, 't')
    if (type === 'inlineStr') {
      const text = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
        .map((textMatch) => decodeCellText(textMatch[1] ?? ''))
        .join('')
      cells[address] = { value: text }
      continue
    }
    const rawValue = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1]
    if (rawValue === undefined) {
      cells[address] = { value: null }
    } else if (type === 's') {
      const index = Number(rawValue)
      cells[address] = { value: sharedStrings[index] ?? '' }
    } else if (type === 'b') {
      cells[address] = { value: rawValue === '1' }
    } else if (type === 'str') {
      cells[address] = { value: decodeCellText(rawValue) }
    } else {
      const numericValue = Number(rawValue)
      cells[address] = {
        value: Number.isFinite(numericValue) ? numericValue : decodeXmlText(rawValue),
      }
    }
  }
  return cells
}

async function readSharedStrings(source: EntrySource): Promise<readonly string[]> {
  if (!(await source.has('xl/sharedStrings.xml'))) return []
  const xml = await source.readText('xl/sharedStrings.xml')
  return parseSharedStringsXml(xml)
}

export function parseSharedStringsXml(xml: string): string[] {
  return [...xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((itemMatch) =>
    [...(itemMatch[1] ?? '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
      .map((textMatch) => decodeCellText(textMatch[1] ?? ''))
      .join(''),
  )
}

/** Cell addresses outside the Excel grid cannot exist in a valid file; skip them. Exported for tests. */
export function isGridCellAddress(address: string): boolean {
  const match = /^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(address)
  if (!match) return false
  const row = Number(match[2])
  if (row > MAX_GRID_ROWS) return false
  let column = 0
  for (const character of match[1]!) {
    column = column * 26 + character.charCodeAt(0) - 64
  }
  return column <= MAX_GRID_COLUMNS
}

function cellsEqual(left: CellState, right: CellState): boolean {
  return left.value === right.value && left.formula === right.formula
}

function escapeXmlText(input: string): string {
  return input.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function escapeCellText(input: string): string {
  return escapeXmlText(encodeXlsxEscapes(input))
}

/// Mirrors the sidecar: raw CRLF folds first so `_x000D_` + LF (Excel's CR LF)
/// ends up as one line break.
function decodeCellText(input: string): string {
  const text = decodeXmlText(input).replace(/\r\n?/g, '\n')
  return decodeXlsxEscapes(text).replace(/\r\n?/g, '\n')
}

const XML_NAMED_ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  amp: '&',
}

/// Single-pass decode of the XML named entities plus numeric character
/// references (&#dd; / &#xhh;), which some producers use for non-ASCII text.
function decodeXmlText(input: string): string {
  return input.replace(
    /&(?:#x([0-9A-Fa-f]+)|#([0-9]+)|(quot|apos|lt|gt|amp));/g,
    (match, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
      if (named !== undefined) return XML_NAMED_ENTITIES[named] ?? match
      const code = hex !== undefined ? Number.parseInt(hex, 16) : Number(dec)
      return code <= 0x10ffff ? String.fromCodePoint(code) : match
    },
  )
}

function escapeXmlAttribute(input: string): string {
  return escapeXmlText(input).replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function readXmlAttribute(attributes: string, name: string): string | undefined {
  // either quote: XML allows name='value' as well as name="value"
  const match = new RegExp(`(?:^|\\s)${escapeRegExp(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(
    attributes,
  )
  return match?.[1] ?? match?.[2]
}
