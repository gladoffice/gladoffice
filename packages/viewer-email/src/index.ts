// SPDX-License-Identifier: Apache-2.0
/**
 * The Email viewer (docs/spec/viewers.md, Email): eml and msg files with their headers,
 * body and attachments, in the shared viewer frame. The shell imports this module only
 * when such a file opens.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'
import { openEmail } from './viewer.svelte'

/** the extensions this viewer opens */
export const EXTENSIONS = ['eml', 'msg']

export function mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle> {
  return mountViewer(container, context, 'email', openEmail)
}
