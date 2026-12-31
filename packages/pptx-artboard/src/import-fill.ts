// SPDX-License-Identifier: Apache-2.0
// PPTX import: fills, pictures as fills, shadows, strokes and effects (import.ts).
import type {
  BackgroundImage,
  Effects,
  Fill,
  Shadow,
  ShapeElement,
} from '@gladoffice/artboard/model'
import { coverCrop } from '@gladoffice/pptx-engine'
import {
  imageSizeFromBytes,
  type PictureRenderNode,
  type RenderFill,
  type RenderShadow,
  type RenderStroke,
  type ShapeRenderNode,
} from '@gladoffice/pptx-render'
import { fromBase64 } from '@gladoffice/platform/base64'
import { RASTER_URL, type SlideContext, css, note, round } from './import-context'

/** a picture fill of a slide (`background`) or a shape (`fill`), as the artboard keeps it */
export function pictureFill(
  bg: Extract<RenderFill, { kind: 'image' }>,
  ctx: SlideContext,
  what: 'background' | 'fill',
): BackgroundImage | undefined {
  // a shape's metafile or TIFF fill waits for the raster callback, with no picture yet
  const raster = what === 'fill' && bg.dataUrl ? RASTER_URL.exec(bg.dataUrl)?.[1] : undefined
  if (raster) return { src: '', mode: bg.mode }
  if (!bg.dataUrl || !/^data:image\/(png|jpeg|gif|webp|bmp|svg\+xml);/.test(bg.dataUrl)) {
    note(ctx, `${what}.picture`, 'lost')
    return undefined
  }
  const image: BackgroundImage = { src: bg.dataUrl, mode: bg.mode }
  if (bg.mode === 'tile' && bg.tile) {
    const size = imageSizeFromBytes(headBytes(bg.dataUrl))
    if (size)
      image.tile = {
        width: Math.max(1, round(size.w * bg.tile.scaleX)),
        height: Math.max(1, round(size.h * bg.tile.scaleY)),
      }
    // tiles start at the top left; PowerPoint may offset or align them elsewhere
    if (!size || bg.tile.txPx || bg.tile.tyPx || (bg.tile.algn && bg.tile.algn !== 'tl'))
      note(ctx, `${what}.tile`, 'approx')
  }
  if (bg.alpha != null && bg.alpha < 1) image.transparency = round(1 - bg.alpha)
  if (bg.duotone || bg.lum || bg.clrChange || bg.biLevel != null || bg.fillRect)
    note(ctx, `${what}.recolor`, 'approx')
  return image
}

/** the start of a base64 data URL's bytes: enough for a PNG or JPEG header */
/**
 * A stretched picture fill whose `<a:blipFill>` in `xml` (a slide's or layout's own `<p:bg>`,
 * or a shape's XML) a centred `a:srcRect` crops to the box's aspect (`boxW` × `boxH`), as
 * GladOffice writes Fill, reads back as Fill.
 */
export function filledPicture(
  image: BackgroundImage,
  xml: string,
  boxW: number,
  boxH: number,
): BackgroundImage {
  const blip = /<a:blipFill\b[\s\S]*?<\/a:blipFill>/.exec(xml)?.[0]
  const rect = blip && /<a:srcRect\b([^>]*)\/?>/.exec(blip)?.[1]
  if (image.mode !== 'stretch' || !rect) return image
  const picture = imageSizeFromBytes(headBytes(image.src))
  if (!picture) return image
  const want: Record<string, number | undefined> = coverCrop(picture, boxW, boxH)
  const side = (k: string) => Number(new RegExp(`\\b${k}="(-?\\d+)"`).exec(rect)?.[1] ?? 0)
  const near = ['l', 't', 'r', 'b'].every((k) => Math.abs(side(k) - (want[k] ?? 0)) <= 500)
  return near ? { ...image, mode: 'fill' } : image
}

/** the `<p:bg>` of a slide's or layout's XML */
export const ownBackground = (xml: string) => /<p:bg\b[^>]*>[\s\S]*?<\/p:bg>/.exec(xml)?.[0] ?? ''

function headBytes(url: string): Uint8Array {
  const b64 = url.slice(url.indexOf(',') + 1, url.indexOf(',') + 1 + 262144)
  return fromBase64(b64.slice(0, b64.length - (b64.length % 4)))
}

