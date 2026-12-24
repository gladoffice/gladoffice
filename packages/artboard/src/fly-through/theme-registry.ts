// SPDX-License-Identifier: Apache-2.0
// The strip and road themes the drawing code reads (docs/spec/fly-through.md, 5): the editor
// fills them with every theme (./strip/themes, ./road/themes), an exported runtime only with
// the theme its deck or page uses, from its data, so it carries no other theme.
import type { RoadTheme } from './road/themes'
import type { StripTheme } from './strip/themes'

function registry<T extends { id: string }>() {
  const known = new Map<string, T>()
  return {
    add(list: readonly T[]) {
      for (const theme of list) if (!known.has(theme.id)) known.set(theme.id, theme)
    },
    /** the theme by id; an unknown id is the first */
    of(id: string | undefined): T {
      return known.get(id ?? '') ?? known.values().next().value!
    },
  }
}

export const stripThemes = registry<StripTheme>()
export const roadThemes = registry<RoadTheme>()

/** the themes an exported fly-through's data carries, under the ids it asks them by */
export interface FlyThroughThemes {
  strip?: StripTheme
  road?: RoadTheme
}

export function useThemes(themes: FlyThroughThemes | undefined) {
  if (themes?.strip) stripThemes.add([themes.strip])
  if (themes?.road) roadThemes.add([themes.road])
}
