// SPDX-License-Identifier: Apache-2.0
/**
 * The depth road's scenery at a driver value (docs/spec/fly-through.md, 3.3): the light
 * field to draw, its camera the road's. A theme's layers ride with the camera while their
 * rings, waves and dust stay still in the world, so the scenery never ends; a fly-through's own
 * `field` stands in the world as written and only gets the road's camera. Pure and Node-safe.
 */
import type { FieldCamera, FieldLayer, LightField } from '../../types-lightfield'
import type { RoadFlyThrough } from '../../types-fly-through'
import type { Track } from '../track'
import { fieldCamera, type RoadCamera } from './camera'
import { cameraAt } from './space'
import { roadThemes } from '../theme-registry'

/** a dust layer is drawn in this many cells along the road, each its own slot of layers */
const CELLS = 3
/** a dust cell's length per radius of its sphere (over 1: a dropped cell is behind the camera) */
const CELL_PER_RADIUS = 1.25

/** the light field's clock at t: a second a stop (twinkle and flow) */
export const sceneMs = (t: number) => Math.max(0, t) * 1000

/** a third of the strands and specks (the light mode, 2.6) */
const third = (n: number | undefined, fallback: number) =>
  Math.max(1, Math.round((n ?? fallback) / 3))

/** a theme layer placed for the camera (see the module's note) */
function follow(layer: FieldLayer, cam: RoadCamera): FieldLayer {
  const placed: FieldLayer = {
    ...layer,
    x: (layer.x ?? 0) + cam.x,
    z: (layer.z ?? 0) + cam.z,
  }
  if (layer.kind !== 'strands') return placed
  if (layer.form === 'grid') {
    // the rings travel towards +z by phase: as far as the layer moved, so they stand still
    placed.phase = (layer.phase ?? 0) + cam.travel
  } else if (layer.form === 'tunnel') {
    // the waves and the twist are read along the layer: shifted back by its move
    placed.phase = (layer.phase ?? 0) + 0.0042 * (layer.freq ?? 1) * placed.z!
    placed.spin = (layer.spin ?? 0) + ((layer.twist ?? 0) * placed.z!) / 1000
  }
  return placed
}

/**
 * A dust layer as CELLS layers, each a sphere of specks in a cell of the road ahead: cell k
 * always in slot k mod CELLS (so always the same specks), the farthest fading in as it
 * comes, the nearest dropped once it is wholly behind the camera.
 */
function dustCells(layer: FieldLayer, cam: RoadCamera): FieldLayer[] {
  const radius = layer.radius ?? 300
  const cell = Math.max(1, radius * CELL_PER_RADIUS)
  // the camera's place along the road, from the first stop
  const p = -cam.z
  const near = Math.floor(p / cell)
  const comes = p / cell - near
  const slots: FieldLayer[] = []
  for (let j = 0; j < CELLS; j++) {
    // the cell in slot j: the one of near … near + CELLS − 1 that is j mod CELLS
    const k = near + ((((j - near) % CELLS) + CELLS) % CELLS)
    const fade = k === near + CELLS - 1 ? comes : 1
    slots.push({
      ...layer,
      x: (layer.x ?? 0) + cam.x,
      z: -k * cell,
      alpha: (layer.alpha ?? 0.5) * fade,
    })
  }
  return slots
}

/** the light field the road draws at t (`light`: the light mode) */
export function sceneField(
  flyThrough: RoadFlyThrough,
  track: Track,
  t: number,
  light = false,
): LightField {
  const cam = cameraAt(track, t, flyThrough)
  return themeField(flyThrough, cam, fieldCamera(cam), light)
}

/**
 * A theme's (or a fly-through's own) light field seen by `camera`, its layers riding with `cam`
 * (the road's, or a space camera's place and distance travelled): the road and the space
 * draw their scenery with it (docs/spec/fly-through.md, 3.3 and 9.4)
 */
export function themeField(
  flyThrough: Pick<RoadFlyThrough, 'theme' | 'field' | 'seed'>,
  cam: RoadCamera,
  camera: FieldCamera,
  light = false,
): LightField {
  const own = flyThrough.field
  let field: LightField
  if (own) field = { ...own, camera: { ...own.camera, ...camera } }
  else {
    const theme = roadThemes.of(flyThrough.theme).field
    const layers = theme.layers.flatMap((l) =>
      l.kind === 'dust' && !l.from ? dustCells(l, cam) : [follow(l, cam)],
    )
    field = { ...theme, seed: flyThrough.seed ?? theme.seed, camera, layers }
  }
  if (!light) return field
  return {
    ...field,
    bloom: 0,
    layers: field.layers.map((l) =>
      l.kind === 'glow' ? l : { ...l, count: third(l.count, l.kind === 'dust' ? 400 : 120) },
    ),
  }
}
