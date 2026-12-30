// SPDX-License-Identifier: Apache-2.0
// The platformer's world laid out once per fly-through and frame (docs/spec/fly-through.md, 3.1):
// the background layers (section 11), the lane's pieces, the ground's runs, the items at their
// world places, the jump arcs and the hero's picture. Pure and Node-safe; `render.ts` writes
// it as SVG.
import { fnv1a, mulberry32 } from '../../animation/random'
import type { StripItem, StripLayer, StripRole, StripFlyThrough } from '../../types-fly-through'
import { worldAt } from '../driver'
import {
  IDENTITY,
  placeLayers,
  sized,
  type Mat,
  type Piece,
  type PlacedLayer,
} from '../layers/place'
import type { Track } from '../track'
import { assetUrl } from './assets'
import { heroArt, heroFrameUrl, type HeroArt } from './hero'
import { coinPop, feetAt, heroPose, jumpArcs, type Arc, type Obstacle } from './jump'
import type { StripTheme } from './themes'
import { stripThemes } from '../theme-registry'

export type { Piece }
export type StripLayerName = 'sky' | StripLayer

/** each layer's share of the camera's move */
export const PARALLAX: Record<StripLayerName, number> = {
  sky: 0,
  far: 0.15,
  mid: 0.45,
  near: 1,
  front: 1.25,
}

/** a lane group's shift on the frame for the camera at world x (light mode: the far props stand) */
export const layerShift = (layer: StripLayerName, camX: number, light = false) =>
  layer === 'far' && light ? 0 : -camX * PARALLAX[layer]

/** a background layer's matrix for the camera at world x (12.2; light mode: it stands) */
export const backMatrix = (depth: number, camX: number, light = false): Mat =>
  light ? IDENTITY : [1, 0, 0, 1, -camX * depth || 0, 0]

/** the ground line on the frame, absent 0.84 of its height */
export const groundShare = (flyThrough: StripFlyThrough) =>
  Math.min(0.95, Math.max(0.5, flyThrough.ground ?? 0.84))

/** page px per art pixel, a whole number 2–8, absent 4 */
export const pixelScale = (flyThrough: StripFlyThrough) =>
  Math.min(8, Math.max(2, Math.round(flyThrough.scale ?? 4)))

/** a run of ground at one height (up from the ground line, px) */
export interface GroundRun {
  a: number
  b: number
  height: number
  /** the neighbour on that side is lower or missing: the top row ends there */
  openLeft: boolean
  openRight: boolean
}

export interface StripScene {
  flyThrough: StripFlyThrough
  theme: StripTheme
  track: Track
  W: number
  H: number
  groundY: number
  scale: number
  /** the pixel tile's side (pixel themes) */
  tile: number
  /** the world's ends: the camera's frame starts between `min` and `max − W` */
  min: number
  max: number
  /** the lane's pieces by group: the items and the theme's lane pieces */
  layers: Record<Exclude<StripLayerName, 'sky'>, Piece[]>
  /** the fly-through's background layers (12) */
  back: PlacedLayer[]
  ground: GroundRun[]
  /** images of the ground's tiles by role (pixel), with their art size */
  tiles?: { top: string[]; fill: string; left: string; right: string }
  obstacles: Obstacle[]
  arcs: Arc[]
  coins: { id: string; left: number; right: number }[]
  /** each drawn item's box in the world (y down from the frame's top), by id */
  boxes: Record<string, { x: number; y: number; w: number; h: number; layer: StripLayer }>
  hero: { art: HeroArt; h: number } | null
}

const svgOf = (flyThrough: StripFlyThrough, id: string | undefined) =>
  id ? flyThrough.assets?.[id] : undefined

/** a piece's drawn size on a frame `H` tall (to centre a dropped piece on the pointer) */
export function pieceSize(
  flyThrough: StripFlyThrough,
  role: StripRole,
  asset: string | undefined,
  H: number,
) {
  const theme = stripThemes.of(flyThrough.theme)
  const svg = svgOf(
    flyThrough,
    asset ?? (role === 'step' || role === 'gap' ? undefined : theme.pieces[role][0]),
  )
  if (!svg) return { w: 0.12 * H, h: 0.1 * H }
  return sized(svg, pixelScale(flyThrough), (theme.sizes?.[role] ?? 0.1) * H)
}

/** the world x of each stop's frame's left edge */
const stopAt = (track: Track) => new Map(track.stops.map((s) => [s.id, s.at]))

