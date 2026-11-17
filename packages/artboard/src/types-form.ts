// SPDX-License-Identifier: Apache-2.0
// Form controls and interactive slides' model types (website-app.md, Form controls;
// editors/presentation.md, Interactive slides).
import type { ElementBase } from './types'

/** Native HTML controls designed on a website or app canvas (editors.md, Form controls). */
export const FORM_CONTROLS = [
  'text',
  'email',
  'number',
  'textarea',
  'checkbox',
  'radio',
  'select',
  'button',
] as const

export interface FormControlElement extends ElementBase, NumberBounds {
  type: 'form'
  control: (typeof FORM_CONTROLS)[number]
  label: string
  /** HTML name; radios with the same name form one group. Separate from the layer name. */
  fieldName: string
  value: string
  placeholder: string
  checked: boolean
  step: number
  options: string[]
  fontFamily: string
  fontSize: number
  fontWeight: number
  color: string
  fill: string
  stroke: string
  strokeWidth: number
  radius: number
}


/**
 * A calculated result's formula and format: the text box shows prefix + value + suffix;
 * its `text` is kept as the value over the number inputs' defaults.
 */
export interface TextCalc {
  /** over the document's number inputs' field names, e.g. `price * qty` */
  formula: string
  /** digits after the point, 0-10 */
  decimals: number
  prefix: string
  suffix: string
}

/** a number input's bounds: the stepper stops there and a calculation clamps to them; absent: none */
export interface NumberBounds {
  min?: number
  max?: number
}
