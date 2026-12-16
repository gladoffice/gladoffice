// SPDX-License-Identifier: Apache-2.0
// Apart from composite.ts so the formats worker (PSD) can read a mask without loading the
// adjustment registry, whose dialogs are Svelte components the worker cannot bundle.

/** a mask's value (0–1) at picture pixel `p`: its grey (luma) times its alpha */
export function maskValue(mask: Uint8ClampedArray, p: number): number {
  const i = p * 4
  return (
    ((0.299 * mask[i]! + 0.587 * mask[i + 1]! + 0.114 * mask[i + 2]!) / 255) * (mask[i + 3]! / 255)
  )
}
