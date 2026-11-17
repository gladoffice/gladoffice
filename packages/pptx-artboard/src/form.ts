// SPDX-License-Identifier: Apache-2.0
// A number input in PowerPoint (docs/spec/editors/presentation.md, Interactive slides,
// Exports): PowerPoint has no input field, so it is what the slide shows: its label, and
// its field as a box with the fill, border and corners holding the default value. The
// layout is the vector export's (`formSvg` in @gladoffice/artboard's export/svg.ts).
import {
  createShape,
  createText,
  type CanvasElement,
  type FormControlElement,
} from '@gladoffice/artboard/model'

type GroupOf = Extract<CanvasElement, { type: 'group' }>

/** whether the element is a number input (written by `numberInputGroup`) */
export const isNumberField = (el: CanvasElement): el is FormControlElement =>
  el.type === 'form' && el.control === 'number'

/** the input as a group of its label, its field box and its value (in the input's own box) */
export function numberInputGroup(el: FormControlElement): GroupOf {
  const size = el.fontSize
  const labelHeight = size * 1.25
  const top = labelHeight + size * 0.35
  const fieldHeight = Math.max(1, el.height - top)
  const inset = size * 0.65
  const font = {
    fontFamily: el.fontFamily,
    fontSize: size,
    fontWeight: el.fontWeight,
    color: el.color,
    autoHeight: false,
    lineHeight: 1.25,
  }
  const children: CanvasElement[] = [
    createText({
      ...font,
      id: `${el.id}-label`,
      x: 0,
      y: 0,
      width: el.width,
      height: labelHeight,
      text: el.label,
    }),
    createShape({
      id: `${el.id}-field`,
      x: 0,
      y: top,
      width: el.width,
      height: fieldHeight,
      shapeId: 'rounded-rect',
      adjust: {
        adj: Math.min(50000, (Math.max(0, el.radius) / Math.min(el.width, fieldHeight)) * 1e5),
      },
      fill: el.fill,
      stroke: el.stroke,
      strokeWidth: el.strokeWidth,
    }),
    createText({
      ...font,
      id: `${el.id}-value`,
      x: inset,
      y: top,
      width: Math.max(1, el.width - inset * 2),
      height: fieldHeight,
      verticalAlign: 'middle',
      text: el.value.trim() === '' ? '0' : el.value,
    }),
  ]
  // the input's place, turn, opacity, link and effects; flattened when written
  return { ...el, type: 'group', children } as unknown as GroupOf
}
