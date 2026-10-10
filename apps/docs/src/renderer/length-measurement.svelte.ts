// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: adapt the existing measurement binding for Svelte without React.
import { onMount } from 'svelte'
import type { Lang } from '@gladoffice/i18n'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import {
  formatLength,
  fromUnit,
  measurementUnit,
  parseLength,
  subscribeMeasurementUnit,
  toUnit,
  type MeasurementUnit,
} from './units'

const ABBR_KEYS: Record<MeasurementUnit, StringKey> = {
  in: 'appUnitInAbbr',
  cm: 'appUnitCmAbbr',
  mm: 'appUnitMmAbbr',
  pt: 'appUnitPtAbbr',
  pi: 'appUnitPiAbbr',
}
export function createLengthMeasurement(language: () => Lang) {
  let unit = $state(measurementUnit())
  onMount(() =>
    subscribeMeasurementUnit(() => {
      unit = measurementUnit()
    }),
  )
  const suffixes = $derived.by(() => {
    const result = {} as Record<MeasurementUnit, string>
    for (const key of Object.keys(ABBR_KEYS) as MeasurementUnit[])
      result[key] = translate(language(), ABBR_KEYS[key])
    return result
  })
  return {
    get unit() {
      return unit
    },
    format: (twips: number) => formatLength(twips, unit, suffixes[unit]),
    parse: (text: string) => parseLength(text, unit, suffixes),
    toUnit: (twips: number) => toUnit(twips, unit),
    fromUnit: (value: number) => fromUnit(value, unit),
  }
}
