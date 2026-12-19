// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { CanvasElement, ElementType } from '../types'
import { clearRunStyles, RUN_STYLE_KEYS, type RunStyleKey } from '../text/runs'

/**
 * Copy style / paste style ("format painter"). A style is the look of an
 * element without its content or geometry, so it can be applied to any
 * element of the same type; opacity carries across types.
 */

const STYLE_KEYS: Record<Exclude<ElementType, 'group'>, string[]> = {
  table: [
    'fontFamily',
    'fontSize',
    'fontWeight',
    'italic',
    'underline',
    'strike',
    'align',
    'lineHeight',
    'letterSpacing',
    'color',
    'padding',
    'borderColor',
    'borderWidth',
    'look',
  ],
  // a chart's look lives with its data; copy style carries its opacity only
  chart: [],
  // a 3D model has no look of its own beside its camera (its content)
  model3d: [],
  // a light field's look is its field (its content)
  lightfield: [],
  code: [],
  embed: [],
  unknown: [],
  form: [
    'fontFamily',
    'fontSize',
    'fontWeight',
    'color',
    'fill',
    'stroke',
    'strokeWidth',
    'radius',
  ],
  media: ['loop', 'volume'],
  text: [
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStretch',
    'fontVariation',
    'italic',
    'underline',
    'strike',
    'align',
    'lineHeight',
    'letterSpacing',
    'color',
    'textTransform',
    'listStyle',
    'shadow',
    'backgroundColor',
    'strokeColor',
    'strokeWidth',
  ],
  shape: [
    'fill',
    'fillImage',
    'fillPattern',
    'fillSketch',
    'stroke',
    'strokeWidth',
    'strokeStyle',
    'strokeGradient',
    'strokeCap',
    'strokeJoin',
    'strokeCompound',
    'strokeKind',
    'strokeParams',
    'strokePasses',
    'shadow',
    'bevel',
  ],
  image: ['filters', 'radius', 'shadow', 'borderColor', 'borderWidth'],
  line: [
    'stroke',
    'strokeWidth',
    'strokeStyle',
    'strokeCompound',
    'strokeKind',
    'strokeParams',
    'strokePasses',
    'startCap',
    'endCap',
  ],
}

export interface CopiedStyle {
  type: ElementType
  opacity: number
  props: Record<string, unknown>
}

export function extractStyle(el: CanvasElement): CopiedStyle {
  const keys = el.type === 'group' ? [] : STYLE_KEYS[el.type]
  const props: Record<string, unknown> = {}
  for (const k of keys) {
    // keep explicit undefined so pasting also clears effects the source lacks
    props[k] = structuredCloneSafe((el as unknown as Record<string, unknown>)[k])
  }
  return { type: el.type, opacity: el.opacity, props }
}

/** Apply a copied style in place. Returns true if anything changed. */
export function applyStyle(el: CanvasElement, style: CopiedStyle): boolean {
  let changed = el.opacity !== style.opacity
  el.opacity = style.opacity
  if (el.type === 'group') {
    for (const child of el.children)
      changed = applyStyle(child, { ...style, opacity: child.opacity }) || changed
    return changed
  }
  if (el.type !== style.type) return changed
  const target = el as unknown as Record<string, unknown>
  // the pasted look replaces the runs' own values for the same properties
  if (el.type === 'text') {
    const keys = RUN_STYLE_KEYS.filter((k: RunStyleKey) => k in style.props)
    if (el.paragraphs && keys.length) {
      clearRunStyles(el, keys)
      changed = true
    }
  }
  for (const [k, v] of Object.entries(style.props)) {
    if (v === undefined) {
      if (k in target) {
        delete target[k]
        changed = true
      }
    } else {
      target[k] = structuredCloneSafe(v)
      changed = true
    }
  }
  return changed
}

function structuredCloneSafe<T>(v: T): T {
  return v === undefined || v === null || typeof v !== 'object' ? v : JSON.parse(JSON.stringify(v))
}
