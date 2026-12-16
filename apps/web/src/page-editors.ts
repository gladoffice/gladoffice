// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'
import { FEATURE_3D, FEATURE_SVG } from '@gladoffice/platform/features'
import type { EditorModule } from './lib/workspace.svelte'

/**
 * The editor frame's page. Under a service worker it names this shell's entry script, so a
 * window still on the previous release after another window took an update gets that
 * release's editor, not one that speaks to a newer shell (architecture.md, Service worker).
 */
export function editorPageUrl(): string {
  const url = new URL('editor.html', document.baseURI)
  const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src
  const worker = navigator.serviceWorker?.controller
  // the mobile app's worker (sw.js?sites) leaves its own pages to the app
  if (entry && worker && !new URL(worker.scriptURL).searchParams.has('sites'))
    url.searchParams.set('shell', new URL(entry).pathname)
  return url.href
}

/**
 * Svelte editors that mount directly in the shell page. Every other kind runs
 * as an island in its own iframe (editor.html). Each loader is a lazy chunk.
 */
export const pageEditors: Partial<Record<EditorKind, () => Promise<EditorModule>>> = {
  code: () => import('@gladoffice/code'),
  music: () => import('@gladoffice/music'),
  image: () => import('@gladoffice/image-editor/shell'),
  // the SVG editor only when SVG is on (docs/spec/svg-editor.md, Feature switch)
  ...(FEATURE_SVG ? { svg: () => import('@gladoffice/svg') } : {}),
  audio: () => import('@gladoffice/audio'),
  // the 3D editor only when 3D is on, so an off build never references its chunk
  // (docs/spec/scene3d.md, Feature switch)
  ...(FEATURE_3D ? { scene3d: () => import('@gladoffice/scene3d') } : {}),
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
