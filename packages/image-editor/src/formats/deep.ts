// SPDX-License-Identifier: Apache-2.0
// 16 bits a channel (docs/spec/image-editor.md, 16 bits a channel): the editor's pixels have 8, so
// what a save keeps comes from the opened file's own samples (deep-file.ts), as long as the picture
// is still that file under adjustments of single channels. This is the side that asks: whether an
// opened file can be read again so, and what the layers above it do. Loaded for such a file only.
import { pngOrientation } from '@gladoffice/ooxml-repair/png'
import { readPng16 } from '@gladoffice/platform/png16'
import { adjustmentDef } from '../adjust/registry'
import type { PictureDoc } from '../doc'
import { isAdvanced, type Layer, type Pixels } from '../pixels'
import { tiffLayout16 } from './losses'
import { showsAsStored } from './png-info'

/** a table a channel: what each 16-bit sample becomes */
export type Tables16 = [Uint16Array, Uint16Array, Uint16Array]

/** a number that tells two pictures apart: any change of a pixel changes it */
function printOf({ width, height, data }: Pixels): string {
  const words = new Uint32Array(data.buffer, data.byteOffset, data.length >> 2)
  let a = 1
  let b = 2
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!
    a = Math.imul(((a << 5) | (a >>> 27)) ^ w, 0x9e3779b1)
    b = Math.imul(((b << 11) | (b >>> 21)) ^ w, 0x85ebca77)
  }
  return `${width} ${height} ${a} ${b}`
}

/**
 * `PictureDoc.deep` for the pixels just opened from `file`: their print, or none where the file's
 * samples cannot stand in for them. `stored`: PNG samples were taken as they are (the command
 * line); a browser converts those of another colour space
 */
export function deepPrint(file: Uint8Array, pixels: Pixels, stored = false): string | undefined {
  const readable =
    file[0] === 0x89
      ? readPng16(file) && pngOrientation(file) === 1 && (stored || showsAsStored(file))
      : tiffLayout16(file)
  return readable ? printOf(pixels) : undefined
}

/**
 * what the layers above the opened picture make of its samples, or none where a save has 8 bits:
 * its pixels changed, or anything lies above them but adjustments of single channels
 */
export function deepTables(
  doc: Pick<PictureDoc, 'layers' | 'deep' | 'moved'>,
): Tables16 | undefined {
  const [base, ...above] = doc.layers as readonly Layer[]
  // turned or flipped, a picture of few levels can have the same 8-bit pixels and not the same samples
  if (doc.moved) return undefined
  if (!doc.deep || !base?.visible || base.opacity < 1 || base.text || base.outside) return undefined
  if (isAdvanced([base])) return undefined
  const tables = [0, 1, 2].map(() => Float64Array.from({ length: 65536 }, (_, v) => v / 257))
  for (const layer of above) {
    if (layer.parent !== undefined || layer.kind === 'group') return undefined
    if (!layer.visible) continue
    const { adjustment, mask, blend, opacity } = layer
    const steps = adjustment && adjustmentDef(adjustment.id)?.tones?.(adjustment.values)
    if (!steps || mask || (blend && blend !== 'normal')) return undefined
    tables.forEach((table, c) => {
      for (let i = 0; i < table.length; i++) {
        const v = table[i]!
        const to = steps.reduce((x, step) => Math.min(255, Math.max(0, step[c]!(x))), v)
        table[i] = v + (to - v) * opacity
      }
    })
  }
  if (printOf(base.pixels) !== doc.deep) return undefined
  return tables.map((table) => Uint16Array.from(table, (v) => Math.round(v * 257))) as Tables16
}
