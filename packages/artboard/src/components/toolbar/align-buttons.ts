// SPDX-License-Identifier: Apache-2.0
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
} from 'lucide'
import type { MessageKey } from '../../i18n/en'
import type { AlignOp } from '../../utils/arrange'

export const ALIGN_BUTTONS: { op: AlignOp; label: MessageKey; icon: typeof AlignStartVertical }[] =
  [
    { op: 'left', label: 'Align left', icon: AlignStartVertical },
    { op: 'centerH', label: 'Align center', icon: AlignCenterVertical },
    { op: 'right', label: 'Align right', icon: AlignEndVertical },
    { op: 'top', label: 'Align top', icon: AlignStartHorizontal },
    { op: 'centerV', label: 'Align middle', icon: AlignCenterHorizontal },
    { op: 'bottom', label: 'Align bottom', icon: AlignEndHorizontal },
  ]
