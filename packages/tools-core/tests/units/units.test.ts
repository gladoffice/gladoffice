// SPDX-License-Identifier: Apache-2.0
import { LANGS } from '@gladoffice/i18n'
import { expect, test } from 'vitest'
import { exact, writeNumber } from '../../src/calc'
import {
  belowAbsoluteZero,
  convert,
  isUnit,
  kindOf,
  unitIds,
  unitKinds,
  unitName,
  unitsOf,
  type UnitId,
} from '../../src/units'

const to = (value: string | number, from: UnitId, target: UnitId) => {
  const result = convert(exact(value), from, target)
  return result && writeNumber(result, 'en', { grouped: false })
}

test.each<[string | number, UnitId, UnitId, string]>([
  [1, 'inch', 'centimeter', '2.54'],
  [1, 'foot', 'meter', '0.3048'],
  [1, 'yard', 'meter', '0.9144'],
  [1, 'mile', 'meter', '1609.344'],
  [1, 'mile', 'foot', '5280'],
  [1, 'nautical-mile', 'meter', '1852'],
  [1, 'pound', 'kilogram', '0.45359237'],
  [1, 'ounce', 'gram', '28.349523125'],
  [1, 'stone', 'kilogram', '6.35029318'],
  [1, 'us-ton', 'kilogram', '907.18474'],
  [1, 'uk-ton', 'kilogram', '1016.0469088'],
  [1, 'square-foot', 'square-meter', '0.09290304'],
  [1, 'acre', 'square-meter', '4046.8564224'],
  [1, 'square-mile', 'acre', '640'],
  [1, 'hectare', 'square-meter', '10000'],
  [1, 'cubic-inch', 'milliliter', '16.387064'],
  [1, 'cubic-foot', 'liter', '28.316846592'],
  [1, 'us-gallon', 'liter', '3.785411784'],
  [1, 'us-cup', 'us-tablespoon', '16'],
  [1, 'us-tablespoon', 'us-teaspoon', '3'],
  [1, 'us-gallon', 'us-pint', '8'],
  [1, 'uk-gallon', 'liter', '4.54609'],
  [1, 'uk-pint', 'uk-fluid-ounce', '20'],
  [1, 'cubic-meter', 'liter', '1000'],
  ['3.6', 'kilometer-per-hour', 'meter-per-second', '1'],
  [1, 'knot', 'kilometer-per-hour', '1.852'],
  [1, 'mile-per-hour', 'meter-per-second', '0.44704'],
  [1, 'byte', 'bit', '8'],
  [1, 'megabyte', 'kilobyte', '1000'],
  [1, 'mebibyte', 'kibibyte', '1024'],
  [1, 'gibibyte', 'byte', '1073741824'],
  [1, 'pebibyte', 'byte', '1125899906842624'],
  [100, 'megabit', 'megabyte', '12.5'],
  [100, 'celsius', 'fahrenheit', '212'],
  [0, 'celsius', 'fahrenheit', '32'],
  [37, 'celsius', 'fahrenheit', '98.6'],
  [-40, 'fahrenheit', 'celsius', '-40'],
  [0, 'kelvin', 'celsius', '-273.15'],
  [0, 'kelvin', 'fahrenheit', '-459.67'],
])('%s %s in %s is %s', (value, from, target, expected) =>
  expect(to(value, from, target)).toBe(expected),
)

test('there and back gives the same number, for every pair of a kind', () => {
  for (const kind of unitKinds)
    for (const from of unitsOf(kind))
      for (const target of unitsOf(kind)) {
        const there = convert(exact('21.5'), from, target)!
        expect(writeNumber(convert(there, target, from)!, 'en'), `${from} ${target}`).toBe('21.5')
      }
})

test('units of different kinds have no conversion', () => {
  expect(to(1, 'meter', 'kilogram')).toBeNull()
  expect(to(1, 'celsius', 'byte')).toBeNull()
})

test('a temperature below absolute zero is known', () => {
  expect(belowAbsoluteZero(exact('-273.15'), 'celsius')).toBe(false)
  expect(belowAbsoluteZero(exact('-273.16'), 'celsius')).toBe(true)
  expect(belowAbsoluteZero(exact('-459.67'), 'fahrenheit')).toBe(false)
  expect(belowAbsoluteZero(exact(-1), 'kelvin')).toBe(true)
  expect(belowAbsoluteZero(exact(-500), 'meter')).toBe(false)
})

test('every kind has units, and only known ids are units', () => {
  for (const kind of unitKinds) expect(unitsOf(kind).length).toBeGreaterThan(2)
  expect(unitIds.every((id) => unitsOf(kindOf(id)).includes(id))).toBe(true)
  for (const id of ['smoot', 'toString', '', null, undefined]) expect(isUnit(id)).toBe(false)
})

test('Intl names its units in every language, and no others', () => {
  for (const lang of LANGS)
    for (const id of ['kilometer', 'foot', 'celsius', 'kilometer-per-hour', 'terabyte'] as const)
      expect(unitName(id, lang), `${lang} ${id}`).toMatch(/\p{L}/u)
  expect(unitName('kilometer', 'fr')).toBe('kilomètre')
  expect(unitName('kilometer-per-hour', 'ja')).toBe('時速キロメートル')
  expect(unitName('foot', 'ru', 'short')).toBe('фт')
  expect(unitName('kibibyte', 'en')).toBeUndefined()
})
