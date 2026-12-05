// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { formatUnitValue } from '@gladoffice/ui/units'

/** Word's Preferences ▸ General ▸ "Show measurements in units of": one
 * preference every length field (ruler, margins, indents, sizes) follows.
 * Storage stays in twips; only presentation changes. Font size, line and
 * paragraph spacing stay in points, as in Word. */
export type MeasurementUnit = 'in' | 'cm' | 'mm' | 'pt' | 'pi'

export const MEASUREMENT_UNITS: readonly MeasurementUnit[] = ['in', 'cm', 'mm', 'pt', 'pi']
export const MEASUREMENT_UNIT_KEY = 'gladoffice.docs.measurementUnit'
const CHANGE_EVENT = 'gladoffice-docs:measurement-unit'

const TWIPS_PER: Record<MeasurementUnit, number> = {
  in: 1440,
  cm: 1440 / 2.54,
  mm: 144 / 2.54,
  pt: 20,
  pi: 240,
}

const DECIMALS: Record<MeasurementUnit, number> = { in: 2, cm: 2, mm: 1, pt: 1, pi: 2 }

/** Arrow-key / spinner increment per unit. */
export const UNIT_STEP: Record<MeasurementUnit, number> = {
  in: 0.1,
  cm: 0.1,
  mm: 1,
  pt: 1,
  pi: 0.5,
}

export const isMeasurementUnit = (v: unknown): v is MeasurementUnit =>
  typeof v === 'string' && (MEASUREMENT_UNITS as readonly string[]).includes(v)

const INCH_REGIONS = new Set(['US', 'LR', 'MM'])

/** Metric everywhere except the three inch countries; a bare `en` reads as en-US. */
export function defaultMeasurementUnit(locale: string): MeasurementUnit {
  let region: string | undefined
  try {
    region = new Intl.Locale(locale).maximize().region
  } catch {
    region = /-([A-Za-z]{2})(?:-|$)/.exec(locale)?.[1]
  }
  if (region) return INCH_REGIONS.has(region.toUpperCase()) ? 'in' : 'cm'
  return /^en\b/i.test(locale) ? 'in' : 'cm'
}

function storedMeasurementUnit(): MeasurementUnit | null {
  try {
    const raw = globalThis.localStorage?.getItem(MEASUREMENT_UNIT_KEY)
    return isMeasurementUnit(raw) ? raw : null
  } catch {
    return null
  }
}

export function measurementUnit(): MeasurementUnit {
  return (
    storedMeasurementUnit() ?? defaultMeasurementUnit(globalThis.navigator?.language ?? 'en-US')
  )
}

export function setMeasurementUnit(unit: MeasurementUnit | null): void {
  try {
    if (unit) globalThis.localStorage?.setItem(MEASUREMENT_UNIT_KEY, unit)
    else globalThis.localStorage?.removeItem(MEASUREMENT_UNIT_KEY)
  } catch {
    /* storage unavailable: the choice just doesn't persist */
  }
  globalThis.dispatchEvent?.(new Event(CHANGE_EVENT))
}

export function subscribeMeasurementUnit(listener: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener)
    window.removeEventListener('storage', listener)
  }
}

export function toUnit(twips: number, unit: MeasurementUnit): number {
  const f = 10 ** DECIMALS[unit]
  return Math.round((twips / TWIPS_PER[unit]) * f) / f
}

export function fromUnit(value: number, unit: MeasurementUnit): number {
  return Math.round(value * TWIPS_PER[unit])
}

/** The number a length field shows for `twips` (its unit is drawn beside it): rounded per
 * unit, trailing zeros trimmed. */
export function formatLengthNumber(twips: number, unit: MeasurementUnit): string {
  return formatUnitValue(toUnit(twips, unit), DECIMALS[unit])
}

/** `2.54 cm`, `1 in`, `12 pt` for captions and tooltips: the untranslated unit symbol
 * (docs/spec/shell.md, Units inside number fields). */
export function formatLength(twips: number, unit: MeasurementUnit): string {
  return `${formatLengthNumber(twips, unit)} ${unit}`
}

export const pxToTwips = (px: number): number => Math.round(px * 15)
export const twipsToPx = (twips: number): number => twips / 15
