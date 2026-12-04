// SPDX-License-Identifier: Apache-2.0
/**
 * The layout of `document.json` and each page file (docs/spec/editors/design.md, The .glad
 * file, Layout): one text for one value, made for git's line diffs and merges, through the shared
 * `formatJsonLines`. Keys in a fixed order, a small object or list on one line (120 columns),
 * and the document, each page and every list of pages or elements always one per line, so
 * adding an element adds lines and changing one changes only its own. The contents of
 * `extensions` and `info` keep their own key order. LF line ends and a final newline.
 */
import { formatJsonLines, type JsonLinesLayout } from '@gladoffice/platform/json-lines'

import { isOpaque } from './glad-unknown'

const LAYOUT: JsonLinesLayout = {
  head: ['format', 'schema', 'id', 'type', 'kind', 'name', 'x', 'y', 'width', 'height'],
  tail: ['app', 'extensions', 'masters', 'page', 'pages', 'elements', 'children'],
  spread: ['masters', 'page', 'pages', 'elements', 'children'],
  items: ['pages'],
  // `info` in the order of docs/format/glad.md, Info (cleanDocInfo writes it so)
  keep: ['extensions', 'info'],
  keepObject: isOpaque,
  width: 120,
}

/** `document.json`'s text for a document (already without its defaults). */
export function formatGladJson(doc: unknown): string {
  return `${formatJsonLines(doc, LAYOUT)}\n`
}
