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
  svg: () => import('@gladoffice/svg'),
  audio: () => import('@gladoffice/audio'),
  scene3d: () => import('@gladoffice/scene3d'),
  // the viewers (docs/spec/viewers.md, Kinds)
  ebook: () => import('@gladoffice/ebook'),
  archive: () => import('@gladoffice/viewer-archive'),
  font: () => import('@gladoffice/viewer-font'),
  email: () => import('@gladoffice/viewer-email'),
  calendar: () => import('@gladoffice/viewer-calendar'),
  notebook: () => import('@gladoffice/viewer-notebook'),
  video: () => import('@gladoffice/viewer-video'),
  model: () => import('@gladoffice/viewer-model'),
  paged: () => import('@gladoffice/viewer-paged'),
  cad: () => import('@gladoffice/viewer-cad'),
  // a file nothing else opens (docs/spec/conversions.md, Unknown files)
  hex: () => import('@gladoffice/viewer-hex'),
}