export const fill = (f: RenderFill, ctx: SlideContext): Fill => {
  switch (f.kind) {
    case 'solid':
      return css(f.color)
    case 'gradient':
      if (f.scaled) note(ctx, 'fill.gradient-scaled', 'approx')
      return {
        type: f.radial ? 'radial' : 'linear',
        angle: round((f.angleDeg + 90) % 360),
        stops: f.stops.map((s) => ({ color: css(s.color), offset: s.pos })),
      }
    case 'pattern':
      note(ctx, 'fill.pattern', 'approx')
      return css(f.fg)
    case 'image':
      note(ctx, 'fill.picture', 'approx')
      return 'transparent'
    default:
      return 'transparent'
  }
}

/** PowerPoint's outer, inner and perspective shadows (docs/spec/editors.md, effects) */
export const shadow = (s: RenderShadow | undefined): Shadow | undefined => {
  if (!s) return undefined
  const fine = (n: number) => Math.round(n * 1e4) / 1e4 || 0
  const out: Shadow = {
    x: round(s.offsetX) || 0,
    y: round(s.offsetY) || 0,
    blur: round(s.blurPx),
    color: css(s.color),
  }
  if (s.inner) out.inner = true
  if (s.scaleX != null && s.scaleX !== 1) out.sx = fine(s.scaleX)
  if (s.scaleY != null && s.scaleY !== 1) out.sy = fine(s.scaleY)
  if (s.skewXDeg) out.kx = fine(s.skewXDeg)
  if (s.skewYDeg) out.ky = fine(s.skewYDeg)
  if ((out.sx !== undefined || out.sy !== undefined || out.kx || out.ky) && s.algn)
    out.align = s.algn
  return out
}

export const strokeStyle = (s: RenderStroke): 'solid' | 'dashed' | 'dotted' | 'dash-dot' =>
  !s.dashPreset || s.dashPreset === 'solid'
    ? 'solid'
    : /^(sysDot|dot)$/.test(s.dashPreset)
      ? 'dotted'
      : /DashDot$|^dashDot$/i.test(s.dashPreset)
        ? 'dash-dot'
        : 'dashed'

/** a shape outline's gradient, cap, join and compound type (docs/spec/editors.md) */
export function strokeLook(s: RenderStroke): Partial<ShapeElement> {
  const g = s.gradient
  return {
    ...(s.dash && s.dashPreset
      ? { strokeDash: { preset: s.dashPreset, values: s.dash.map((v) => v / s.widthPx) } }
      : {}),
    ...(g && g.stops.length >= 2
      ? {
          strokeGradient: {
            type: 'linear' as const,
            angle: round((g.angleDeg + 90) % 360),
            stops: g.stops.map((st) => ({ color: css(st.color), offset: st.pos })),
          },
        }
      : {}),
    ...(s.cap === 'round' || s.cap === 'square' ? { strokeCap: s.cap } : {}),
    ...(s.join === 'bevel' || s.join === 'miter' ? { strokeJoin: s.join } : {}),
    ...(s.compound && s.compound !== 'sng' ? { strokeCompound: s.compound } : {}),
  }
}

/** glow, soft edges and reflection a box without a shape or picture cannot keep */
export function effects(node: ShapeRenderNode | PictureRenderNode, ctx: SlideContext) {
  if (node.glow) note(ctx, 'effect.glow', 'approx')
  if (node.reflection) note(ctx, 'effect.reflection', 'approx')
  if (node.softEdgePx) note(ctx, 'effect.soft-edge', 'approx')
}

/** PowerPoint's glow, soft edges and reflection as a shape's or picture's (schema 3) */
export function fxOf(node: ShapeRenderNode | PictureRenderNode): Effects {
  const r = node.reflection
  return {
    ...(node.glow ? { glow: { color: css(node.glow.color), size: round(node.glow.blurPx) } } : {}),
    ...(node.softEdgePx ? { softEdge: round(node.softEdgePx) } : {}),
    ...(r
      ? {
          reflection: {
            size: round(Math.min(1, Math.max(0, r.endPos))),
            distance: round(r.distPx),
            transparency: round(Math.min(1, Math.max(0, 1 - r.startAlpha))),
          },
        }
      : {}),
  }
}

// ── text ────────────────────────────────────────────────────────────────
