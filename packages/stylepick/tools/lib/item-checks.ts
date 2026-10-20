// SPDX-License-Identifier: Apache-2.0
/** One value checker per item library; each library's task adds its own. */
import { COLOUR_ROLES, type Item } from '../../src/items/types'
import type { ValueCheck } from './items'

const HEX = /^#[0-9A-Fa-f]{6}$/

export const checkColour: ValueCheck = (values, err) => {
  const v = values as Record<string, Record<string, unknown> | undefined>
  for (const set of ['light', 'dark'])
    for (const role of COLOUR_ROLES)
      if (typeof v?.[set]?.[role] !== 'string' || !HEX.test(v[set]![role] as string))
        err(`${set}.${role} is not a hex colour`)
}

export const VALUE_CHECKS: Partial<Record<Item, ValueCheck>> = { colour: checkColour }

/** Languages option names must have; raised to the interface languages with step 2 task 12. */
export const ITEM_NAME_LANGS: readonly string[] = ['en', 'zh']
