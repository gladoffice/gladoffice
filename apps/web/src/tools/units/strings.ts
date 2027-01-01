// SPDX-License-Identifier: Apache-2.0
import type { Params } from '@gladoffice/i18n'
import { symbolOf, unitName, type UnitId } from '@gladoffice/tools-core/units'
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { currentLang } from '../../i18n/runtime.svelte'
import { en } from './locales/en'

type UnitsKey = keyof typeof en

const strings = reactiveStrings<Record<UnitsKey, string>>(
  en,
  import.meta.glob<{ default: Record<UnitsKey, string> }>(['./locales/*.ts', '!./locales/en.ts']),
)

export const t = (key: UnitsKey, params?: Params): string =>
  strings.text(currentLang(), key, params)

/** A unit's name, the browser's or else ours, and its symbol: `mile (mi)`. */
export function unitLabel(id: UnitId): string {
  const key = `unit_${id}`
  const symbol = unitName(id, currentLang(), 'short') ?? symbolOf(id)
  const name = unitName(id, currentLang()) ?? (key in en ? t(key as UnitsKey) : symbol)
  return name === symbol ? name : `${name} (${symbol})`
}
