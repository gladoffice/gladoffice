// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import writingGuide from './prompts/guides/writing.md?raw'
import formattingGuide from './prompts/guides/formatting.md?raw'
import layoutGuide from './prompts/guides/layout.md?raw'
import structureGuide from './prompts/guides/structure.md?raw'
import chartsGuide from './prompts/guides/charts.md?raw'
import dataGuide from './prompts/guides/data.md?raw'
import financialFormattingGuide from './prompts/guides/financial-formatting.md?raw'
import dataAttributionGuide from './prompts/guides/data-attribution.md?raw'
import tableGuide from './prompts/guides/table.md?raw'
import pivotGuide from './prompts/guides/pivot.md?raw'
import shapeImageGuide from './prompts/guides/shape-image.md?raw'
import type { GuideTopic } from '@gladoffice/platform/op-catalog'
import { docInfoOpLine } from '@gladoffice/ooxml-repair/doc-info-op'

/**
 * On-demand prompt guides: the base system prompt stays small, the guide tool's
 * description carries this catalog (name + one-line summary), and the model reads
 * the domains it actually needs for the task at hand (the shared `guide {topic}`
 * of every editor, docs/spec/agent-editors.md, Guides and the token budget).
 */

const TEXTS_GUIDE = `{op:"writeTexts", texts:{id: text}, lang}: translate the whole workbook. Read every text with get_workbook_context {texts: 0}, then from its next on. Keep each mark <n>…</n> and <n/> exactly once around the same words. Texts that formulas, filters, lists or PivotTables compare with are not listed and stay.`

interface GuideEntry {
  readonly description: string
  readonly content: string
}

const GUIDE_CATALOG: Readonly<Record<string, GuideEntry>> = {
  writing: {
    description:
      'Content writing: field definitions for setCell, setFormula, setRange, clearCell, clearRange and copyRange (incl. Paste Special values/formulas/formats/transpose), formula rules, share columns and value/unit conventions',
    content: writingGuide,
  },
  formatting: {
    description:
      'Formatting: all formatRange fields (incl. borders), number formats, gallery cell styles (applyCellStyle), workbook theme (setTheme), table style rules (headers/alignment/total rows/financial palette)',
    content: formattingGuide,
  },
  layout: {
    description:
      'Sorting & layout: sortRange semantics, multi-level keys and limits, merge/unmerge, row heights/column widths and autofit, hiding rows/columns, group/outline',
    content: layoutGuide,
  },
  structure: {
    description:
      'Structural changes: row/column insert-delete, insert/delete cells with a shift, sheet add/delete/duplicate/move/hide/tab color, sheet and workbook protection, allow-edit ranges, two-batch discipline, automatic formula reference rewriting and #REF!',
    content: structureGuide,
  },
  charts: {
    description:
      'Charts & shapes: addChart to create charts from data ranges, editChart to edit existing charts, addShape to insert shapes/text boxes',
    content: chartsGuide,
  },
  data: {
    description:
      "Data tools: hyperlinks, AutoFilter, conditional formatting, data validation, defined names, Remove Duplicates, Text to Columns, Subtotal, Goal Seek, calculation mode; the workbook's Info (setDocumentInfo), translating the whole workbook (writeTexts)",
    // the workbook's Info, the shared Office op (docs/spec/document-info.md, Agents)
    content: `${dataGuide.trim()}\n\n## setDocumentInfo\n\n${docInfoOpLine('propose_operations', 'get_workbook_context')}\n\n## writeTexts\n\n${TEXTS_GUIDE}\n`,
  },
  'financial-formatting': {
    description:
      'Financial statement formatting: currency locale locking, red parentheses for negatives, dash for zeros, hierarchy indentation, total rows, GAAP line-item order, accounting palette',
    content: financialFormattingGuide,
  },
  'data-attribution': {
    description:
      'Data source attribution: three tracing methods for filling sheets with external data (search/API/scraping) — Source column / footer rows / dedicated Sources sheet — plus the decision table',
    content: dataAttributionGuide,
  },
  table: {
    description:
      'Structured tables: addTable creates native Table objects (built-in styles/banding/filter). Use addTableRow, deleteTableRow, addTableColumn and deleteTableColumn to edit their rows and columns.',
    content: tableGuide,
  },
  pivot: {
    description:
      'Pivot tables: addPivot creates native PivotTables (real OOXML, recognized and refreshable in Excel), editPivot changes an existing pivot layout, refreshPivot recomputes existing pivot tables, deletePivot deletes one',
    content: pivotGuide,
  },
  'shape-image': {
    description:
      'Shapes & images: addShape shapes/text boxes, SPARKLINE in-cell mini charts, embedded IMAGE/HYPERLINK',
    content: shapeImageGuide,
  },
}

/** The guides as the shared guide tool's topics. */
export const GUIDE_TOPICS: readonly GuideTopic[] = Object.entries(GUIDE_CATALOG).map(
  ([name, entry]) => ({ name, summary: entry.description, text: () => entry.content.trim() }),
)
