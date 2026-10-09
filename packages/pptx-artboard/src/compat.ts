// SPDX-License-Identifier: Apache-2.0
// When a .pptx needs compatibility mode (docs/spec/pptx-mapping.md, Compatibility
// mode): a pure function of the parsed deck, one predicate per reason.
import {
  animClassOf,
  getSlideAnimations,
  getSlideTransition,
  type OpenedPptx,
  type SlideElement,
  type TableElement,
  type TextBody,
  type TextElement,
} from '@gladoffice/pptx-engine'
import { isConnectorPreset, presetPath, presetPolygon } from '@gladoffice/pptx-render'

export type CompatCode =
  | 'chart'
  | 'smartart'
  | 'ole'
  | 'unknown-object'
  | 'media'
  | 'complex-table'
  | 'text-layout'
  | 'shape-3d'
  | 'custom-geometry'
  | 'animation'
  | 'morph'

export interface CompatReason {
  code: CompatCode
  /** 0-based */
  slide: number
  /** the first element it was found on, for the user */
  element?: string
}

const textLayout = (body: TextBody | undefined) =>
  !!body &&
  (!!body.vert ||
    (body.numCol ?? 1) > 1 ||
    !!body.txWarp ||
    !!body.extrusion3d ||
    body.paragraphs.some((p) => p.runs.some((r) => r.rawXml)))

const complexTable = (t: TableElement) =>
  t.rows.length * t.colWidths.length > 64 ||
  !!t.rtl ||
  t.rows.some((row) =>
    row.some(
      (c) =>
        (c.gridSpan ?? 1) > 1 || (c.rowSpan ?? 1) > 1 || c.merged || !!c.bevel || !!c.text?.vert,
    ),
  )

/** A preset the renderer resolves to nothing would draw as a plain box. */
const unresolvedPreset = (el: TextElement) =>
  !!el.presetGeometry &&
  el.presetGeometry !== 'rect' &&
  el.presetGeometry !== 'roundRect' &&
  el.presetGeometry !== 'ellipse' &&
  el.presetGeometry !== 'line' &&
  !isConnectorPreset(el.presetGeometry) &&
  presetPolygon(el.presetGeometry, 100, 100, el.adjust) == null &&
  presetPath(el.presetGeometry, 100, 100, el.adjust) == null

function elementCode(el: SlideElement): CompatCode | null {
  switch (el.type) {
    case 'chart':
      return 'chart'
    case 'passthrough':
      if (el.kind === 'chart') return 'chart'
      if (el.kind === 'smartart') return 'smartart'
      if (el.kind === 'ole') return 'ole'
      if (el.kind === 'table') return 'complex-table'
      return el.noChip ? null : 'unknown-object'
    case 'picture':
      if (el.media) return 'media'
      return el.scene3d && (el.scene3d.extrusionEmu || el.scene3d.bevelTop) ? 'shape-3d' : null
    case 'table':
      return complexTable(el) ? 'complex-table' : null
    case 'text':
    case 'shape':
      if (textLayout(el.text)) return 'text-layout'
      if (el.scene3d && ((el.scene3d.extrusionEmu ?? 0) > 0 || el.scene3d.bevelTop))
        return 'shape-3d'
      // until ShapeElement.path ships (pptx-mapping, Model extensions 4)
      if (el.customGeometry || unresolvedPreset(el)) return 'custom-geometry'
      return null
    default:
      return null
  }
}

export function compatReasons(opened: OpenedPptx): CompatReason[] {
  const out: CompatReason[] = []
  const seen = new Set<string>()
  const add = (code: CompatCode, slide: number, element?: string) => {
    if (seen.has(`${slide}|${code}`)) return
    seen.add(`${slide}|${code}`)
    out.push({ code, slide, ...(element ? { element } : {}) })
  }
  opened.deck.slides.forEach((slide, index) => {
    const walk = (els: SlideElement[] | undefined) => {
      for (const el of els ?? []) {
        const code = elementCode(el)
        if (code) add(code, index, el.name)
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(slide.elements)
    walk(slide.decorations)
    if (
      getSlideAnimations(slide).some(
        (a) =>
          animClassOf(a.effect) !== 'entrance' ||
          a.presetXml ||
          a.paragraph != null ||
          a.effect === 'motionPath',
      )
    )
      add('animation', index)
    if (getSlideTransition(slide) === 'morph') add('morph', index)
  })
  return out
}
