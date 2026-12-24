// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The one reader of a workbook's cell metadata part (xl/metadata.xml) for dynamic arrays
// (docs/spec/editors/spreadsheet.md, Formula results in the saved file; Codex reviews 14
// and 15): the planner takes the record it puts on a new spill anchor from it, and the
// removal pass the records whose anchors it shrinks. Read as it is (a comment or a vendor
// element is no reason to refuse: the save does not rewrite the part), with namespaces
// resolved and numbers and flags read as XML Schema spells them. What it would otherwise
// have to skip or guess (markup compatibility anywhere, elements or attributes; SpreadsheetML
// where the schema puts none or inside another vocabulary's element; ambiguous records) refuses the value-changing save that asked.
import { SPREADSHEETML_NAMESPACES } from '@gladoffice/ooxml-repair/opc'
import {
  attributeValue,
  xmlTags,
  XmlUnreadable,
  xsdBoolean,
  xsdUnsignedInt,
  type XmlTag,
} from '@gladoffice/platform/xml-tag'
import { FormulaResultsError } from './workbook-parts'

// Transitional, Strict and the Excel 2007 beta namespace, as every package reader takes them
const SPREADSHEETML = new Set<string>(SPREADSHEETML_NAMESPACES)
const DYNAMIC_ARRAY_NAMESPACE =
  'http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray'
const MARKUP_COMPATIBILITY = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const DYNAMIC_ARRAY_TYPE = 'XLDAPR'

export interface DynamicArrayMetadata {
  /** the `cm` values (1-based cell metadata records) that mark a dynamic array */
  readonly dynamic: ReadonlySet<number>
  /** the first of them, for a new spill anchor; null when the part has none */
  readonly first: number | null
}

/**
 * The records of a cell metadata part that mark a dynamic array: a cell metadata block
 * whose record of the XLDAPR type names a future metadata block holding
 * `xda:dynamicArrayProperties fDynamic="1"` ([MS-XLSX] 2.3.x). Anything it cannot read
 * for certain throws FormulaResultsError naming `part`.
 */
