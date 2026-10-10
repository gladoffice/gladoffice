// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'

/** Compatible with the temporary parent ribbon's controlled menu state. */
export interface PageRibbonProps {
  editor: Editor
  hasDoc: boolean
  dropdown: string | null
  setDropdown: (update: (previous: string | null) => string | null) => void
}
