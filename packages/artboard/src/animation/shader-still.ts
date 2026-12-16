// SPDX-License-Identifier: Apache-2.0
// The shader backgrounds' static state (docs/spec/motion.md, 9.14): what a shape with
// `shader-bg` shows when nothing plays it. Its preset's designed gradient, and over it the
// still frame, the shader at `still` ms drawn once in the browser into a JPEG
// (canvas.toDataURL). The canvas, thumbnails, PNG, JPEG and PDF draw it with the page;
// PowerPoint export gets it as the shape's picture fill (`withShaderStills`).
import type { ArtboardDocument, CanvasElement, GradientFill, ShapeElement } from '../types'
import { effectsOf } from './effects'
import { effectOf } from './effects/index'
import { artboardShader, type ShaderRuntime } from './shader'
import { presetColors, presetGradient, presetOf, shaderPlan } from './shader-presets'

let runtime: ShaderRuntime | null = null

interface ShaderLook {
  /** the preset's designed gradient in the shape's colours */
  fill: GradientFill
  /** the still frame as a JPEG data URL; null where WebGL is missing */
  still: string | null
}

/** a shape's shader background at rest, or null when it has none */
export function shaderLook(el: CanvasElement): ShaderLook | null {
  if (el.type !== 'shape') return null
  const a = effectsOf(el).find((x) => x.effect === 'shader-bg')
  if (!a) return null
  const params = { ...effectOf('shader-bg').params, ...a.params }
  const preset = presetOf(params.preset)
  const plan = shaderPlan({
    params,
    duration: a.duration,
    id: el.id,
    seed: 0,
    box: { x: 0, y: 0, width: el.width, height: el.height, rotation: 0 },
  })
  runtime ??= artboardShader()
  return {
    fill: presetGradient(preset, presetColors(preset, params.colors)),
    still: runtime.still(plan, el.width, el.height),
  }
}

/**
 * The document for a static export that does not draw the page's DOM (PowerPoint): each
 * shape with a shader background carries its still frame as a stretched picture fill over
 * its designed gradient, or the gradient alone without WebGL. The document is not changed.
 * Given `pageIndexes`, only those pages get their stills (an export of chosen pages).
 */
export function withShaderStills(
  doc: ArtboardDocument,
  pageIndexes?: readonly number[],
): ArtboardDocument {
  let changed = false
  const map = (els: CanvasElement[]): CanvasElement[] =>
    els.map((el) => {
      if (el.type === 'group') {
        const children = map(el.children)
        return children === el.children ? el : { ...el, children }
      }
      const look = shaderLook(el)
      if (!look) return el
      changed = true
      const out: ShapeElement = { ...(el as ShapeElement), fill: look.fill }
      delete out.fillPattern
      delete out.fillSketch
      if (look.still) out.fillImage = { src: look.still, mode: 'stretch' }
      else delete out.fillImage
      return out
    })
  const pages = doc.pages.map((page, index) => {
    if (pageIndexes && !pageIndexes.includes(index)) return page
    const elements = map(page.elements)
    return elements === page.elements ? page : { ...page, elements }
  })
  return changed ? { ...doc, pages } : doc
}
