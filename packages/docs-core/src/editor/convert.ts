// SPDX-License-Identifier: Apache-2.0; Modified by GladOffice.
// Modified by GladOffice.
import type { Block, SectionInfo } from '@gladoffice/docx-engine'
import { sectionRowCapTwips, sectionWidthBudget } from './convert/to-pm-tables'
import { blockToPmNode } from './convert/to-pm'
export {
  inferredBidi,
  capTableRowHeights,
  clampTableColWidths,
  cellSpacingGridSharesTwips,
  expandAutofitColWidths,
  legacyIndentTable,
} from './convert/to-pm-tables'
export type { TableWidthBudget } from './convert/to-pm-tables'
export { collapsedCellBw, cellClipTwips, tableModelToPmNode } from './convert/to-pm'
export {
  tableStructureSignature,
  tableFormattingSignature,
  pmTableToModel,
} from './convert/pm-table-model'
export { runsToInline } from './convert/to-pm-inline'
export { normalizeZoteroFieldParts, altChunkGroups, pmDocToSavePlan } from './convert/save-plan'
export type { SavePlan, ElementRanges } from './convert/save-plan'
export { textboxParaSignature } from './convert/save-patches'
export { pmNodeToGeneratedBlock, inlineToRuns } from './convert/generated-blocks'
export { signatureOfBlock, signatureOfGenerated } from './convert/signatures'

/** minimal ProseMirror JSON shapes */
export interface PmMark {
  type: string
  attrs?: Record<string, unknown>
}
export interface PmNode {
  type: string
  attrs?: Record<string, unknown>
  content?: PmNode[]
  text?: string
  marks?: PmMark[]
}

// ---- Block[] -> ProseMirror doc ----

/** document-level layout switches for the display models built here */
export interface PmDocOptions {
  /** settings.xml compatibilityMode < 15: w:tblInd measures to the cell text, so
   *  the table border sits one left cell margin further out (Word 2013+ measures
   *  to the border) */
  legacyTableIndent?: boolean
  /** rPrDefault size and Latin face: runs inheriting them carry neither */
  defaultRun?: RunDefaults
}

export interface RunDefaults {
  sizeHalfPoints?: number
  font?: string
}

export function pmDocOptions(parsed: {
  compatibilityMode?: number
  docDefaults?: { sizeHalfPoints?: number; asciiFont?: string }
}): PmDocOptions {
  const { sizeHalfPoints, asciiFont } = parsed.docDefaults ?? {}
  return {
    legacyTableIndent: (parsed.compatibilityMode ?? 0) < 15,
    defaultRun: {
      ...(sizeHalfPoints ? { sizeHalfPoints } : {}),
      ...(asciiFont ? { font: asciiFont } : {}),
    },
  }
}

export function blocksToPmDoc(
  blocks: Block[],
  sections?: SectionInfo[],
  options: PmDocOptions = {},
): PmNode {
  const content: PmNode[] = []
  for (const block of blocks) {
    if (block.hidden) continue
    content.push(
      blockToPmNode(
        block,
        sectionRowCapTwips(sections, block.docxIndex),
        sectionWidthBudget(sections, block.docxIndex),
        options,
      ),
    )
  }
  if (content.length === 0) {
    content.push({
      type: 'docParagraph',
      attrs: { docxIndex: null, styleId: null, aiChanged: false },
    })
  }
  return { type: 'doc', content }
}
