// SPDX-License-Identifier: Apache-2.0
/**
 * The drawing as the agent reads it (docs/spec/viewers.md, CAD drawing › AI): `info`
 * (version, units, extent, entity counts, skipped types, layer count), `layers` (names,
 * colours, entity counts) and `texts` (every TEXT, MTEXT and attribute string with its
 * layer and position). DOM-free: loaded with the first agent call, and the CLI's `cad_read`.
 */
import type { ViewerReader } from '@gladoffice/viewer-kit'
import { hex } from './colors'
import type { Drawing } from './parse'

const round = (n: number) => Math.round(n * 1e6) / 1e6
const PARTS = ['info', 'layers', 'texts']

export function cadReader(drawing: Drawing, name: string): ViewerReader {
  const info = {
    format: 'DXF',
    name,
    version: drawing.version,
    ...(drawing.release ? { release: drawing.release } : {}),
    units: drawing.units,
    extent: drawing.extent?.map(round) ?? null,
    entities: drawing.counts,
    skipped: drawing.skipped,
    layers: drawing.layers.length,
    texts: drawing.labels.length,
  }
  return {
    async info() {
      return { ...info, parts: PARTS }
    },
    async read({ part = 'info' }) {
      switch (part) {
        case 'info':
          return { data: info }
        case 'layers':
          return {
            data: drawing.layers.map((layer) => ({
              name: layer.name,
              color: hex(layer.color),
              visible: layer.visible,
              entities: layer.entities,
            })),
          }
        case 'texts':
          return {
            data: drawing.labels.map((label) => ({
              text: label.lines.join('\n'),
              type: label.source,
              layer: drawing.layers[label.layer]?.name ?? '',
              x: round(label.x),
              y: round(label.y),
            })),
          }
        default:
          throw new Error(`Unknown part "${part}"; the parts are ${PARTS.join(', ')}.`)
      }
    },
  }
}
