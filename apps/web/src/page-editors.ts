// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'
import type { EditorModule } from './lib/workspace.svelte'

/**
 * Svelte editors that mount directly in the shell page. Every other kind runs
 * as an island in its own iframe (editor.html). Each loader is a lazy chunk.
 */
export const pageEditors: Partial<Record<EditorKind, () => Promise<EditorModule>>> = {
  code: () => import('../../code/src/index.ts'),
  music: () => import('../../music/src/index.ts'),
  picture: () => import('@gladoffice/picture-editor/shell'),
}
