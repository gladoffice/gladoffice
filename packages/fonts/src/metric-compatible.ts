// SPDX-License-Identifier: Apache-2.0
// The fonts whose free stand-ins keep their layout (docs/spec/fonts.md, Exports).

/** A font name → the metric-compatible face that draws it with the same advances. */
const METRIC_COMPATIBLE: readonly [RegExp, string][] = [
  [/^calibri$/i, 'Carlito'],
  [/^cambria$/i, 'Caladea'],
  [/^(?:arial|helvetica)$/i, 'Liberation Sans'],
  [/^(?:times new roman|times)$/i, 'Liberation Serif'],
  [/^(?:courier new|courier)$/i, 'Liberation Mono'],
]

/** The metric-compatible face for `family`, if it has one. */
export function metricCompatible(family: string): string | undefined {
  const name = family.trim()
  return METRIC_COMPATIBLE.find(([pattern]) => pattern.test(name))?.[1]
}
