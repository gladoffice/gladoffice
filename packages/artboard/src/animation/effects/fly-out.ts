// SPDX-License-Identifier: Apache-2.0
// Fly out to a side (docs/spec/editors.md, Emphasis and exit animations): 120 px down or
// up, 160 px sideways, fading.
import { exitTo } from './exit-to'

const flyOut = (id: string, x: number, y: number, direction: 'left' | 'right' | 'top' | 'bottom') =>
  exitTo(id, { opacity: 0, x, y }, { effect: 'flyOut', direction })

export const flyOutDown = flyOut('fly-out-down', 0, 120, 'bottom')
export const flyOutUp = flyOut('fly-out-up', 0, -120, 'top')
export const flyOutLeft = flyOut('fly-out-left', -160, 0, 'left')
export const flyOutRight = flyOut('fly-out-right', 160, 0, 'right')
