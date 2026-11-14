// SPDX-License-Identifier: Apache-2.0
import type { ImageFilters } from '../types'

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
