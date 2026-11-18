// SPDX-License-Identifier: Apache-2.0
import { NEUTRAL_FILTERS, type ImageElement, type ImageFilters } from '../types'
import { keepGrain } from '../textures/grain'

/** The CSS filter of a picture's filters, the neutral ones left out; '' when none. */
export function imageFilterCss(f: ImageFilters, num: (v: number) => string = String): string {
  const parts: string[] = []
  if (f.brightness !== 100) parts.push(`brightness(${num(f.brightness)}%)`)
  if (f.contrast !== 100) parts.push(`contrast(${num(f.contrast)}%)`)
  if (f.saturate !== 100) parts.push(`saturate(${num(f.saturate)}%)`)
  if (f.blur > 0) parts.push(`blur(${num(f.blur)}px)`)
  if (f.grayscale > 0) parts.push(`grayscale(${num(f.grayscale)}%)`)
  if (f.sepia > 0) parts.push(`sepia(${num(f.sepia)}%)`)
  if (f.hueRotate !== 0) parts.push(`hue-rotate(${num(f.hueRotate)}deg)`)
  return parts.join(' ')
}

const FILTER_KEYS = Object.keys(NEUTRAL_FILTERS) as (keyof ImageFilters)[]

/** a picture's filters from a file: each a finite number, else neutral; and its grain */
export function sanitizeFilters(el: ImageElement): void {
  const raw = (el.filters ?? {}) as unknown as Record<string, unknown>
  const clean = { ...NEUTRAL_FILTERS }
  if (typeof raw === 'object')
    for (const k of FILTER_KEYS) {
      const v = raw[k]
      if (typeof v === 'number' && Number.isFinite(v)) clean[k] = v
    }
  el.filters = clean
  keepGrain(el)
}
