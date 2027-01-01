// SPDX-License-Identifier: Apache-2.0
// Units and what one is in another (docs/spec/tools.md, Units). Every factor is the definition
// itself, as an exact fraction, so nothing is rounded before a result is written.
import {
  add,
  divide,
  exact,
  isNegative,
  multiply,
  raise,
  subtract,
  type Exact,
} from '../calc/exact'

/** The kinds in the order the page lists them. */
export const unitKinds = [
  'length',
  'weight',
  'temperature',
  'area',
  'volume',
  'speed',
  'data',
] as const
export type UnitKind = (typeof unitKinds)[number]

/** `base = value × factor + offset`: only temperatures have an offset */
interface Scale {
  kind: UnitKind
  /** as written everywhere; `Intl` writes the symbols of some units the language's own way */
  symbol: string
  factor: Exact
  offset?: Exact
}

const unit = (kind: UnitKind, symbol: string, factor: Exact | string | number): Scale => ({
  kind,
  symbol,
  factor: typeof factor === 'object' ? factor : exact(factor),
})
const times = (a: Exact, b: string | number): Exact => multiply(a, exact(b))
const over = (a: Exact, b: string | number): Exact => divide(a, exact(b))

const INCH = exact('0.0254')
const FOOT = times(INCH, 12)
const YARD = times(FOOT, 3)
const MILE = times(FOOT, 5280)
const POUND = exact('0.45359237')
/** in litres */
const US_GALLON = multiply(raise(times(INCH, 10), 3), exact(231))
const UK_GALLON = exact('4.54609')
const KELVIN_OFFSET = exact('273.15')

const data = (symbol: string, bytes: Exact) => unit('data', symbol, bytes)
const decimal = (power: number) => exact(`1e${power}`)
const binary = (power: number) => raise(exact(2), power)

/**
 * The units of each kind, from small to large. An id is the name `Intl` has for the unit where it
 * has one (`Intl.NumberFormat`, style `unit`): it then gives the name in every language.
 */
