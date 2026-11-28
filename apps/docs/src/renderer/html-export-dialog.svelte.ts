// SPDX-License-Identifier: Apache-2.0
/**
 * File › Export › HTML asks How much of each font (docs/spec/font-embedding.md, 7): the
 * request the dialog answers, and the choice, kept for the document this session (one
 * Docs per page). Used slices until the user picks another.
 */
import type { FontEmbedScope } from '@gladoffice/platform/font-embed'

export interface HtmlExportRequest {
  /** writes the export with the chosen scope */
  run(scope: FontEmbedScope): void
}

export const htmlExportDialog = $state<{
  request: HtmlExportRequest | null
  scope: FontEmbedScope
}>({ request: null, scope: 'slices' })
