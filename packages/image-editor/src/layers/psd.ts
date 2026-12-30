// SPDX-License-Identifier: Apache-2.0
// PSD's adjustment layers on the page (docs/spec/image-editor.md, Layer model → PSD): ag-psd's
// adjustments read into ours through `AdjustmentDef.psd`, and ours written back. Loaded only
// for such files.
import { ADJUSTMENTS, adjustmentDef } from '../adjust/registry'
import type { LayerData } from '../codec'
import { overlaid, same } from '../formats/psd-effects'

/** a PSD's adjustment layers as ours, with what they were read from; those we have none for are dropped */
export function fromPsd(layers: readonly LayerData[]): LayerData[] {
  return layers.flatMap(({ psd, ...l }) => {
    // a recovery copy's own adjustment stays the one it was
    if (!psd || l.adjustment) return [l]
    const raw = psd as Record<string, unknown>
    const reads = ADJUSTMENTS.filter((d) => d.psd.read && d.psd.type === psd.type)
    const def = reads.find((d) => d.psd.takes?.(raw)) ?? reads.find((d) => !d.psd.takes)
    if (!def) return []
    const values = def.psd.read!(raw)
    return [
      { ...l, adjustment: { id: def.id, values }, psdKept: { ...l.psdKept, adjustment: psd } },
    ]
  })
}

/** The layers for a PSD: adjustment layers as ag-psd has them. */
export function forPsd(layers: readonly LayerData[]): LayerData[] {
  return layers.flatMap((l) => {
    if (l.kind !== 'adjustment') return [l]
    const psd = adjustmentDef(l.adjustment?.id ?? '')?.psd
    if (!psd) return []
    type Written = ReturnType<typeof psd.write> & { gradientType?: string; colorStops?: unknown }
    const now: Written = psd.write(l.adjustment!.values)
    const raw = l.psdKept?.adjustment as typeof now | undefined
    if (!raw || !psd.read) return [{ ...l, psd: now }]
    const was: Written = psd.write(psd.read(raw))
    const over = overlaid(raw, was, now) as Written
    // what the editor shows is what is saved: a noise gradient holds no colours to change, and a
    // mixer no longer monochrome has other rows than the file's
    const noise = over.gradientType === 'noise' && !same(was.colorStops, now.colorStops)
    return [{ ...l, psd: !noise && same(psd.write(psd.read(over)), now) ? over : now }]
  })
}
