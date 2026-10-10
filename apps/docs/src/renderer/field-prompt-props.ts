// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'

export interface PromptModalProps {
  title: string
  placeholder?: string
  initial?: string
  multiline?: boolean
  allowEmpty?: boolean
  onSubmit: (value: string) => void
  onClose: () => void
  /** Live permission supplied by the owner of the prompt's operation. */
  canSubmit?: boolean
  /** Stable identity of the open document; changing it invalidates this draft. */
  documentKey?: unknown
  returnFocus?: HTMLElement | null
}

export interface FieldDialogProps {
  instr: string
  onSubmit: (instr: string) => void
  onClose: () => void
  editor?: Editor | null
  canEdit?: boolean
  documentKey?: unknown
  returnFocus?: HTMLElement | null
}
