// SPDX-License-Identifier: Apache-2.0
// The composition at the top of a style page (docs/spec/styles-site.md, Compositions).

export const VARIANTS = [
  'gallery',
  'editorial',
  'poster',
  'contact',
  'panels',
  'specimen',
  'screen',
  'collage',
  'notebook',
  'folio',
] as const
export type Variant = (typeof VARIANTS)[number]

/** taxonomy top level → composition */
const BY_FAMILY: Record<string, Variant> = {
  'art-movements': 'gallery',
  painting: 'gallery',
  'literature-mood': 'editorial',
  printmaking: 'poster',
  photography: 'contact',
  'animation-comics-games': 'panels',
  'graphic-design': 'specimen',
  'architecture-interiors': 'specimen',
  'digital-internet': 'screen',
  'aesthetics-subcultures': 'collage',
  drawing: 'notebook',
  'crafts-folk': 'notebook',
  professions: 'folio',
}

/**
 * A style's composition: its family's, except where the temperament pulls hard against it
 * (a loud, artificial design style reads as a screen; a very quiet painting as a book).
 */
export function variantOf(family: string, temperament: Record<string, number>): Variant {
  const base = BY_FAMILY[family] ?? 'folio'
  const t = (axis: string) => temperament[axis] ?? 0
  if (base === 'specimen' && t('nature') <= -2 && t('era') >= 2) return 'screen'
  if (base === 'gallery' && t('intensity') <= -2 && t('boldness') <= -1) return 'editorial'
  return base
}

/** A loud style (bold, intense or ornate) takes the louder arrangement of its composition. */
export function isLoud(temperament: Record<string, number>, complexity = 3): boolean {
  return (temperament.boldness ?? 0) >= 1 || (temperament.intensity ?? 0) >= 1 || complexity >= 4
}
