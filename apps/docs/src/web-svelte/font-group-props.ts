// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type { Lang } from '@gladoffice/i18n'
import type { RibbonFormatState } from '../renderer/components/ribbon-format-state'

export interface FontGroupProps {
  editor: Editor
  activeEditor?: Editor | null
  fs: Pick<
    RibbonFormatState,
    | 'sub'
    | 'editable'
    | 'fontFamily'
    | 'fontSizePt'
    | 'fontSizeMixed'
    | 'bold'
    | 'italic'
    | 'underline'
    | 'strike'
    | 'vertAlign'
    | 'highlight'
    | 'textColor'
  >
  lang: Lang
  hasDoc?: boolean
  canEdit?: boolean
  readOnly?: boolean
  documentKey?: unknown
  dropdown?: string | null
  setDropdown?: (update: (previous: string | null) => string | null) => void
  /** Owned by the persistent ribbon controller, including when Home is unmounted. */
  stepFontSize: (direction: 1 | -1) => void
  penColor?: string | null
  onPenColorChange?: (color: string | null) => void
  penHighlight?: string
  onPenHighlightChange?: (highlight: string) => void
}
