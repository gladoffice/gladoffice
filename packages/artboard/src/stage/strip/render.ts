// SPDX-License-Identifier: Apache-2.0
// The platformer written as SVG (docs/spec/slides-stage.md, 3.1): the shared definitions,
// each layer's markup and a whole still, every asset an `<image>` (a data URL) and pixel art
// `image-rendering: pixelated`. Strings only: a still is made without a canvas, in Node too.
import { escapeMarkup } from '@gladoffice/platform/escape'
import type { Piece, StripLayerName, StripScene, StripShot } from './world'
import { layerShift } from './world'

const n = (v: number) => String(Math.round(v * 100) / 100)

/** ids of the definitions, unique per mounted layer (`prefix`) */
export class StripIds {
  private readonly symbols = new Map<string, string>()
  constructor(readonly prefix: string) {}
  symbol(url: string): string {
    let id = this.symbols.get(url)
    if (!id) {
      id = `${this.prefix}a${this.symbols.size}`
      this.symbols.set(url, id)
    }
    return id
  }
  /** every picture used, as a symbol 1 × 1 that `<use>` stretches */
  defs(): string {
    return [...this.symbols]
      .map(
        ([url, id]) =>
          `<symbol id="${id}" viewBox="0 0 1 1" preserveAspectRatio="none"><image href="${escapeMarkup(url)}" width="1" height="1" preserveAspectRatio="none"/></symbol>`,
      )
      .join('')
  }
}

const PIXELATED = ' style="image-rendering:pixelated"'

/** one placed picture */
export function pieceMarkup(piece: Piece, ids: StripIds): string {
  const flip = piece.flip ? ` transform="translate(${n(2 * piece.x + piece.w)} 0) scale(-1 1)"` : ''
  const opacity = piece.opacity !== undefined ? ` opacity="${n(piece.opacity)}"` : ''
  return `<use href="#${ids.symbol(piece.url)}" x="${n(piece.x)}" y="${n(piece.y)}" width="${n(piece.w)}" height="${n(piece.h)}"${flip}${opacity}${piece.pixel ? PIXELATED : ''}/>`
}

/** a coin's pop as a transform about its middle */
export function popTransform(piece: Piece, pop: { scale: number }): string {
  const cx = piece.x + piece.w / 2
  const cy = piece.y + piece.h / 2
  return `translate(${n(cx)} ${n(cy)}) scale(${n(pop.scale)}) translate(${n(-cx)} ${n(-cy)})`
}

