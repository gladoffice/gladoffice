// SPDX-License-Identifier: Apache-2.0
/**
 * What a fixed camera draws (docs/spec/fly-through.md, 13.4): each object's box in the frame's
 * px, shared by the live layer and the stills, and the still itself (SVG made without a canvas,
 * so the CLI makes it too). The looks' markup comes from the canvas's art hook (10.4).
 */
import type { CanvasElement } from '../../types'
import type { FixedFlyThrough } from '../../types-fly-through'
import type { Track } from '../track'
import { UNIT_FRAME } from '../canvas/camera'
import { canvasArt, sizedSvg } from '../canvas/paint'
import { lookOpacities, objectLooks, sceneAt, type FixedLook } from './scene'

/** the frame px of a unit and the left edge of the design frame, centred across `frame` (13.5) */
export function fixedPlace(
  track: Pick<Track, 'width' | 'height'>,
  frame: { width: number; height: number },
) {
  const unit = frame.height / UNIT_FRAME
  const design = (track.width / Math.max(1, track.height)) * UNIT_FRAME
  return { unit, left: frame.width / 2 - (design * unit) / 2 }
}

/** an element's box in frame px */
export function fixedBox(el: CanvasElement, place: { unit: number; left: number }) {
  return {
    left: place.left + el.x * place.unit,
    top: el.y * place.unit,
    width: Math.max(0, el.width) * place.unit,
    height: Math.max(0, el.height) * place.unit,
  }
}

/** a look's markup (empty without the art hook) */
export const lookSvg = (look: FixedLook) =>
  canvasArt()?.svg({ element: look.element }, look.key) ?? ''

/** every look of the fly-through, in drawing order (the fonts' and the runtime's data) */
export const flyThroughLooks = (flyThrough: FixedFlyThrough): FixedLook[] =>
  (flyThrough.objects ?? []).flatMap(objectLooks)

const n = (v: number) => String(Math.round(v * 100) / 100)
const esc = (s: string) => s.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * The scene's backdrop, the bottom of every fixed camera picture: its colour as SVG (the stills)
 * and as CSS (the layer, `fixedBackdropCss`); shared background layers draw over it, under the
 * objects (feat/fly-through-layers)
 */
const fixedBackdropSvg = (flyThrough: FixedFlyThrough) =>
  flyThrough.backdrop ? `<rect width="100%" height="100%" fill="${esc(flyThrough.backdrop)}"/>` : ''
export const fixedBackdropCss = (flyThrough: FixedFlyThrough) => flyThrough.backdrop ?? ''

/** the still at t: SVG markup, its viewBox the frame */
export async function fixedStillSvg(
  flyThrough: FixedFlyThrough,
  track: Track,
  t: number,
  size: { width: number; height: number },
  { backdrop = true }: { backdrop?: boolean } = {},
): Promise<string> {
  const place = fixedPlace(track, track)
  const body: string[] = []
  for (const at of sceneAt(flyThrough, track, t)) {
    const b = fixedBox(at.element, place)
    const opacities = lookOpacities(at.looks.map((l) => l.weight))
    const looks = at.looks
      .map(({ look }, i) => {
        const markup = opacities[i]! > 0 ? lookSvg(look) : ''
        if (!markup) return ''
        const o = opacities[i]! < 1 ? ` opacity="${n(opacities[i]!)}"` : ''
        return `<g${o}>${sizedSvg(markup, b.width, b.height)}</g>`
      })
      .join('')
    if (!looks) continue
    const turn = at.element.rotation
      ? ` rotate(${n(at.element.rotation)} ${n(b.width / 2)} ${n(b.height / 2)})`
      : ''
    const opacity = at.element.opacity < 1 ? ` opacity="${n(Math.max(0, at.element.opacity))}"` : ''
    body.push(`<g transform="translate(${n(b.left)} ${n(b.top)})${turn}"${opacity}>${looks}</g>`)
  }
  const art = canvasArt()
  const css = art?.css
    ? await art.css(flyThroughLooks(flyThrough).map((l) => ({ element: l.element })))
    : ''
  const style = css ? `<defs><style>${css}</style></defs>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${n(track.width)} ${n(track.height)}" width="${n(size.width)}" height="${n(size.height)}" overflow="hidden">${style}${backdrop ? fixedBackdropSvg(flyThrough) : ''}${body.join('')}</svg>`
}
