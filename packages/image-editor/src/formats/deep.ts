// SPDX-License-Identifier: Apache-2.0
// 16 bits a channel (docs/spec/image-editor.md, 16 bits a channel): the editor's pixels have 8, so
// what a save keeps comes from the opened file's own samples (deep-file.ts), as long as the picture
// is still that file under adjustment layers. This is the side that asks: whether an opened file
// can be read again so, and what the layers above it do. Loaded for such a file only.
import { pngOrientation } from '@gladoffice/ooxml-repair/png'
import { readPng16 } from '@gladoffice/platform/png16'
import { MIXING } from '../adjust/maps'
import { adjustmentDef, type AdjustmentDef } from '../adjust/registry'
import type { PictureDoc } from '../doc'
import { maskValue } from '../layers/mask-value'
import { isAdvanced, type Layer, type Pixels } from '../pixels'
import type { DeepStep } from './deep-file'
import { tiffLayout16 } from './losses'
import { showsAsStored } from './png-info'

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

/** whether an adjustment layer keeps 16 bits: not Threshold and Gradient map, whose results have few levels */
export const keepsDeep = (def: Pick<AdjustmentDef, 'id' | 'tones'>) =>
  !!def.tones || MIXING.has(def.id)

/** a mask's weight a pixel */
function weightsOf({ data }: Pixels): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length >> 2)
  for (let p = 0; p < out.length; p++) out[p] = Math.round(maskValue(data, p) * 255)
  return out
}

/** the layers as steps; those of single channels without a mask in a row are one */
function stepsOf(layers: readonly Layer[]): DeepStep[] {
  const steps: DeepStep[] = []
  for (const { adjustment, mask, opacity } of layers) {
    const { id, values } = adjustment!
    const weights = mask?.visible ? weightsOf(mask.pixels) : undefined
    const tones = adjustmentDef(id)!.tones?.(values)
    if (!tones) {
      steps.push({ id, values, opacity, weights })
      continue
    }
    const last = steps.at(-1)
    const under = !weights && last && 'tables' in last && !last.weights ? last.tables : undefined
    if (under) steps.pop()
    const tables = [0, 1, 2].map((c) =>
      Float64Array.from({ length: 65536 }, (_, i) => {
        const v = under ? under[c]![i]! : i / 257
        const to = tones.reduce((x, step) => Math.min(255, Math.max(0, step[c]!(x))), v)
        return v + (to - v) * opacity
      }),
    )
    steps.push({ tables, weights })
  }
  return steps
}

/**
 * what the layers above the opened picture make of its samples, made when called, or none where a
 * save has 8 bits: its pixels changed, or anything lies above them but adjustments that keep 16
 */
export function deepSteps(
  doc: Pick<PictureDoc, 'layers' | 'deep' | 'moved'>,
): (() => DeepStep[]) | undefined {
  const [base, ...above] = doc.layers as readonly Layer[]
  // turned or flipped, a picture of few levels can have the same 8-bit pixels and not the same samples
  if (doc.moved) return undefined
  if (!doc.deep || !base?.visible || base.opacity < 1 || base.text || base.outside) return undefined
  if (isAdvanced([base])) return undefined
  if (above.some((l) => l.parent !== undefined || l.kind === 'group')) return undefined
  const shown = above.filter((l) => l.visible)
  for (const { adjustment, blend } of shown) {
    const def = adjustment && adjustmentDef(adjustment.id)
    if (!def || !keepsDeep(def) || (blend && blend !== 'normal')) return undefined
  }
  if (printOf(base.pixels) !== doc.deep) return undefined
  return () => stepsOf(shown)
}
