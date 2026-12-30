// SPDX-License-Identifier: Apache-2.0
import type { EditorHandle } from '@gladoffice/platform'
export declare function saveWhenUnsaved(editor: {
  host: HTMLElement
  handle: EditorHandle
  /** one undoable edit */
  edit: () => unknown
}): Promise<void>