export function dynamicArrayMetadata(xml: string, part: string): DynamicArrayMetadata {
  const refuse = (reason: string): never => {
    throw new FormulaResultsError(
      part,
      `describes dynamic arrays in a way GladOffice can't read for certain (${reason}); save it again from Excel first`,
    )
  }
  const ours = (tag: XmlTag) => tag.namespace !== undefined && SPREADSHEETML.has(tag.namespace)
  const types: string[] = []
  // per XLDAPR future block: its fDynamic flag (undefined before one is read)
  const future: (boolean | undefined)[] = []
  const flagged: boolean[] = []
  // per cell metadata block: the XLDAPR record's future block, or undefined
  const cells: (number | undefined)[] = []
  let futures = 0
  let cellBlocks = 0
  // the SpreadsheetML container open at `depth`: XLDAPR future metadata, another future
  // metadata, the cell metadata or the metadata types; and the block open inside it
  let scope: 'future' | 'other' | 'cells' | 'types' | undefined
  let depth = 0
  let inBlock = false
  let inExtensions = false
  // the depth of the outermost open element of another vocabulary, or -1: SpreadsheetML
  // inside one (records in a vendor wrapper) refuses
  let foreignAt = -1
  // the XLDAPR type's index, read once at the first record
  let typeIndex: number | undefined
  try {
    for (const tag of xmlTags(xml)) {
      if (tag.namespace === MARKUP_COMPATIBILITY) refuse(`mc:${tag.local}`)
      if (tag.kind === 'end') {
        if (tag.depth === foreignAt) foreignAt = -1
        if (!ours(tag)) continue
        if (tag.depth === depth && scope !== undefined) scope = undefined
        else if (tag.depth === depth + 1 && tag.local === 'bk') inBlock = false
        else if (tag.depth === depth + 1 && tag.local === 'extLst') inExtensions = false
        continue
      }
      for (const { name, value } of tag.attributes) {
        const declaration = name === 'xmlns' || name.startsWith('xmlns:')
        if (name.startsWith('mc:') || (declaration && value === MARKUP_COMPATIBILITY))
          refuse(`a markup-compatibility attribute ${name}`)
      }
      if (foreignAt >= 0 && ours(tag)) refuse(`a <${tag.local}> inside another vocabulary`)
      if (!ours(tag) && foreignAt < 0 && !tag.selfClosing) foreignAt = tag.depth
      if (tag.depth === 0) {
        if (!ours(tag) || tag.local !== 'metadata') refuse(`a root <${tag.name}>`)
        continue
      }
      if (tag.depth === 1) {
        if (!ours(tag)) continue
        const name = tag.local
        if (name === 'futureMetadata') {
          const mine = attributeValue(tag, 'name') === DYNAMIC_ARRAY_TYPE
          if (mine && ++futures > 1) refuse('two XLDAPR future metadata blocks')
          scope = mine ? 'future' : 'other'
        } else if (name === 'cellMetadata') {
          if (++cellBlocks > 1) refuse('two cell metadata blocks')
          scope = 'cells'
        } else if (name === 'metadataTypes') scope = 'types'
        else scope = 'other'
        if (tag.selfClosing) scope = undefined
        depth = 1
        continue
      }
      if (scope === undefined || scope === 'other') continue
      if (scope === 'types') {
        if (ours(tag) && tag.local === 'metadataType' && tag.depth === 2) {
          if (typeIndex !== undefined) refuse('metadata types after the cell metadata')
          types.push(attributeValue(tag, 'name') ?? '')
        } else if (ours(tag)) refuse(`a <${tag.local}> among the metadata types`)
        continue
      }
      if (tag.depth === 2) {
        if (!ours(tag)) continue
        if (tag.local === 'bk') {
          inBlock = !tag.selfClosing
          if (scope === 'future') {
            future.push(undefined)
            flagged.push(false)
          } else cells.push(undefined)
        } else if (tag.local === 'extLst' && scope === 'future') inExtensions = !tag.selfClosing
        else refuse(`a <${tag.local}> in ${scope === 'future' ? 'future' : 'cell'} metadata`)
        continue
      }
      // below a block or the block list's extensions: only what the schema puts there
      const flag =
        tag.namespace === DYNAMIC_ARRAY_NAMESPACE && tag.local === 'dynamicArrayProperties'
      if (scope === 'future') {
        if (ours(tag) && tag.local !== 'extLst' && tag.local !== 'ext')
          refuse(`a <${tag.local}> in a future metadata block`)
        if (!flag) continue
        if (!inBlock || inExtensions) refuse('a dynamic array flag outside a block')
        if (flagged[flagged.length - 1]) refuse('two dynamic array flags in one block')
        flagged[flagged.length - 1] = true
        const written = attributeValue(tag, 'fDynamic')
        const value = written === undefined ? false : xsdBoolean(written)
        if (value === undefined) refuse(`fDynamic="${written}"`)
        future[future.length - 1] = value
        continue
      }
      // a record of a cell metadata block, directly in it
      if (!ours(tag)) continue
      if (tag.local !== 'rc' || tag.depth !== 3 || !inBlock)
        refuse(`a <${tag.local}> in cell metadata`)
      typeIndex ??= xldaprType(types, refuse)
      const type = xsdUnsignedInt(attributeValue(tag, 't'))
      if (type === undefined) refuse('a record type that is no number')
      if (type !== typeIndex) continue
      const value = xsdUnsignedInt(attributeValue(tag, 'v'))
      if (value === undefined) refuse('a record value that is no number')
      if (cells[cells.length - 1] !== undefined) refuse('two XLDAPR records in one block')
      cells[cells.length - 1] = value
    }
  } catch (error) {
    if (error instanceof XmlUnreadable) refuse('markup the reader cannot read')
    throw error
  }
  xldaprType(types, refuse)
  const dynamic = new Set<number>()
  let first: number | null = null
  cells.forEach((value, index) => {
    if (value === undefined) return
    if (value >= future.length) refuse(`a record naming future block ${value}, which is missing`)
    if (future[value] !== true) return
    dynamic.add(index + 1)
    first ??= index + 1
  })
  return { dynamic, first }
}

/** The 1-based index of the XLDAPR metadata type; -1 when there is none. */
function xldaprType(types: readonly string[], refuse: (reason: string) => never): number {
  if (types.filter((name) => name === DYNAMIC_ARRAY_TYPE).length > 1)
    refuse('two XLDAPR metadata types')
  return types.indexOf(DYNAMIC_ARRAY_TYPE) + 1 || -1
}
