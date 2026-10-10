// SPDX-License-Identifier: Apache-2.0
// When a .pptx needs compatibility mode (docs/spec/pptx-mapping.md, Compatibility
// mode): a pure function of the parsed deck, one predicate per reason.
import {
  animClassOf,
  getSlideAnimations,
  getSlideTransition,
  elementSpid,
  isMediaEffect,
  type OpenedPptx,
  type Slide,
  type SlideAnimation,
  type SlideElement,
  type TableElement,
  type TextBody,
} from '@gladoffice/pptx-engine'
import { MEDIA_TYPES, warpDrawn } from '@gladoffice/artboard/model'
import { chartRepresentable } from './chart'

/** a play, pause or stop command on a clip that imports as a media element */
function playsClip(slide: Slide, a: SlideAnimation): boolean {
  if (!isMediaEffect(a.effect) || a.presetXml) return false
  const target = slide.elements.find((e) => elementSpid(e) === a.spid)
  return target?.type === 'picture' && !!target.media && playable(target.media)
}

const playable = (m: { target?: string; external?: boolean }) =>
  !m.external && !!m.target && !!MEDIA_TYPES[m.target.split('.').pop()!.toLowerCase()]

export type CompatCode =
  | 'chart'
  | 'smartart'
  | 'ole'
  | 'unknown-object'
  | 'media'
  | 'complex-table'
  | 'text-layout'
  | 'animation'
  | 'morph'

export interface CompatReason {
  code: CompatCode
  /** 0-based */
  slide: number
  /** the first element it was found on, for the user */
  element?: string
}

/** envelope warps and equations; warps along a path, vertical text, columns and 3-D text
 * import (3-D text approx) */
const textLayout = (body: TextBody | undefined) =>
  !!body &&
  ((!!body.txWarp && body.txWarp.prst !== 'textNoShape' && !warpDrawn(body.txWarp.prst)) ||
    body.paragraphs.some((p) => p.runs.some((r) => r.rawXml)))

/** tables import as tables (merges and right to left too); bevels and vertical text cannot */
const complexTable = (t: TableElement) =>
  t.rows.some((row) => row.some((c) => !!c.bevel || !!c.text?.vert))

function elementCode(el: SlideElement): CompatCode | null {
  switch (el.type) {
    case 'chart':
      // charts the artboard's model holds import as editable charts
      return chartRepresentable(el.chart) ? null : 'chart'
    case 'passthrough':
      if (el.kind === 'chart') return 'chart'
      // a diagram with its drawing imports as a group of shapes (import report)
      if (el.kind === 'smartart') return el.previewShapes?.length ? null : 'smartart'
      // an OLE object with its preview picture shows that picture (import report)
      if (el.kind === 'ole') return el.previewPicture ? null : 'ole'
      if (el.kind === 'table') return 'complex-table'
      return el.noChip ? null : 'unknown-object'
    case 'picture':
      // embedded clips the browser plays import as media elements; linked ones cannot
      return el.media && !playable(el.media) ? 'media' : null
    case 'table':
      return complexTable(el) ? 'complex-table' : null
    case 'text':
    case 'shape':
      // a 3D shape is drawn flat (approx, in the import report)
      return textLayout(el.text) ? 'text-layout' : null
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
          // entrance, emphasis and exit effects are the new Slides' own; playing an
          // embedded clip the browser plays is a Play animation
          (animClassOf(a.effect) === 'media' && !playsClip(slide, a)) || a.paragraph != null,
      )
    )
      add('animation', index)
    if (getSlideTransition(slide) === 'morph') add('morph', index)
  })
  return out
}
