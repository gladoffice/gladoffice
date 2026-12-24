// SPDX-License-Identifier: Apache-2.0
import type { Diagram } from '@gladoffice/diagram-core'

/** a group without auto layout whose children another model arranges */
export interface GroupArrangement {
  /** a hive, its children the cells of interlocking hexagon rows
   * (utils/honeycomb.ts; docs/spec/auto-layout.md, Honeycomb) */
  honeycomb?: { columns: number; gap: number }
  /** a SmartArt diagram, its children laid out from it (smartart/element.ts;
   * docs/spec/smartart.md) */
  diagram?: Diagram
  /** with `diagram`: the node each child our layout drew stands for (child id → node id, '' for a
   * connector); any other child is the user's own */
  diagramParts?: Record<string, string>
}
