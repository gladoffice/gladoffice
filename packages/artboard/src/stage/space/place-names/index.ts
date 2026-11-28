// SPDX-License-Identifier: Apache-2.0
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import type { CityNames } from '../cities'

/**
 * A language's names for the globe's places (stage/space/places.ts), English name → local
 * name (docs/spec/slides-stage.md, Places on the globe), fetched when the Globe stop panel
 * first needs them. English has no table: a place shows its own name.
 */
export const loadPlaceNames = lazyStrings<CityNames>(
  {},
  import.meta.glob<{ default: CityNames }>(['./*.ts', '!./en.ts', '!./index.ts', '!./*.test.ts']),
).stringsFor
