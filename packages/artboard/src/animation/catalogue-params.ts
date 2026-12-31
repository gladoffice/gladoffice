// SPDX-License-Identifier: Apache-2.0
// The Animate panel catalogue's parameter vocabulary (catalogue.ts): the controls its rows
// share, each with its English label (a key of i18n/en.ts).
import type { ParamOption, ParamSpec } from './catalogue-types'

export const SIDES_FROM: readonly ParamOption[] = [
  { value: 'left', label: 'From left' },
  { value: 'right', label: 'From right' },
  { value: 'top', label: 'From top' },
  { value: 'bottom', label: 'From bottom' },
]
export const CAMERA_WAYS: readonly ParamOption[] = [
  { value: 'right', label: 'Right' },
  { value: 'left', label: 'Left' },
  { value: 'up', label: 'Up' },
  { value: 'down', label: 'Down' },
]
export const LINE_STYLES: readonly ParamOption[] = [
  { value: 'straight', label: 'Straight' },
  { value: 'double', label: 'Double' },
  { value: 'hand', label: 'Hand-drawn' },
  { value: 'stitch', label: 'Stitched' },
  { value: 'chalk', label: 'Chalk' },
]
export const AXES: readonly ParamOption[] = [
  { value: 'horizontal', label: 'Horizontal' },
  { value: 'vertical', label: 'Vertical' },
]
export const IRIS_SHAPES: readonly ParamOption[] = [
  { value: 'circle', label: 'Circle' },
  { value: 'rectangle', label: 'Rectangle' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'cross', label: 'Cross' },
]

/** a named point of a group's bounds (orders.ts Origin) */
export const ORIGIN_POINTS: readonly ParamOption[] = [
  { value: 'centre', label: 'Center' },
  { value: 'start', label: 'Reading start' },
  { value: 'end', label: 'Reading end' },
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' },
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
]

export const from = (key = 'from'): ParamSpec => ({
  key,
  label: 'Direction',
  control: 'choice',
  options: SIDES_FROM,
})
export const range = (
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  unit?: Extract<ParamSpec, { control: 'range' }>['unit'],
  scale?: number,
): ParamSpec => ({
  key,
  label,
  control: 'range',
  min,
  max,
  step,
  ...(unit ? { unit } : {}),
  ...(scale ? { scale } : {}),
})
/** a factor shown as a percentage */
export const percent = (key: string, label: string, min: number, max: number, step = 0.01) =>
  range(key, label, min, max, step, '%', 100)
export const color = (key: string, label = 'Color'): ParamSpec => ({ key, label, control: 'color' })
export const toggle = (key: string, label: string): ParamSpec => ({ key, label, control: 'toggle' })
export const choice = (key: string, label: string, options: readonly ParamOption[]): ParamSpec => ({
  key,
  label,
  control: 'choice',
  options,
})
/** a loop that stops after a while (ms; 0 never stops) */
export const stop = range('stop', 'Stops after (0: never)', 0, 20000, 1000, 's', 0.001)
export const angle = (key = 'angle', label = 'Angle', min = -60, max = 60) =>
  range(key, label, min, max, 1, '°')
export const stagger = range('stagger', 'Stagger', 0, 300, 10, 'ms')
/**
 * the text parameters of text rise, focus and pop (docs/spec/motion.md, 9.35); the
 * stagger's default depends on the split, so the registry has none for it
 */
export const TEXT_PARAMS: readonly ParamSpec[] = [
  range('stagger', 'Stagger', 0, 500, 2, 'ms'),
  range('distance', 'Distance', 0, 300, 5, '%'),
  range('blur', 'Blur', 0, 40, 1, 'px'),
]
/** how a text's exit leaves (docs/spec/motion.md, 9.39) */
export const EXIT_SPLIT: { params: readonly ParamSpec[] } = {
  params: [
    {
      ...choice('split', 'Split', [
        { value: 'none', label: 'Whole text' },
        { value: 'line', label: 'Line by line' },
        { value: 'word', label: 'Word by word' },
        { value: 'grapheme', label: 'Letter by letter' },
      ]),
      text: true,
    },
    { ...range('stagger', 'Stagger', 0, 500, 10, 'ms'), text: true },
  ],
}
export const startSize = (min: number, max: number) => percent('from', 'Start size', min, max)
/** a point in the box, in % of its width and height */
export const focus = [
  range('x', 'Center across', 0, 100, 1, '%'),
  range('y', 'Center down', 0, 100, 1, '%'),
]

/** Draw on's way: from the stroke's start, its end or the middle (motion/build-foundation.md, Draw range) */
export const DRAW_WAYS: readonly ParamOption[] = [
  { value: 'forward', label: 'From start' },
  { value: 'reverse', label: 'From end' },
  { value: 'center', label: 'Center' },
]
