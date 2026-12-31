// SPDX-License-Identifier: Apache-2.0
/**
 * The Docs `render` tool's definition (docs/spec/docs-shared-agent.md, Render), which the
 * catalog lists at once; the drawing (`./render`) loads with the first call.
 */
import { renderTool, rulersOnRequest } from '@gladoffice/platform/agent-render-tool'

/** The page preview's switch (the View menu's Page preview). */
export interface DocsPagePreview {
  readonly shown: boolean
  show(shown: boolean): void
}

export const DOCS_RENDER = renderTool(
  'Picture of document pages as laid out for print and PDF (paper size, margins, headers and footers, page breaks). pages lists one-based page numbers, up to 4 (default: the first page in view of the page preview, else page 1).',
  {
    pages: {
      type: 'array',
      items: { type: 'integer', minimum: 1 },
      minItems: 1,
      maxItems: 4,
      uniqueItems: true,
      description: 'One-based page numbers (default: the page in view)',
    },
    ...rulersOnRequest('rulers in points from the page corner'),
  },
)