/** the ground's runs over [from, to] from the steps and gaps */
function groundRuns(obstacles: Obstacle[], from: number, to: number): GroundRun[] {
  const cuts = [from, to]
  for (const o of obstacles) if (o.role === 'step' || o.role === 'gap') cuts.push(o.left, o.right)
  const xs = [...new Set(cuts.filter((x) => x >= from && x <= to))].sort((a, b) => a - b)
  const spans: { a: number; b: number; height: number | null }[] = []
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i]!
    const b = xs[i + 1]!
    const m = (a + b) / 2
    const gap = obstacles.some((o) => o.role === 'gap' && m >= o.left && m < o.right)
    let height: number | null = gap ? null : 0
    if (!gap)
      for (const o of obstacles)
        if (o.role === 'step' && m >= o.left && m < o.right) height = Math.max(height!, o.top)
    const last = spans[spans.length - 1]
    if (last && last.height === height) last.b = b
    else spans.push({ a, b, height })
  }
  return spans.flatMap((s, i) => {
    if (s.height === null) return []
    const lower = (n: (typeof spans)[number] | undefined) =>
      !n || n.height === null || n.height < s.height!
    return [
      {
        a: s.a,
        b: s.b,
        height: s.height,
        openLeft: lower(spans[i - 1]),
        openRight: lower(spans[i + 1]),
      },
    ]
  })
}

const DEFAULT_SPAN: Partial<Record<StripRole, [number, number]>> = {
  // in tiles (pixel) or shares of the frame's height (vector): width, height
  step: [5, 2],
  gap: [3, 0],
}

/** the fly-through laid out on a frame `track.width` × `track.height` */
export function stripScene(flyThrough: StripFlyThrough, track: Track): StripScene {
  const theme = stripThemes.of(flyThrough.theme)
  const W = track.width
  const H = track.height
  const groundY = groundShare(flyThrough) * H
  const scale = pixelScale(flyThrough)
  const pixelTheme = theme.style === 'pixel'
  const tile = 16 * scale
  const min = -W
  const max = track.length + 2 * W
  const at = stopAt(track)
  const scene: StripScene = {
    flyThrough,
    theme,
    track,
    W,
    H,
    groundY,
    scale,
    tile,
    min,
    max,
    layers: { far: [], mid: [], near: [], front: [] },
    back: [],
    ground: [],
    obstacles: [],
    arcs: [],
    coins: [],
    boxes: {},
    hero: null,
  }
  // what the camera can show of a layer moving at `f` of it
  const range = (f: number): [number, number] => [min * f - W * 0.1, (max - W) * f + W * 1.1]

  // the hero first: its height measures the jumps
  const heroSvg =
    flyThrough.hero === null ? undefined : svgOf(flyThrough, flyThrough.hero?.asset ?? theme.hero)
  if (heroSvg) {
    const art = heroArt(heroSvg)
    let h: number
    if (art.pixel) {
      // drawn in the world's own pixels; a set height in whole multiples of them
      const unit = art.tall * scale
      h = flyThrough.hero?.height
        ? Math.max(1, Math.round(flyThrough.hero.height / unit)) * unit
        : unit
    } else h = flyThrough.hero?.height ?? 0.22 * H
    scene.hero = { art, h }
  }
  const heroH = scene.hero?.h ?? 0.22 * H

  // the items
  const snap = (v: number) => (pixelTheme ? Math.round(v / tile) * tile : v)
  for (const item of flyThrough.items ?? []) {
    const left = at.get(item.stop)
    if (left === undefined) continue
    placeItem(scene, item, left, snap)
  }
  // a swimmer stays on the surface: no jumps (a step still raises the ground)
  scene.arcs = theme.swim ? [] : jumpArcs(scene.obstacles, heroH)
  scene.ground = groundRuns(scene.obstacles, min, max)
  if (theme.ground.kind === 'tiles') {
    const url = (id: string) => (svgOf(flyThrough, id) ? assetUrl(svgOf(flyThrough, id)!) : '')
    scene.tiles = {
      top: theme.ground.top.map(url),
      fill: url(theme.ground.fill),
      left: url(theme.ground.left),
      right: url(theme.ground.right),
    }
  }

  // the background layers, standing on the ground line
  scene.back = placeLayers(
    flyThrough.layers,
    flyThrough.assets,
    { width: W, height: H, base: groundY, pixelScale: scale, seed: flyThrough.seed },
    (depth) => {
      const [u0, u1] = range(depth)
      return { x: u0, y: -0.1 * H, w: u1 - u0, h: 1.2 * H }
    },
  )
  // the theme's lane pieces, from the seed
  const random = mulberry32(fnv1a(`${flyThrough.seed ?? 1}:${theme.id}`))
  for (const scatter of theme.lane) {
    const [u0, u1] = range(1)
    for (
      let x = u0 + random() * scatter.every;
      x < u1;
      x += scatter.every * (0.6 + random() * 0.8)
    ) {
      const svg = svgOf(flyThrough, scatter.assets[Math.floor(random() * scatter.assets.length)])
      const lift = scatter.lift[0] + random() * (scatter.lift[1] - scatter.lift[0])
      if (!svg) continue
      const size = sized(svg, scale, scatter.height && scatter.height * H)
      const piece = { url: assetUrl(svg), x: snap(x), y: groundY - lift * H - size.h, ...size }
      // nothing scattered on the hero's lane stands in a gap or on a step
      if (
        scene.obstacles.some(
          (o) =>
            (o.role === 'gap' || o.role === 'step') &&
            piece.x + piece.w > o.left &&
            piece.x < o.right,
        )
      )
        continue
      scene.layers.near.push(piece)
    }
  }
  return scene
}

