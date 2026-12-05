// SPDX-License-Identifier: Apache-2.0
// The one reader of a workbook's cell metadata part (xl/metadata.xml) for dynamic arrays
// (docs/spec/editors/spreadsheet.md, Formula results in the saved file; Codex review 14):
// the planner takes the record it puts on a new spill anchor from it, and the removal pass
// the records whose anchors it shrinks. Read as it is (a comment or a vendor extension is
// no reason to refuse: the save does not rewrite the part), with namespaces resolved; what
// it cannot read for certain refuses the value-changing save that asked.
import { attributeValue, xmlTags, XmlUnreadable, type XmlTag } from '@gladoffice/platform/xml-tag'
import { FormulaResultsError } from './workbook-parts'

const SPREADSHEETML = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
])
const DYNAMIC_ARRAY_NAMESPACE =
  'http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray'
const DYNAMIC_ARRAY_TYPE = 'XLDAPR'

export interface DynamicArrayMetadata {
  /** the `cm` values (1-based cell metadata records) that mark a dynamic array */
  readonly dynamic: ReadonlySet<number>
  /** the first of them, for a new spill anchor; null when the part has none */
  readonly first: number | null
}

/** A `cm` or index attribute as the integer it names; undefined when it is no integer. */
export function metadataIndex(value: string | undefined): number | undefined {
  if (value === undefined || !/^\s*[0-9]+\s*$/.test(value)) return undefined
  const index = Number(value)
  return Number.isSafeInteger(index) ? index : undefined
}

/**
 * The records of a cell metadata part that mark a dynamic array: a cell metadata block
 * whose record of the XLDAPR type names a future metadata block holding
 * `xda:dynamicArrayProperties fDynamic="1"` ([MS-XLSX] 2.3.x). Anything it cannot read
 * for certain (two XLDAPR types or future blocks, two flags in one block, a record naming
 * no block, a number that is no integer) throws FormulaResultsError naming `part`.
 */
export function dynamicArrayMetadata(xml: string, part: string): DynamicArrayMetadata {
  const refuse = (reason: string): never => {
    throw new FormulaResultsError(
      part,
      `describes dynamic arrays ambiguously (${reason}); save it again from Excel first`,
    )
  }
  const ours = (tag: XmlTag) => tag.namespace !== undefined && SPREADSHEETML.has(tag.namespace)
  const types: string[] = []
  // per future block of XLDAPR: its fDynamic flag, or undefined before the flag is read
  const future: (boolean | undefined)[] = []
  const flagged: boolean[] = []
  // per cell metadata block: the XLDAPR record's future block, or undefined
  const cells: (number | undefined)[] = []
  let futures = 0
  let cellBlocks = 0
  // the open SpreadsheetML containers: 'future' (XLDAPR), 'other future', 'cells'
  let scope: 'future' | 'other' | 'cells' | undefined
  let depth = 0
  let typeIndex = 0
  try {
    for (const tag of xmlTags(xml)) {
      if (tag.kind === 'end') {
        if (ours(tag) && (tag.local === 'futureMetadata' || tag.local === 'cellMetadata'))
          scope = undefined
        continue
      }
      if (ours(tag) && tag.local === 'metadataType') {
        types.push(attributeValue(tag, 'name') ?? '')
      } else if (ours(tag) && tag.local === 'futureMetadata') {
        const mine = attributeValue(tag, 'name') === DYNAMIC_ARRAY_TYPE
        if (mine && ++futures > 1) refuse('two XLDAPR future metadata blocks')
        scope = tag.selfClosing ? undefined : mine ? 'future' : 'other'
        depth = tag.depth
      } else if (ours(tag) && tag.local === 'cellMetadata') {
        if (++cellBlocks > 1) refuse('two cell metadata blocks')
        scope = tag.selfClosing ? undefined : 'cells'
        depth = tag.depth
      } else if (ours(tag) && tag.local === 'bk' && tag.depth === depth + 1) {
        if (scope === 'future') {
          future.push(undefined)
          flagged.push(false)
        } else if (scope === 'cells') cells.push(undefined)
      } else if (
        tag.namespace === DYNAMIC_ARRAY_NAMESPACE &&
        tag.local === 'dynamicArrayProperties' &&
        scope === 'future' &&
        future.length > 0
      ) {
        if (flagged[flagged.length - 1]) refuse('two dynamic array flags in one block')
        flagged[flagged.length - 1] = true
        const flag = attributeValue(tag, 'fDynamic')
        if (flag !== undefined && !['0', '1', 'true', 'false'].includes(flag))
          refuse(`fDynamic="${flag}"`)
        future[future.length - 1] = flag === '1' || flag === 'true'
      } else if (ours(tag) && tag.local === 'rc' && scope === 'cells' && cells.length > 0) {
        if (typeIndex === 0) {
          const count = types.filter((name) => name === DYNAMIC_ARRAY_TYPE).length
          if (count > 1) refuse('two XLDAPR metadata types')
          typeIndex = types.indexOf(DYNAMIC_ARRAY_TYPE) + 1 || -1
        }
        const type = metadataIndex(attributeValue(tag, 't'))
        if (type === undefined) refuse('a record type that is no number')
        if (type !== typeIndex) continue
        const value = metadataIndex(attributeValue(tag, 'v'))
        if (value === undefined) refuse('a record value that is no number')
        if (cells[cells.length - 1] !== undefined) refuse('two XLDAPR records in one block')
        cells[cells.length - 1] = value
      }
    }
  } catch (error) {
    if (error instanceof XmlUnreadable) refuse('markup the reader cannot read')
    throw error
  }
  if (types.filter((name) => name === DYNAMIC_ARRAY_TYPE).length > 1)
    refuse('two XLDAPR metadata types')
  const dynamic = new Set<number>()
  cells.forEach((value, index) => {
    if (value === undefined) return
    if (value >= future.length) refuse(`a record naming future block ${value}, which is missing`)
    if (future[value] === true) dynamic.add(index + 1)
  })
  return { dynamic, first: dynamic.size ? Math.min(...dynamic) : null }
}
