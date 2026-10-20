// SPDX-License-Identifier: MIT
// Types for picture-measure.mjs (plain JavaScript, run by Node and in the measuring browser).

type Pixels = Uint8Array | Uint8ClampedArray
export type TextSide = 'left' | 'right' | 'top' | 'bottom' | 'center' | 'any' | 'none'
export type Side = 'left' | 'right' | 'top' | 'bottom'

export const MEASURE_SIDE: number
export const MEASURE_VERSION: number
export const TEXT_SIDES: readonly TextSide[]
export function toLab(r: number, g: number, b: number): [number, number, number]
export function paletteOf(rgba: Pixels, k?: number): string[]
export function transparentShare(rgba: Pixels): number
export function isCutout(rgba: Pixels): boolean
export function detailMap(rgba: Pixels, width: number, height: number): Float32Array
export function sideDetail(
  detail: Float32Array,
  width: number,
  height: number,
): Record<Side, { band: number }>
export function textSideOf(rgba: Pixels, width: number, height: number, hint?: string): TextSide
export function subjectSentence(prompt: string | undefined): string | undefined
export function promptTextSide(prompt: string | undefined): Side | undefined
export function measurePixels(
  rgba: Pixels,
  width: number,
  height: number,
  prompt?: string,
): { palette: string[]; textSide: TextSide; cutout: boolean }
