// SPDX-License-Identifier: Apache-2.0
// The types of the Animate panel's catalogue (catalogue.ts).
import type { ElementAnimation } from '../types'

export type Trigger = ElementAnimation['trigger']

/** the sample page the picker's preview plays an entry on */
export type PreviewSample =
  | 'shape'
  | 'text'
  | 'number'
  | 'lines'
  | 'stroke'
  | 'bar'
  | 'chart'
  /** no preview: it needs a scrolling viewport (Present shows it) */
  | 'none'

/** one choice of a `choice` parameter: its value and English label */
export interface ParamOption {
  value: string
  label: string
}

/** a parameter the panel shows, with its control and English label */
export type ParamSpec = {
  key: string
  label: string
  /** shown for text boxes only: other elements do not have what it sets */
  text?: true
} & (
  | {
      control: 'range'
      min: number
      max: number
      step: number
      /** shown after the number */
      unit?: 'px' | 'ms' | 's' | '%' | '°' | 'em' | '×' | 'Hz' | 'px/s'
      /** the value times this is what the control shows (0.6 → 60 %) */
      scale?: number
    }
  | { control: 'choice'; options: readonly ParamOption[] }
  | { control: 'toggle' }
  | { control: 'color' }
  | {
      control: 'text'
      placeholder?: string
      /** at most this many characters */
      max?: number
    }
)
