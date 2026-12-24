// SPDX-License-Identifier: Apache-2.0
// PSD's adjustment layers on the page (docs/spec/image-editor.md, Layer model → PSD): ag-psd's
// adjustments read into ours through `AdjustmentDef.psd`, and ours written back; an adjustment
// PSD has none of goes as its result on a pixel layer. Loaded only for such files.
import { ADJUSTMENTS, adjustmentDef, renderOf } from '../adjust/registry'
import { asLayers, type LayerData } from '../codec'
import { overlaid, same } from '../formats/psd-effects'
import { blank, type Pixels } from '../pixels'
import { composite } from './composite'

/** a PSD's adjustment layers as ours, with what they were read from; those we have none for are dropped */
export function fromPsd(layers: readonly LayerData[]): LayerData[] {
  return layers.flatMap(({ psd, ...l }) => {
    if (!psd) return [l]
    const def = ADJUSTMENTS.find((d) => d.psd?.type === psd.type)
    if (!def?.psd) return []
    const values = def.psd.read(psd as Record<string, unknown>)
    return [
      { ...l, adjustment: { id: def.id, values }, psdKept: { ...l.psdKept, adjustment: psd } },
    ]
  })
}

/**
 * The layers for a PSD: adjustment layers as ag-psd has them, and those PSD has none of as
 * their result on a pixel layer (what is under them, adjusted; their mask and opacity kept).
 */
export async function forPsd(
  layers: readonly LayerData[],
  width: number,
  height: number,
): Promise<LayerData[]> {
  if (!layers.some((l) => l.kind === 'adjustment')) return [...layers]
  const results = new Map<number, Pixels>()
  const list = asLayers(layers)
  composite(list, width, height, undefined, (layer, under) => {
    const def = adjustmentDef(layer.adjustment!.id)
    if (!def || def.psd) return
    const out = blank(width, height)
    renderOf(def, layer.adjustment!.values)(under, out)
    results.set(list.indexOf(layer), out)
  })
  return layers.flatMap((l, i) => {
    if (l.kind !== 'adjustment') return [l]
    const pixels = results.get(i)
    if (pixels) {
      // a pixel layer with the adjustment's result (no kind, no adjustment)
      const plain: LayerData = { ...l, pixels }
      delete plain.kind
      delete plain.adjustment
      return [plain]
    }
    const psd = adjustmentDef(l.adjustment?.id ?? '')?.psd
    if (!psd) return []
    type Written = ReturnType<typeof psd.write> & { gradientType?: string; colorStops?: unknown }
    const now: Written = psd.write(l.adjustment!.values)
    const raw = l.psdKept?.adjustment as typeof now | undefined
    if (!raw) return [{ ...l, psd: now }]
    const was: Written = psd.write(psd.read(raw))
    const over = overlaid(raw, was, now) as Written
    // what the editor shows is what is saved: a noise gradient holds no colours to change, and a
    // mixer no longer monochrome has other rows than the file's
    const noise = over.gradientType === 'noise' && !same(was.colorStops, now.colorStops)
    return [{ ...l, psd: !noise && same(psd.write(psd.read(over)), now) ? over : now }]
  })
}