/** a front piece never covers the middle half of the frame's height */
function frontClamp(layer: StripLayer, piece: Piece, H: number): Piece {
  if (layer !== 'front' || piece.y >= 0.75 * H) return piece
  return { ...piece, y: 0.75 * H }
}

function placeItem(scene: StripScene, item: StripItem, left: number, snap: (v: number) => number) {
  const { flyThrough, theme, H, groundY, scale, tile } = scene
  const pixelTheme = theme.style === 'pixel'
  const layer = item.role === 'prop' ? (item.layer ?? 'near') : 'near'
  // at rest at its stop, an item stands `dx` from the frame's left edge, whatever its layer
  const x = snap(left * PARALLAX[layer] + item.dx)
  // a pixel block floats a whole number of tiles up
  const y = item.role === 'block' ? snap(item.y ?? 0) : (item.y ?? 0)
  if (item.role === 'step' || item.role === 'gap') {
    const [dw, dh] = DEFAULT_SPAN[item.role]!
    const w = Math.max(
      pixelTheme ? tile : 1,
      snap(item.w ?? (pixelTheme ? dw * tile : dw * 0.12 * H)),
    )
    const h =
      item.role === 'gap'
        ? 0
        : Math.max(pixelTheme ? tile : 1, snap(item.h ?? (pixelTheme ? dh * tile : 0.1 * H)))
    scene.obstacles.push({ role: item.role, left: x, right: x + w, bottom: 0, top: h })
    const band = item.role === 'gap' ? 0.06 * H : h
    scene.boxes[item.id] = { x, y: groundY - h, w, h: band, layer: 'near' }
    return
  }
  const id = item.asset ?? theme.pieces[item.role][0]
  const svg = svgOf(flyThrough, id)
  if (!svg) return
  const size = sized(svg, scale, item.h ?? (theme.sizes?.[item.role] ?? 0.1) * H, item.w)
  const piece = frontClamp(layer, { url: assetUrl(svg), x, y: groundY - y - size.h, ...size }, H)
  if (item.role === 'coin') piece.coin = item.id
  scene.boxes[item.id] = { x: piece.x, y: piece.y, w: piece.w, h: piece.h, layer }
  scene.layers[layer].push(piece)
  if (item.role === 'coin') scene.coins.push({ id: item.id, left: x, right: x + size.w })
  if (item.role !== 'prop')
    scene.obstacles.push({
      role: item.role,
      left: x,
      right: x + size.w,
      bottom: y,
      top: y + size.h,
    })
}

/** what changes with t: the camera, the hero's place, pose and picture, the coins' pops */
export interface StripShot {
  camX: number
  hero: Piece | null
  coins: Record<string, { scale: number; opacity: number }>
}

/** the scene at driver t; `dir` is the way the camera travels (0 at rest) */
export function stripShot(scene: StripScene, t: number, dir: -1 | 0 | 1): StripShot {
  const camX = worldAt(scene.track, t)
  const coins: StripShot['coins'] = {}
  const heroX = camX + scene.W / 2
  const H = scene.hero?.h ?? 0.22 * scene.H
  for (const coin of scene.coins) coins[coin.id] = coinPop(heroX, coin, H)
  let hero: Piece | null = null
  if (scene.hero) {
    const { art, h } = scene.hero
    const pose = heroPose(scene.arcs, scene.obstacles, heroX, h, dir)
    const feet = scene.groundY - feetAt(scene.arcs, scene.obstacles, heroX)
    const k = h / art.tall
    const w = art.box[2] * k
    // the hero stands on heroX facing the way it walks (mirrored about its picture's middle)
    const middle = (art.middle - art.box[0]) * k
    hero = {
      url: heroFrameUrl(art, scene.flyThrough.hero ?? { asset: '' }, pose, heroX, h),
      x: heroX - (dir < 0 ? w - middle : middle),
      y: feet - (art.ground - art.box[1]) * k,
      w,
      h: art.box[3] * k,
      pixel: art.pixel,
      flip: dir < 0,
    }
  }
  return { camX, hero, coins }
}
