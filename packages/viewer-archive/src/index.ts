// SPDX-License-Identifier: Apache-2.0
/**
 * The Archive viewer (docs/spec/viewers.md, Archive): zip, 7z, tar, gz and tgz listed as
 * a tree; entries open in their editor or are extracted; Save As ZIP. The shell imports
 * this entry only when such a file opens; each format's reader loads with its first file.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'
import { openArchive } from './viewer.svelte'

/** what the viewer opens, for the shell's routing (docs/spec/viewers.md, Kinds) */
export const EXTENSIONS = ['zip', '7z', 'tar', 'gz', 'tgz']

export function mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle> {
  return mountViewer(container, context, openArchive)
}
