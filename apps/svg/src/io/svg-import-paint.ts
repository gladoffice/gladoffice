// SPDX-License-Identifier: Apache-2.0
/**
 * Opening a plain SVG: the gradients the model can hold, and each shape's fill and stroke in
 * its own coordinates (docs/spec/svg-editor.md, Source coordinates).
 */
import { clamp, shiftPaint } from '../model/geometry'
import { SWATCH_ATTR, type Paint, type Vec2 } from '../model/types'
import {
  GRADIENT_ATTRIBUTES,
  RADIAL_GRADIENT_ATTRIBUTES,
  STOP_ATTRIBUTES,
  URL_REFERENCE,
  gradientPaint,
  hasOnlyAttributes,
  inlineDeclarations,
  normalizeColor,
  numeric,
  parseColor,
  parseOffset,
  pushWarning,
  strokeFromStyle,
  type Bounds,
  type GradientDefinition,
  type ImportContext,
  type StyleState,
} from './svg-import-style'
import { isSvgElement } from './svg-preserve'

/**
 * Reads a `<linearGradient>` or `<radialGradient>` the model can represent. Anything
 * richer (gradientTransform, `xlink:href` chains, spreadMethod, `fr`) returns false and
 * stays in `preserved.defs` instead.
 */
function readGradient(element: Element, context: ImportContext): boolean {
  const radial = isSvgElement(element, 'radialGradient')
  if (!radial && !isSvgElement(element, 'linearGradient')) return false
  const id = element.getAttribute('id')?.trim()
  const allowed = radial ? RADIAL_GRADIENT_ATTRIBUTES : GRADIENT_ATTRIBUTES
  if (!id || !hasOnlyAttributes(element, allowed)) return false
  // a radius of 0 or less paints no circle the model can hold
  const r = element.getAttribute('r') ?? '50%'
  if (radial && !(Number.parseFloat(r) > 0)) return false
  const unitsValue = element.getAttribute('gradientUnits')
  if (unitsValue !== null && unitsValue !== 'userSpaceOnUse' && unitsValue !== 'objectBoundingBox')
    return false

  const stops: GradientDefinition['stops'] = []
  for (const child of Array.from(element.children)) {
    if (!isSvgElement(child, 'stop') || !hasOnlyAttributes(child, STOP_ATTRIBUTES)) return false
    const inline = new Map<string, string>()
    for (const [property, value] of Object.entries(
      inlineDeclarations(child, context.warnings).declarations,
    )) {
      if (property !== 'stop-color' && property !== 'stop-opacity') return false
      inline.set(property, value)
    }
    const colorValue = inline.get('stop-color') ?? child.getAttribute('stop-color') ?? '#000000'
    const opacityValue = inline.get('stop-opacity') ?? child.getAttribute('stop-opacity')
    stops.push({
      offset: parseOffset(child.getAttribute('offset')),
      color: normalizeColor(colorValue, context.warnings, `gradient #${id}`),
      opacity:
        opacityValue === null || opacityValue === undefined
          ? 1
          : clamp(numeric(opacityValue, 1, context.warnings, `gradient #${id} stop-opacity`)),
      ...(child.hasAttribute(SWATCH_ATTR) ? { swatch: child.getAttribute(SWATCH_ATTR)! } : {}),
    })
  }

  const cx = element.getAttribute('cx') ?? '50%'
  const cy = element.getAttribute('cy') ?? '50%'
  context.gradients.set(id, {
    units: unitsValue === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox',
    ...(radial
      ? {
          type: 'radial' as const,
          cx,
          cy,
          r,
          fx: element.getAttribute('fx') ?? cx,
          fy: element.getAttribute('fy') ?? cy,
        }
      : {
          type: 'linear' as const,
          x1: element.getAttribute('x1') ?? '0%',
          y1: element.getAttribute('y1') ?? '0%',
          x2: element.getAttribute('x2') ?? '100%',
          y2: element.getAttribute('y2') ?? '0%',
        }),
    stops:
      stops.length > 0
        ? stops.sort((a, b) => a.offset - b.offset)
        : [
            { offset: 0, color: '#000000', opacity: 1 },
            { offset: 1, color: '#000000', opacity: 1 },
          ],
  })
  return true
}

export function readGradients(root: Element, context: ImportContext): void {
  for (const container of Array.from(root.getElementsByTagName('*'))) {
    if (!isSvgElement(container, 'defs')) continue
    for (const definition of Array.from(container.children)) {
      if (readGradient(definition, context)) context.mappedGradients.add(definition)
    }
  }
}

/** Where a shape's paints are measured: its box in its own coordinates, and its `x` and `y`. */
interface PaintSpace {
  box: () => Bounds
  offset: Vec2
}

function paintFromValue(
  value: string,
  space: PaintSpace,
  context: ImportContext,
  label: string,
): Paint {
  if (value.trim().toLowerCase() === 'none') return { kind: 'none' }
  const reference = value.trim().match(URL_REFERENCE)
  if (reference) {
    const gradient = context.gradients.get(reference[1])
    if (gradient) context.usedGradients.add(reference[1])
    if (!gradient) {
      // Unmappable references stay in `attrs`; only dangling ones are worth a warning.
      if (!context.documentIds.has(reference[1])) {
        pushWarning(
          context.warnings,
          `Missing linear gradient #${reference[1]} referenced by ${label}; used none.`,
          'io.svg.missingGradient',
          { id: reference[1], label },
        )
      }
      return { kind: 'none' }
    }
    const paint = gradientPaint(gradient, space.box(), context.viewport)
    // user space is the shape's before its x and y became its transform
    return gradient.units === 'userSpaceOnUse' ? shiftPaint(paint, space.offset) : paint
  }
  // `currentColor`, `context-fill` and friends have no model equivalent: the paint
  // stays neutral and the original value is kept in `attrs` (see `preservedPaint`).
  const color = parseColor(value)
  return color === null ? { kind: 'none' } : { kind: 'solid', color }
}

export function paintAndStroke(
  style: StyleState,
  space: PaintSpace,
  context: ImportContext,
  label: string,
) {
  const fill = paintFromValue(style.fill, space, context, `${label} fill`)
  const strokePaint = paintFromValue(style.stroke, space, context, `${label} stroke`)
  const stroke = strokePaint.kind === 'none' ? null : strokeFromStyle(strokePaint, style)
  return { fill, stroke }
}
