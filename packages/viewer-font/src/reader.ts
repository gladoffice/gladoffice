// SPDX-License-Identifier: Apache-2.0
/**
 * The font as the agent reads it (docs/spec/viewers.md, AI): its names and numbers, and
 * the Unicode blocks, scripts and axes it covers. DOM-free; loaded with the first agent call.
 */
import type { ViewerReader } from '@gladoffice/viewer-kit'
import { groupByBlock, scriptsOf } from './blocks'
import type { FontInfo } from './sfnt'

const PARTS = ['info', 'coverage']

/** a collection's face, by its names */
interface FaceName {
  family: string
  style: string
}

export function fontReader(font: FontInfo, format: string, faces?: FaceName[]): ViewerReader {
  const summary = {
    family: font.family,
    style: font.style,
    format,
    outlines: font.cff ? 'CFF' : 'TrueType',
    glyphs: font.glyphCount,
    characters: font.chars.length,
    ...(font.axes.length ? { axes: font.axes.map((axis) => axis.tag) } : {}),
    ...(faces ? { faces } : {}),
  }
  return {
    async info() {
      return { ...summary, parts: PARTS }
    },
    async read({ part = 'info' }) {
      if (part === 'info')
        return {
          data: {
            ...summary,
            version: font.version,
            designer: font.designer,
            license: font.license,
            unitsPerEm: font.unitsPerEm,
          },
        }
      if (part === 'coverage')
        return {
          data: {
            scripts: scriptsOf(font.chars),
            blocks: groupByBlock(font.chars).map(({ block, chars }) => ({
              block: block.name,
              characters: chars.length,
            })),
            axes: font.axes,
          },
        }
      throw new Error(`Unknown part "${part}"; the parts are ${PARTS.join(', ')}.`)
    },
  }
}
