// SPDX-License-Identifier: Apache-2.0
/**
 * Font width and variable axes of text (docs/spec/editors.md, Font width and variable
 * axes): `fontStretch` (CSS font-stretch, percent) and `fontVariation` (other axes by
 * tag, CSS font-variation-settings). What reaches a style attribute is checked here.
 */
import type { TextElement } from '../types'

/** the font width range a file may set, percent */
export const STRETCH_MIN = 50
export const STRETCH_MAX = 200

/** axes that have their own fields: weight, width and italic */
const OWN_AXES = new Set(['wght', 'wdth', 'ital'])
const TAG = /^[A-Za-z0-9]{4}$/

/** a font width from a file: a number from 50 to 200 (percent) */
export function isFontStretch(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= STRETCH_MIN && v <= STRETCH_MAX
}

/** A variation map from a file: four-letter tags with finite values, or undefined. */
export function cleanVariation(v: unknown): Record<string, number> | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined
  const out: Record<string, number> = {}
  for (const [tag, value] of Object.entries(v))
    if (TAG.test(tag) && !OWN_AXES.has(tag) && typeof value === 'number' && Number.isFinite(value))
      out[tag] = value
  return Object.keys(out).length ? out : undefined
}

/** `font-variation-settings` of a map, tags in a stable order */
export function variationSettings(variation: Record<string, number>): string {
  return Object.keys(variation)
    .sort()
    .map((tag) => `"${tag}" ${variation[tag]}`)
    .join(',')
}

/** The CSS declarations of a width and axes; nothing for the normal width and no axes. */
export function axesCss(style: Pick<TextElement, 'fontStretch' | 'fontVariation'>): string[] {
  const out: string[] = []
  if (style.fontStretch !== undefined && style.fontStretch !== 100)
    out.push(`font-stretch:${style.fontStretch}%`)
  const variation = cleanVariation(style.fontVariation)
  if (variation) out.push(`font-variation-settings:${variationSettings(variation)}`)
  return out
}
