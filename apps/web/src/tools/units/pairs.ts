// SPDX-License-Identifier: Apache-2.0
// The two units shown for each kind: of the address, else the last ones used here, else usual ones.
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import { isUnit, kindOf, type UnitId, type UnitKind } from '@gladoffice/tools-core/units'

export type Pair = [from: UnitId, to: UnitId]
type Pairs = Record<UnitKind, Pair>

const KEY = 'gladoffice.tools.units'
const USUAL: Pairs = {
  length: ['mile', 'kilometer'],
  weight: ['pound', 'kilogram'],
  temperature: ['fahrenheit', 'celsius'],
  area: ['square-foot', 'square-meter'],
  volume: ['us-gallon', 'liter'],
  speed: ['mile-per-hour', 'kilometer-per-hour'],
  data: ['gigabyte', 'gibibyte'],
}

const pair = (from?: string | null, to?: string | null): Pair | null =>
  isUnit(from) && isUnit(to) && kindOf(from) === kindOf(to) ? [from, to] : null

export function readPairs(query: URLSearchParams): { kind: UnitKind; pairs: Pairs } {
  const pairs = { ...USUAL }
  let kind: UnitKind = 'length'
  const use = (each: Pair | null) => {
    if (!each) return
    kind = kindOf(each[0])
    pairs[kind] = each
  }
  // `from:to` each, the one used last at the end
  for (const each of readLocalPref(KEY)?.split(' ') ?? []) {
    const [from, to] = each.split(':')
    use(pair(from, to))
  }
  use(pair(query.get('from'), query.get('to')))
  return { kind, pairs }
}

export function keepPairs(kind: UnitKind, pairs: Pairs): void {
  const last = pairs[kind]
  const others = Object.values(pairs).filter((each) => each !== last)
  writeLocalPref(KEY, [...others, last].map((each) => each.join(':')).join(' '))
}
