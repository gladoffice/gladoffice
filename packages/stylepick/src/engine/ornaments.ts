// SPDX-License-Identifier: Apache-2.0
/** Ornaments swapped like for like by kind (docs/spec/stylepick.md 5.8.6). */
import {
  NEUTRAL_FILTERS,
  type ArtboardDocument,
  type CanvasElement,
  type ImageElement,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import type { OrnamentPiece } from '../items/ornaments'
import type { ColourRole } from '../items/types'
import type { Roles } from './scheme'
import type { WriteCtx } from './text'

/** The fields an ornament keeps through every swap; everything else comes from the piece. */
const BASE = [
  'id',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'opacity',
  'locked',
  'master',
  'name',
  'link',
  'animation',
  'animations',
  'deco',
  'ornamentKind',
] as const

/** A kind the new set lacks: an invisible, hidden placeholder that keeps the box. */
export const BLANK: Partial<ShapeElement> = {
  type: 'shape',
  shapeId: 'rect',
  fill: 'transparent',
  strokeWidth: 0,
  hidden: true,
}

const n = (v: number) => String(Math.round(v * 100) / 100)

/** The piece's SVG in the page's colours, its root sized to `w` × `h`. */
function sized(svg: string, roles: Roles, w: number, h: number, extra = ''): string {
  const coloured = svg.replace(
    /var\(--role-([\w-]+)\)/g,
    (m, r: string) => roles[r as ColourRole] ?? m,
  )
  return coloured.replace(/<svg\b([^>]*)>/, (_, attrs: string) => {
    const kept = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, '')
    const fit = extra && !/preserveAspectRatio/.test(kept) ? ` ${extra}` : ''
    return `<svg${kept} width="${n(w)}" height="${n(h)}"${fit}>`
  })
}

/**
 * An edge piece repeated along the box's long side, one short side high, turned when needed:
 * one `<use>` per piece, not a `<pattern>` (WebKit rasterises a pattern's tile once per
 * picture and reuses it at every scale, so the canvas shows the page thumbnail's pixels).
 */
function tiled(svg: string, aspect: number, roles: Roles, w: number, h: number): string {
  const lying = w >= h
  const turned = lying !== aspect >= 1
  const short = lying ? h : w
  const long = short * (aspect >= 1 ? aspect : 1 / aspect)
  const [tw, th] = lying ? [long, short] : [short, long]
  const piece = turned
    ? `<g transform="translate(${n(tw)} 0) rotate(90)">${sized(svg, roles, th, tw)}</g>`
    : sized(svg, roles, tw, th)
  const step = Number(n(lying ? tw : th))
  const count = step > 0 ? Math.max(1, Math.ceil((lying ? w : h) / step - 1e-6)) : 1
  let uses = ''
  for (let i = 0; i < count; i++)
    uses += `<use href="#edge" ${lying ? 'x' : 'y'}="${n(i * step)}"/>`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}" height="${n(h)}" viewBox="0 0 ${n(w)} ${n(h)}">` +
    `<defs><g id="edge">${piece}</g></defs>${uses}</svg>`
  )
}

/**
 * The ornament the new set gives this element: a shape or an SVG picture in the box, or the
 * blank. Corners flip towards their own corner of the page (`offset`: the group's position).
 */
export function swapOrnament(
  el: CanvasElement,
  doc: ArtboardDocument,
  ctx: WriteCtx,
  offset = { x: 0, y: 0 },
): CanvasElement {
  const kind = el.ornamentKind
  if (!kind || el.custom?.length) return el
  const old = el as unknown as Record<string, unknown>
  const base: Record<string, unknown> = {}
  for (const k of BASE) if (old[k] !== undefined) base[k] = old[k]
  const flips: { flipH?: boolean; flipV?: boolean } = {}
  if (kind === 'corner') {
    base.rotation = 0
    flips.flipH = offset.x + el.x + el.width / 2 > doc.width / 2
    flips.flipV = offset.y + el.y + el.height / 2 > (ctx.page.height ?? doc.height) / 2
  } else {
    // only a set flip carries over: a picture's false and a shape's absent mean the same
    if (old.flipH === true) flips.flipH = true
    if (old.flipV === true) flips.flipV = true
  }
  const piece: OrnamentPiece | undefined = ctx.style.values.ornaments.pieces[kind]
  if (!piece) return { ...base, ...flips, ...BLANK } as CanvasElement
  if ('shape' in piece)
    return {
      ...base,
      ...flips,
      type: 'shape',
      shapeId: piece.shape,
      fill: ctx.roles[piece.role],
      strokeWidth: 0,
    } as CanvasElement
  const svg =
    kind === 'edge'
      ? tiled(piece.svg, piece.aspect, ctx.roles, el.width, el.height)
      : sized(
          piece.svg,
          ctx.roles,
          el.width,
          el.height,
          kind === 'frame' ? 'preserveAspectRatio="none"' : '',
        )
  const image: Partial<ImageElement> = {
    type: 'image',
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    naturalAspect: el.width / el.height,
    cropX: 0.5,
    cropY: 0.5,
    cropScale: 1,
    radius: 0,
    flipH: flips.flipH ?? false,
    flipV: flips.flipV ?? false,
    filters: { ...NEUTRAL_FILTERS },
  }
  return { ...base, ...image } as CanvasElement
}
