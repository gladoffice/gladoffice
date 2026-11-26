// SPDX-License-Identifier: Apache-2.0
import type { CanvasElement } from '../../types'

export function takesHits(el: CanvasElement): boolean {
  return el.type !== 'lightfield' || el.deco !== 'ground'
}
