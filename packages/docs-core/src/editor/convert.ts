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
export {
  normalizeZoteroFieldParts,
  altChunkGroups,
  pmDocToSavePlan,
  pmDocToSavePlanInSteps,
} from './convert/save-plan'
export type { SavePlan, ElementRanges } from './convert/save-plan'
export { textboxParaSignature } from './convert/typed-in-place'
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
  /** paragraph styles' run properties (basedOn resolved) by styleId, for runs inheriting them */
  paraStyles?: ReadonlyMap<string, StyleRun>
}

/** the run properties a paragraph style hands its runs */
export interface StyleRun {
  sizeHalfPoints?: number
  font?: string
  fontAscii?: string
  bold?: boolean
  italic?: boolean
}

export function pmDocOptions(parsed: {
  compatibilityMode?: number
  docDefaults?: { sizeHalfPoints?: number; asciiFont?: string }
  styles?: ReadonlyMap<string, { type: string; display?: StyleRun }>
}): PmDocOptions {
  const { sizeHalfPoints, asciiFont } = parsed.docDefaults ?? {}
  const paraStyles = new Map<string, StyleRun>()
  for (const [id, style] of parsed.styles ?? []) {
    if (style.type === 'paragraph' && style.display) paraStyles.set(id, style.display)
  }
  return {
    legacyTableIndent: (parsed.compatibilityMode ?? 0) < 15,
    defaultRun: {
      ...(sizeHalfPoints ? { sizeHalfPoints } : {}),
      ...(asciiFont ? { font: asciiFont } : {}),
      ...(paraStyles.size ? { paraStyles } : {}),
    },
  }
}

/**
 * A document converted on demand: `nodes(from, to)` builds only the top-level nodes in
 * that range, so a large document's tail converts chunk by chunk while it streams in
 * (phased-content.ts) instead of all at once before the first paint.
 */
export interface PmDocSource {
  /** top-level node count */
  size: number
  nodes(from: number, to: number): PmNode[]
  /** the whole document (blocksToPmDoc) */
  doc(): PmNode
}

const emptyDocParagraph = (): PmNode => ({
  type: 'docParagraph',
  attrs: { docxIndex: null, styleId: null, aiChanged: false },
})

export function pmDocSource(
  blocks: Block[],
  sections?: SectionInfo[],
  options: PmDocOptions = {},
): PmDocSource {
  const visible = blocks.filter((block) => !block.hidden)
  const nodes = (from: number, to: number) =>
    visible
      .slice(from, to)
      .map((block) =>
        blockToPmNode(
          block,
          sectionRowCapTwips(sections, block.docxIndex),
          sectionWidthBudget(sections, block.docxIndex),
          options,
        ),
      )
  return {
    size: visible.length,
    nodes,
    doc: () => {
      const content = nodes(0, visible.length)
      if (content.length === 0) content.push(emptyDocParagraph())
      return { type: 'doc', content }
    },
  }
}

export function blocksToPmDoc(
  blocks: Block[],
  sections?: SectionInfo[],
  options: PmDocOptions = {},
): PmNode {
  return pmDocSource(blocks, sections, options).doc()
}