const scales = {
  // metres
  nanometer: unit('length', 'nm', '1e-9'),
  micrometer: unit('length', 'µm', '1e-6'),
  millimeter: unit('length', 'mm', '0.001'),
  centimeter: unit('length', 'cm', '0.01'),
  meter: unit('length', 'm', 1),
  kilometer: unit('length', 'km', 1000),
  inch: unit('length', 'in', INCH),
  foot: unit('length', 'ft', FOOT),
  yard: unit('length', 'yd', YARD),
  mile: unit('length', 'mi', MILE),
  'nautical-mile': unit('length', 'nmi', 1852),

  // kilograms
  milligram: unit('weight', 'mg', '1e-6'),
  gram: unit('weight', 'g', '0.001'),
  kilogram: unit('weight', 'kg', 1),
  tonne: unit('weight', 't', 1000),
  ounce: unit('weight', 'oz', over(POUND, 16)),
  pound: unit('weight', 'lb', POUND),
  stone: unit('weight', 'st', times(POUND, 14)),
  'us-ton': unit('weight', 'US tn', times(POUND, 2000)),
  'uk-ton': unit('weight', 'UK t', times(POUND, 2240)),

  // kelvins
  celsius: { ...unit('temperature', '°C', 1), offset: KELVIN_OFFSET },
  fahrenheit: {
    ...unit('temperature', '°F', over(exact(5), 9)),
    offset: over(exact('2298.35'), 9),
  },
  kelvin: unit('temperature', 'K', 1),

  // square metres
  'square-millimeter': unit('area', 'mm²', '1e-6'),
  'square-centimeter': unit('area', 'cm²', '1e-4'),
  'square-meter': unit('area', 'm²', 1),
  hectare: unit('area', 'ha', 10000),
  'square-kilometer': unit('area', 'km²', '1e6'),
  'square-inch': unit('area', 'in²', raise(INCH, 2)),
  'square-foot': unit('area', 'ft²', raise(FOOT, 2)),
  'square-yard': unit('area', 'yd²', raise(YARD, 2)),
  acre: unit('area', 'ac', times(raise(YARD, 2), 4840)),
  'square-mile': unit('area', 'mi²', raise(MILE, 2)),

  // litres
  milliliter: unit('volume', 'ml', '0.001'),
  centiliter: unit('volume', 'cl', '0.01'),
  deciliter: unit('volume', 'dl', '0.1'),
  liter: unit('volume', 'l', 1),
  'cubic-meter': unit('volume', 'm³', 1000),
  'us-teaspoon': unit('volume', 'US tsp', over(US_GALLON, 768)),
  'us-tablespoon': unit('volume', 'US tbsp', over(US_GALLON, 256)),
  'us-fluid-ounce': unit('volume', 'US fl oz', over(US_GALLON, 128)),
  'us-cup': unit('volume', 'US cup', over(US_GALLON, 16)),
  'us-pint': unit('volume', 'US pt', over(US_GALLON, 8)),
  'us-quart': unit('volume', 'US qt', over(US_GALLON, 4)),
  'us-gallon': unit('volume', 'US gal', US_GALLON),
  'uk-fluid-ounce': unit('volume', 'UK fl oz', over(UK_GALLON, 160)),
  'uk-pint': unit('volume', 'UK pt', over(UK_GALLON, 8)),
  'uk-gallon': unit('volume', 'UK gal', UK_GALLON),
  'cubic-inch': unit('volume', 'in³', raise(times(INCH, 10), 3)),
  'cubic-foot': unit('volume', 'ft³', raise(times(FOOT, 10), 3)),

  // metres a second
  'meter-per-second': unit('speed', 'm/s', 1),
  'kilometer-per-hour': unit('speed', 'km/h', over(exact(1000), 3600)),
  'mile-per-hour': unit('speed', 'mph', over(MILE, 3600)),
  'foot-per-second': unit('speed', 'ft/s', FOOT),
  knot: unit('speed', 'kn', over(exact(1852), 3600)),

  // bytes
  bit: data('bit', exact('0.125')),
  byte: data('B', exact(1)),
  kilobit: data('kbit', exact(125)),
  megabit: data('Mbit', exact('125e3')),
  gigabit: data('Gbit', exact('125e6')),
  kilobyte: data('kB', decimal(3)),
  megabyte: data('MB', decimal(6)),
  gigabyte: data('GB', decimal(9)),
  terabyte: data('TB', decimal(12)),
  petabyte: data('PB', decimal(15)),
  kibibyte: data('KiB', binary(10)),
  mebibyte: data('MiB', binary(20)),
  gibibyte: data('GiB', binary(30)),
  tebibyte: data('TiB', binary(40)),
  pebibyte: data('PiB', binary(50)),
} satisfies Record<string, Scale>

export type UnitId = keyof typeof scales

const scale = (id: UnitId): Scale => scales[id]

export const unitIds = Object.keys(scales) as UnitId[]
export const isUnit = (id: string | null | undefined): id is UnitId =>
  !!id && Object.hasOwn(scales, id)
export const kindOf = (id: UnitId): UnitKind => scales[id].kind
export const symbolOf = (id: UnitId): string => scales[id].symbol
export const unitsOf = (kind: UnitKind): UnitId[] => unitIds.filter((id) => kindOf(id) === kind)

const ZERO = exact(0)
const inBase = (value: Exact, id: UnitId): Exact =>
  add(multiply(value, scale(id).factor), scale(id).offset ?? ZERO)

/** `value` of one unit in another; null when they measure different things. */
export function convert(value: Exact, from: UnitId, to: UnitId): Exact | null {
  if (kindOf(from) !== kindOf(to)) return null
  return divide(subtract(inBase(value, from), scale(to).offset ?? ZERO), scale(to).factor)
}

/** Colder than it can be (−273.15 °C)? */
export const belowAbsoluteZero = (value: Exact, id: UnitId): boolean =>
  kindOf(id) === 'temperature' && isNegative(inBase(value, id))

/** The unit's name in a language as `Intl` has it, or undefined where it has none. */
export function unitName(
  id: UnitId,
  locale: string,
  display: 'long' | 'short' = 'long',
): string | undefined {
  try {
    return new Intl.NumberFormat(locale, { style: 'unit', unit: id, unitDisplay: display })
      .formatToParts(1)
      .filter((part) => part.type === 'unit')
      .map((part) => part.value)
      .join('')
      .trim()
  } catch {
    return undefined
  }
}
