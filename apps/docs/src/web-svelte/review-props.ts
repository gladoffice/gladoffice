// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Lang } from '@gladoffice/i18n'
import type { ReviewControlsProps } from '../renderer/ribbon-props'

export const AI_REWRITE_ACK_KEY = 'gladoffice.docs.aiRewriteAcknowledged'

export interface ReviewProps extends ReviewControlsProps {
  editor: Editor
  lang: Lang
  hasDoc: boolean
  dropdown: string | null
  setDropdown: (updater: (previous: string | null) => string | null) => void
  aiAvailable?: boolean
  readOnly?: boolean
}
