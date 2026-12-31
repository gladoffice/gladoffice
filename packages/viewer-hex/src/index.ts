// SPDX-License-Identifier: Apache-2.0
/**
 * The hex viewer (docs/spec/conversions.md, Unknown files): a dump of a file no editor or
 * viewer opens, whose bytes can be overwritten. The shell imports this entry only when such a file opens.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'
import { openHex } from './viewer.svelte'

export function mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle> {
  return mountViewer(container, context, 'hex', openHex)
}
