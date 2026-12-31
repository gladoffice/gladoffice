// SPDX-License-Identifier: Apache-2.0
// What the opening and a save read of a SmartArt block; its editing (smartart.ts) and the layout
// engine load on use (docs/spec/smartart.md, Editing in Docs).
import type { Diagram } from '@gladoffice/diagram-core'
import type { DiagramDisplay } from '@gladoffice/docx-engine'

/** a new diagram's box in px: the width of a page's text column at 6.5 in, 3:2 */
export const SMARTART_BOX: { readonly w: number; readonly h: number } = { w: 624, h: 360 }

/** the outline a block shows: ours, or one read from Word's data part */
export const diagramOfAttrs = (attrs: Record<string, unknown>): Diagram | null =>
  (attrs.genDiagram as Diagram | null) ??
  (attrs.diagramDisplay as DiagramDisplay | null)?.diagram ??
  null
