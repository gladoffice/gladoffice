// SPDX-License-Identifier: Apache-2.0
// Form controls and calculated results read from a .glad file (website-app.md, Form
// controls; editors/presentation.md, Interactive slides).
import type { FormControlElement, TextElement } from '../types'
import { isFontFamilyName, isFontWeight, isPlainColor } from '../text/runs'
import { cleanCalc } from '../calc/model'

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Form settings and style values read from a .glad file, as for text and shapes. */
export function sanitizeForm(el: FormControlElement) {
  for (const key of ['fieldName', 'value', 'placeholder'] as const)
    if (typeof el[key] !== 'string') el[key] = ''
  el.checked = el.checked === true
  if (!(isFiniteNumber(el.step) && el.step > 0)) el.step = 1
  for (const key of ['min', 'max'] as const)
    if (el[key] !== undefined && !isFiniteNumber(el[key])) delete el[key]
  el.options = Array.isArray(el.options) ? el.options.filter((s) => typeof s === 'string') : []
  if (!isFontWeight(el.fontWeight)) el.fontWeight = 400
  if (!isFontFamilyName(el.fontFamily)) el.fontFamily = 'Inter'
  if (!(isFiniteNumber(el.fontSize) && el.fontSize > 0)) el.fontSize = 16
  if (!isPlainColor(el.color)) el.color = '#1f232d'
  if (!isPlainColor(el.fill)) el.fill = '#ffffff'
  if (!isPlainColor(el.stroke)) el.stroke = '#8b909a'
  if (!(isFiniteNumber(el.strokeWidth) && el.strokeWidth >= 0)) el.strokeWidth = 1
  if (!(isFiniteNumber(el.radius) && el.radius >= 0)) el.radius = 4
}

/** a result's formula and format: usable or gone */
export function sanitizeResult(el: TextElement) {
  if (el.calc === undefined) return
  const calc = cleanCalc(el.calc)
  if (calc) el.calc = calc
  else delete el.calc
}
