// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { onMount } from 'svelte'
import { parseUnitValue } from '@gladoffice/ui/units'
import {
  formatLength,
  formatLengthNumber,
  fromUnit,
  measurementUnit,
  subscribeMeasurementUnit,
} from './units'

/** The measurement-unit preference, live, with the conversions a length field needs. */
export function createLengthMeasurement() {
  let unit = $state(measurementUnit())
  onMount(() =>
    subscribeMeasurementUnit(() => {
      unit = measurementUnit()
    }),
  )
  return {
    get unit() {
      return unit
    },
    /** `2.54 cm`, for captions and tooltips */
    format: (twips: number) => formatLength(twips, unit),
    /** `2.54`, for a field that draws its unit */
    number: (twips: number) => formatLengthNumber(twips, unit),
    /** twips from a typed `2.54`, `1 in`, `36pt`, a localized unit word…; null when unreadable */
    parse: (text: string) => {
      const value = parseUnitValue(text, unit)
      return value === null ? null : fromUnit(value, unit)
    },
    fromUnit: (value: number) => fromUnit(value, unit),
  }
}
