// SPDX-License-Identifier: Apache-2.0
// What a visual style keeps on a shape and on the document's design record
// (docs/spec/stylepick.md 5.8.5 and 5.8.8; types.ts uses them).
import type { InteractionStates } from './types-motion'

export interface PlateMarks {
  /** a button's or badge's plate: the template's own corners (stylepick.md 5.8.5) */
  plateCorners?: { shapeId: 'rect' | 'rounded-rect' | 'pill'; adj?: number }
}

/** the items a whole style writes besides the design items (stylepick.md 5.9) */
export const DECOR_ITEMS = ['texture', 'ornaments'] as const

export interface PageDecor {
  /**
   * the texture and ornaments options the last whole style wrote on this page (option ids; no
   * texture when the user set the page's own), which a design item change keeps, so the style
   * check finds a set kept from an earlier style (agent-editors.md, Design critic)
   */
  decor?: Partial<Record<(typeof DECOR_ITEMS)[number], string>>
}

export interface DesignStates {
  /** a web export's hover and press in the motion's and shapes' numbers (stylepick.md 5.8.8) */
  states?: InteractionStates
}