/** the sky: its gradient and backdrop, fixed */
export function skyMarkup(scene: StripScene, ids: StripIds): string {
  const [top, bottom] = scene.theme.sky
  const id = `${ids.prefix}sky`
  const backdrop = scene.backdrop
    ? `<image href="${escapeMarkup(scene.backdrop)}" width="${n(scene.W)}" height="${n(scene.H)}" preserveAspectRatio="xMidYMid slice"${scene.theme.style === 'pixel' ? PIXELATED : ''}/>`
    : ''
  return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="${n(scene.W)}" height="${n(scene.H)}" fill="url(#${id})"/>${backdrop}`
}

/** the ground's runs: pixel tiles, or a vector theme's band and edge */
export function groundMarkup(scene: StripScene, ids: StripIds): string {
  const { ground, H, groundY, tile } = scene
  const style = scene.theme.ground
  // the gaps' pits first, a little below the ground's top, under the runs' edges
  const out: string[] = scene.obstacles
    .filter((o) => o.role === 'gap')
    .map(
      (o) =>
        `<rect x="${n(o.left)}" y="${n(groundY + 0.03 * H)}" width="${n(o.right - o.left)}" height="${n(H - groundY)}" fill="${scene.theme.pit}"/>`,
    )
  if (style.kind === 'tiles' && scene.tiles) {
    const fill = `${ids.prefix}fill`
    out.push(
      `<defs><pattern id="${fill}" patternUnits="userSpaceOnUse" x="0" y="${n(groundY)}" width="${n(tile)}" height="${n(tile)}"><image href="${escapeMarkup(scene.tiles.fill)}" width="${n(tile)}" height="${n(tile)}"${PIXELATED}/></pattern></defs>`,
    )
    for (const run of ground) {
      const top = groundY - run.height
      out.push(
        `<rect x="${n(run.a)}" y="${n(top + tile)}" width="${n(run.b - run.a)}" height="${n(H - top)}" fill="url(#${fill})"/>`,
      )
      for (let x = run.a; x < run.b - 0.5; x += tile) {
        const column = Math.round(x / tile)
        const url =
          run.openLeft && x === run.a
            ? scene.tiles.left
            : run.openRight && x + tile >= run.b - 0.5
              ? scene.tiles.right
              : scene.tiles.top[
                  ((column % scene.tiles.top.length) + scene.tiles.top.length) %
                    scene.tiles.top.length
                ]!
        out.push(pieceMarkup({ url, x, y: top, w: tile, h: tile, pixel: true }, ids))
      }
    }
    return out.join('')
  }
  if (style.kind !== 'band') return ''
  const edge = style.edgeWidth * H
  const line = style.line ? Math.max(1.5, 0.004 * H) : 0
  // the bodies first, each reaching a pixel into a higher neighbour (where its own body
  // covers it) so no hairline shows where runs meet at any zoom; the deep band at one depth
  const deep = groundY + edge + (H - groundY) * 0.45
  for (const run of ground) {
    const top = groundY - run.height
    const a = run.openLeft ? run.a : run.a - 1
    const x = n(a)
    const w = n((run.openRight ? run.b : run.b + 1) - a)
    out.push(
      `<rect x="${x}" y="${n(top)}" width="${w}" height="${n(H - top + 1)}" fill="${style.fill}"/>`,
    )
    if (style.deep)
      out.push(
        `<rect x="${x}" y="${n(deep)}" width="${w}" height="${n(H - deep + 1)}" fill="${style.deep}"/>`,
      )
  }
  // then the edges, exactly over each run (neighbours' edges are at other heights)
  for (const run of ground) {
    const top = groundY - run.height
    const w = run.b - run.a
    out.push(
      `<rect x="${n(run.a)}" y="${n(top)}" width="${n(w)}" height="${n(edge)}" fill="${style.edge}"/>`,
    )
    if (style.line) {
      out.push(
        `<rect x="${n(run.a)}" y="${n(top - line / 2)}" width="${n(w)}" height="${n(line)}" fill="${style.line}"/>`,
      )
      for (const [open, x] of [
        [run.openLeft, run.a],
        [run.openRight, run.b - line],
      ] as const)
        if (open)
          out.push(
            `<rect x="${n(x)}" y="${n(top)}" width="${n(line)}" height="${n(H - top + 1)}" fill="${style.line}"/>`,
          )
    }
  }
  return out.join('')
}

/** a layer's static content (the near layer's ground and items; coins in their pop groups) */
export function layerContent(
  scene: StripScene,
  layer: Exclude<StripLayerName, 'sky'>,
  ids: StripIds,
  shot?: StripShot,
): string {
  const parts: string[] = []
  if (layer === 'near') parts.push(groundMarkup(scene, ids))
  for (const piece of scene.layers[layer]) {
    if (piece.coin) {
      const pop = shot?.coins[piece.coin]
      const look = pop ? ` transform="${popTransform(piece, pop)}" opacity="${n(pop.opacity)}"` : ''
      parts.push(`<g data-coin="${escapeMarkup(piece.coin)}"${look}>${pieceMarkup(piece, ids)}</g>`)
    } else parts.push(pieceMarkup(piece, ids))
  }
  return parts.join('')
}

/** the hero's picture's attributes at a shot (its `href` is the frame's picture) */
export function heroAttrs(hero: Piece): Record<string, string> {
  const attrs: Record<string, string> = {
    href: hero.url,
    x: n(hero.x),
    y: n(hero.y),
    width: n(hero.w),
    height: n(hero.h),
  }
  if (hero.flip) attrs.transform = `translate(${n(2 * hero.x + hero.w)} 0) scale(-1 1)`
  if (hero.pixel) attrs.style = 'image-rendering:pixelated'
  return attrs
}

/** the hero's picture at a shot */
export function heroMarkup(shot: StripShot): string {
  if (!shot.hero) return ''
  const attrs = Object.entries(heroAttrs(shot.hero))
    .map(([name, value]) => ` ${name}="${escapeMarkup(value)}"`)
    .join('')
  return `<image data-hero="" preserveAspectRatio="none"${attrs}/>`
}

/** the whole stage at a shot as one SVG document, `size` on the page */
export function stillSvg(
  scene: StripScene,
  shot: StripShot,
  size: { width: number; height: number },
  light = false,
): string {
  const ids = new StripIds('s')
  const sky = skyMarkup(scene, ids)
  const layers = (['far', 'mid', 'near', 'front'] as const).map((layer) => {
    const content =
      layerContent(scene, layer, ids, shot) + (layer === 'near' ? heroMarkup(shot) : '')
    return `<g transform="translate(${n(layerShift(layer, shot.camX, light))} 0)">${content}</g>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(scene.W)} ${n(scene.H)}" width="${n(size.width)}" height="${n(size.height)}" preserveAspectRatio="xMidYMid slice" overflow="hidden"><defs>${ids.defs()}</defs>${sky}${layers.join('')}</svg>`
}
