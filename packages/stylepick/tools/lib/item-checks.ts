// SPDX-License-Identifier: Apache-2.0
/** One value checker per item library; each library's task adds its own. */
import type { Item } from '../../src/items/types'
import type { ValueCheck } from './items'

export const VALUE_CHECKS: Partial<Record<Item, ValueCheck>> = {}

/** Languages option names must have; raised to the interface languages with step 2 task 12. */
export const ITEM_NAME_LANGS: readonly string[] = ['en', 'zh']
