// SPDX-License-Identifier: Apache-2.0
/**
 * The Font viewer (docs/spec/viewers.md, Font): TrueType, OpenType, WOFF and WOFF2 with
 * their info, a sample and every glyph; Save As TTF (OTF for CFF outlines) and WOFF2. The
 * shell imports this entry only when a font opens; the WOFF2 decoder and writer load on use.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'
import { openFont } from './viewer.svelte'

/** what the viewer opens, for the shell's routing (docs/spec/viewers.md, Kinds) */
export const EXTENSIONS = ['ttf', 'otf', 'woff', 'woff2']

export function mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle> {
  return mountViewer(container, context, openFont)
}
