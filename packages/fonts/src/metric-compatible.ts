// SPDX-License-Identifier: Apache-2.0
// The fonts whose free stand-ins keep their layout (docs/spec/fonts.md, Exports), and
// which every font picker lists (docs/spec/fonts.md, Two groups).

/** Each metric-compatible face, with the Office names it draws: the listed one, then aliases. */
const METRIC_COMPATIBLE: readonly [face: string, names: readonly string[]][] = [
  ['Carlito', ['Calibri']],
  ['Caladea', ['Cambria']],
  ['Liberation Sans', ['Arial', 'Helvetica']],
  ['Liberation Serif', ['Times New Roman', 'Times']],
  ['Liberation Mono', ['Courier New', 'Courier']],
]

/**
 * Weight-named cuts the editors draw in the same face as their family, at the regular
 * weight (owner decision, 2026-11-29, docs/spec/fonts.md, Font substitution notice):
 * Calibri Light in Carlito. They count as metric-compatible, but are no Office family rows.
 */
const WEIGHT_CUTS: readonly [face: string, names: readonly string[]][] = [
  ['Carlito', ['Calibri Light']],
]

const BY_NAME = new Map(
  [...METRIC_COMPATIBLE, ...WEIGHT_CUTS].flatMap(([face, names]) =>
    names.map((name) => [name.toLowerCase(), face]),
  ),
)

/** The metric-compatible face for `family`, if it has one. */
export function metricCompatible(family: string): string | undefined {
  return BY_NAME.get(family.trim().toLowerCase())
}

/** The Office names, in the picker's order: each face's listed name, then its aliases. */
export const OFFICE_FAMILIES: readonly { name: string; face: string; alias: boolean }[] =
  METRIC_COMPATIBLE.flatMap(([face, names]) =>
    names.map((name, i) => ({ name, face, alias: i > 0 })),
  )

/** The metric-compatible faces themselves (never offered as families of their own). */
export const METRIC_FACES: ReadonlySet<string> = new Set(
  METRIC_COMPATIBLE.map(([face]) => face.toLowerCase()),
)
