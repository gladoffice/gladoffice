// SPDX-License-Identifier: Apache-2.0
export const PARALLAX_MIN_RATE: number
export const PARALLAX_STRENGTH: number
export function parallaxMove(o: {
  depth: number | null | undefined
  strength: number
  height: number
  band: { height: number; up: number; down: number }
  pageWidth: number
  inFrame: boolean
}): { travel: number; rate: number }
export function pictureDepth(
  el: { x: number; y: number; width: number; height: number; deco?: string },
  page: { width: number; height: number },
): number
export function parallaxRates(
  page: { elements: readonly unknown[] },
  size: { width: number; height: number },
  o?: { depths?: Map<string, number>; probe?: Set<string> },
): { el: { id: string }; a: unknown; rate: number }[]
