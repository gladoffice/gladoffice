// SPDX-License-Identifier: Apache-2.0
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import type { CityNames } from '../cities'

/**
 * A language's names for the city table, English name → local name (docs/spec/slides-stage.md,
 * City stops), fetched when the Globe stop panel first needs them. English has no table: a
 * city shows its own name, so the English names are not shipped twice.
 */
export const loadCityNames = lazyStrings<CityNames>(
  {},
  import.meta.glob<{ default: CityNames }>(['./*.ts', '!./en.ts', '!./index.ts', '!./*.test.ts']),
).stringsFor
