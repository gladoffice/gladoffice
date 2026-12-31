// SPDX-License-Identifier: Apache-2.0

/** A connector end glued to an element: its id and connection site (`connectionSites`). */
export interface ConnectorEnd {
  id: string
  site: number
}

/**
 * PowerPoint's connector: the line runs from the box's top left to its bottom right
 * (flipped: from the other corners), straight, elbow or curved; glued ends follow their
 * elements (utils/connectors.ts).
 */
export interface Connector {
  kind: 'straight' | 'elbow' | 'curved'
  /** an elbow or curve that leaves and arrives vertically (PowerPoint: turned 90°) */
  vertical?: boolean
  /** an elbow's middle segment, as a share of the way from start to end (PowerPoint's adj1);
   * absent: 0.5; below 0 or above 1 it runs round the outside (docs/spec/diagrams.md, Files) */
  bend?: number
  flipH?: boolean
  flipV?: boolean
  start?: ConnectorEnd
  end?: ConnectorEnd
}
