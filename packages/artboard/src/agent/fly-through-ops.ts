// SPDX-License-Identifier: Apache-2.0
/**
 * The fly-through's ops (docs/spec/fly-through.md, 6): a design op group (`fly-through`) on
 * decks and website pages. DOM-free: every edit is a `fly-through/edit.ts` function, run inside
 * the batch (one undo step in the app); the result passes the reader's `sanitizeFlyThrough`.
 */
import { z } from 'zod'
import { didYouMean, OpError, type GuideTopic } from '@gladoffice/platform/op-catalog'
import { glbBounds, glbBytes, glbJson } from '@gladoffice/scene3d-core/embed'
import type { ArtboardDocument, CanvasElement } from '../types'
import type {
  CanvasDecoration,
  CanvasFlyThrough,
  FixedFlyThrough,
  SpaceFlyThrough,
  FlyThrough,
  FlyThroughKind,
} from '../types-fly-through'
import { resolveKind } from '../export/html/kind'
import { isEasingId } from '../animation/easing'
import {
  addStripItem,
  docHoldsFlyThrough,
  removeStripItem,
  setFlyThrough,
  setFlyThroughStop,
  setStripItem,
  flyThroughOf,
  flyThroughStops,
  unknownFlyThroughOf,
  type FlyThroughTarget,
} from '../fly-through/edit'
import { defined, isFlyThroughGlb, sanitizeFlyThrough } from '../fly-through/sanitize'
import { arrangeBoards } from '../fly-through/canvas/arrange'
import {
  addCanvasDecoration,
  removeCanvasDecoration,
  setCanvasBoard,
  setCanvasDecoration,
} from '../fly-through/canvas/edit'
import {
  addFixedObject,
  removeFixedObject,
  setFixedElement,
  setFixedState,
} from '../fly-through/fixed/edit'
import { layerDepth } from '../fly-through/layers/depth'
import { applyPreset, setLayers } from '../fly-through/layers/edit'
import { LAYER_PRESETS, layerAssetIds } from '../fly-through/layers/presets'
import { cleanLayers } from '../fly-through/layers/sanitize'
import type { ReadAsset } from '../fly-through/strip/choose'
import { elementProblem } from '../export/glad-strict'
import { FLY_THROUGH_KIND_NAMES } from '../fly-through/names'
import { FLY_THROUGH_STYLES } from '../fly-through/styles'
import { CITIES } from '../fly-through/space/cities'
import { findPlace, searchPlaces } from '../fly-through/space/places'
import { earthRadiusAt, objectPoses } from '../fly-through/space/motion'
import { cleanSpaceStop } from '../fly-through/space/sanitize'
import { flyThroughTrack, type FlyThroughStopRef } from '../fly-through/track'
import { uid } from '../utils/id'
import { pageIndex, pageRef, type OpRecord } from './op-common'
import {
  dropDesignOpGroup,
  newElementOf,
  registerDesignOpGroup,
  type DesignOpGroup,
} from './design-ops'

const page = pageRef
  .optional()
  .describe('a website: the page whose fly-through it is; a deck or a video ignores it')
const stop = z
  .string()
  .describe(
    "the stop: a slide's or a scene's page id (a deck, a video) or a section's element id (a website page)",
  )
const nullable = <T extends z.ZodType>(t: T) => t.nullable().optional()
const KINDS = ['strip', 'model', 'road', 'space', 'canvas', 'fixed'] as const
const PRESET_IDS = LAYER_PRESETS.map(({ id }) => id)
const lightField = z.record(z.string(), z.unknown())
const motion = z.enum(['straight', 'spin', 'bounce', 'burst'])
const pose = z.object({
  x: z
    .number()
    .min(-50000)
    .max(50000)
    .describe("the object's centre from the slide's left, px, -50000 to 50000"),
  y: z
    .number()
    .min(-50000)
    .max(50000)
    .describe("the object's centre from the slide's top, px, -50000 to 50000"),
  size: z.number().positive().max(50000).describe('its diameter on the slide, px, up to 50000'),
  rx: z
    .number()
    .min(-3600)
    .max(3600)
    .describe('turn about X, degrees, -3600 to 3600 (X then Y then Z)'),
  ry: z.number().min(-3600).max(3600).describe('turn about Y, degrees, -3600 to 3600'),
  rz: z.number().min(-3600).max(3600).describe('turn about Z, degrees, -3600 to 3600'),
})
const WORLD_LIMIT = 10_000_000
const MAX_OBJECTS = 24
const MAX_GLB_CHARS = 30 * 1024 * 1024
const coordinate = z.number().min(-WORLD_LIMIT).max(WORLD_LIMIT).describe('world units')
const worldPoint = z.tuple([coordinate, coordinate, coordinate])
const distance = z.number().min(0).max(WORLD_LIMIT).describe('world units')
const angle = z.number().min(-3600).max(3600).describe('degrees')
const spacePose = z.object({
  at: worldPoint.describe('centre [x, y, z], one unit per px of a 1080 px high frame'),
  turn: z
    .tuple([angle, angle, angle])
    .optional()
    .describe('degrees, X then Y then Z, default [0, 0, 0]'),
  scale: z
    .number()
    .min(0.01)
    .max(100)
    .optional()
    .describe('scale relative to the frame, default 1'),
})
const view = z.object({
  eye: worldPoint.describe("the camera's position [x, y, z] in world units"),
  target: worldPoint.describe('where it looks [x, y, z] in world units'),
  fov: z
    .number()
    .min(10)
    .max(100)
    .optional()
    .describe('vertical field of view, degrees, default 42'),
  roll: angle.optional().describe("degrees about the line of sight, default the board's up"),
})
const name = z.string().max(256).optional()
const globe = z.object({
  lat: z.number().min(-90).max(90).describe('latitude in degrees'),
  lon: z.number().describe('longitude in degrees, any value, wrapped to -180 through 180'),
  alt: distance.optional().describe('height above the surface in world units'),
  name,
})
const color = z.string().max(64).optional()
const fog = z
  .object({ near: distance, far: distance, color })
  .refine(({ near, far }) => far > near, { path: ['far'], message: 'must be greater than near' })
const spaceEnvironment = z.object({
  theme: z.string().optional().describe('a road theme id'),
  field: lightField.optional().describe("a light field replacing the theme's"),
  sky: z.enum(['day', 'dusk', 'night', 'space']).optional(),
  stars: z.number().min(0).max(1).optional().describe('star density, a fraction 0-1, default 0'),
  fog: nullable(fog).describe('near and far in world units, or null to turn fog off'),
  clouds: z
    .array(
      z.object({
        kind: z.enum(['puffs', 'particles']),
        count: z.number().min(1).max(5000).optional().describe('number of clouds, 1 to 5000'),
        spread: worldPoint.optional(),
        at: worldPoint.optional(),
        color,
      }),
    )
    .max(8)
    .optional(),
  light: z
    .object({
      sun: worldPoint.optional(),
      intensity: z.number().min(0).max(10).optional().describe('a multiplier, 0 to 10'),
    })
    .optional()
    .describe('key light direction and intensity'),
})
const spin = z
  .number()
  .min(-3600)
  .max(3600)
  .optional()
  .describe('degrees per second about its own Y')
const spaceObject = z
  .object({
    body: z
      .enum([
        'sun',
        'mercury',
        'venus',
        'earth',
        'moon',
        'mars',
        'jupiter',
        'saturn',
        'uranus',
        'neptune',
      ])
      .optional()
      .describe('a built-in body, one of each; the Sun lights the others'),
    src: z.string().optional().describe('a self-contained GLB data URL'),
    name,
    pose: spacePose,
    spin,
    orbit: z.boolean().optional().describe('a body: draw its orbit about the Sun'),
  })
  .refine(({ body, src }) => (body === undefined) !== (src === undefined), {
    message: 'give exactly one of body or src',
  })
const ROLES = ['coin', 'block', 'hazard', 'step', 'gap', 'prop'] as const
const itemFields = {
  dx: z
    .number()
    .min(-1_000_000)
    .max(1_000_000)
    .describe("px from the stop's frame's left edge to the item's left edge, -1000000 to 1000000"),
  role: z.enum(ROLES),
  asset: z.string().optional().describe("an id in the fly-through's assets; absent: the theme's piece"),
  w: z
    .number()
    .positive()
    .max(50000)
    .optional()
    .describe("width, px, up to 50000; absent: the piece's"),
  h: z
    .number()
    .positive()
    .max(50000)
    .optional()
    .describe("height, px, up to 50000; absent: the piece's"),
  y: z
    .number()
    .min(-50000)
    .max(50000)
    .optional()
    .describe('px above the ground line (coins, floating blocks), -50000 to 50000, default 0'),
  layer: z.enum(['far', 'mid', 'near', 'front']).optional().describe('props only'),
}

/** `strip: a, b; model: c, d`: the recommended styles of every kind that has a name (fly-through/styles.ts) */
function flyThroughStyleLines(): string {
  return (Object.keys(FLY_THROUGH_KIND_NAMES) as FlyThroughKind[])
    .map((k) => `${k}: ${FLY_THROUGH_STYLES[k].join(', ')}`)
    .join('; ')
}

const board = z.object({
  x: z
    .number()
    .min(-1e6)
    .max(1e6)
    .describe("the board's centre on the plane, units (1 unit = 1 px of a 1080 px high slide)"),
  y: z.number().min(-1e6).max(1e6),
  rotation: z.number().min(-180).max(180).optional().describe('degrees clockwise'),
  scale: z.number().min(0.05).max(20).optional().describe("of the slide's size, default 1"),
  fill: z.string().max(64).optional().describe("the board's card colour"),
  shape: z.string().optional().describe('the board card: rounded, rect, circle or none'),
})
const lift = z
  .number()
  .min(0)
  .max(1000)
  .describe(
    'canvas: units above the plane (parallax and a shadow with depth), 0 to 1000, default 0',
  )
  .optional()
const decorationElement = z
  .record(z.string(), z.unknown())
  .describe('canvas: an element as addElement takes it, its box in plane units')
const fixedState = z.object({
  x: z.number().min(-1e6).max(1e6).optional().describe('units, -1000000 to 1000000'),
  y: z.number().min(-1e6).max(1e6).optional().describe('units, -1000000 to 1000000'),
  width: z.number().min(0).max(1e6).optional().describe('units, 0 to 1000000'),
  height: z.number().min(0).max(1e6).optional().describe('units, 0 to 1000000'),
  rotation: z.number().min(-3600).max(3600).optional().describe('degrees clockwise'),
  opacity: z.number().min(0).max(1).optional().describe('a fraction 0-1'),
  fill: z.string().max(64).optional().describe("a shape's fill colour here"),
  color: z.string().max(64).optional().describe("a text's colour here"),
})
const canvasFields = {
  plane: z.string().max(64).optional().describe("canvas: the plane's colour"),
  card: z
    .object({
      fill: z.string().max(64).optional(),
      radius: z.number().min(0).max(2000).optional().describe('corner radius in px, 0 to 2000'),
      shadow: z.boolean().optional(),
    })
    .nullable()
    .optional()
    .describe("canvas: the boards' cards; null: none"),
  depth: z
    .object({ tilt: z.number().min(0).max(20).optional().describe('degrees, 0 to 20') })
    .nullable()
    .optional()
    .describe('canvas: slight depth, the plane leaning up to tilt degrees in flight; null: flat'),
  tiltAtRest: z.boolean().optional().describe('canvas: keep the lean at the stops too'),
}

const FLY_THROUGH_OP_SCHEMAS = {
  setFlyThrough: z
    .object({
      op: z.literal('setFlyThrough'),
      kind: z
        .enum(KINDS)
        .nullable()
        .describe(
          'strip: Platformer; model: 3D object; road: Depth road; space: 3D space (slides as boards anywhere in a 3D world, the camera flying between their views); canvas: Canvas; fixed: Fixed camera (one scene in a locked frame, its objects with a state per slide, tweened as Morph tweens); null removes the fly-through',
        ),
      theme: z
        .string()
        .optional()
        .describe('strip and road: the theme id; space: environment.theme'),
      hero: nullable(z.string()).describe(
        "strip: the hero's asset id (in the fly-through's assets); null: none",
      ),
      ground: z
        .number()
        .min(0.5)
        .max(0.95)
        .optional()
        .describe('strip: the ground line, a share of the height from the top'),
      src: z.string().optional().describe('model: the GLB as data:model/gltf-binary;base64,…'),
      field: lightField.optional().describe("road: a light field replacing the theme's"),
      foreground: nullable(z.enum(['skis', 'car'])).describe(
        "road: a landscape theme's first-person view",
      ),
      show: z
        .enum(['all', 'fade'])
        .optional()
        .describe('space: which boards show besides the current one, default all'),
      environment: spaceEnvironment
        .optional()
        .describe('space: the environment, default a night theme on a new space'),
      follow: z
        .number()
        .min(0)
        .max(30)
        .optional()
        .describe('space: maximum degrees the camera turns toward its direction of travel'),
      backdrop: z
        .string()
        .max(64)
        .optional()
        .describe('fixed: the colour behind the scene objects'),
      ...canvasFields,
      layers: nullable(z.array(z.record(z.string(), z.unknown()))).describe(
        'replace the background layers, back to front (up to 12); null removes them. Give each layer one of src (PNG, JPEG or WebP data URL), asset (an SVG id already in the fly-through), colors (one colour or a gradient) or pieces ({assets, every, height?, lift}), with depth (0–2), repeat and align as needed.',
      ),
      preset: z
        .enum(PRESET_IDS)
        .optional()
        .describe('fill the background layers and copy their SVGs; takes precedence over layers'),
      page,
    })
    .describe(
      `Add, replace or remove the fly-through: a scene behind the whole deck (or website page) with a camera stop per slide (section); the same kind keeps its stops and items (one undo step). Styles that suit a kind (style ids, best fit first; advice, any style works): ${flyThroughStyleLines()}. Recipes per kind: guide topic fly-through-recipes.`,
    ),
  setFlyThroughStop: z
    .object({
      op: z.literal('setFlyThroughStop'),
      stop,
      gap: nullable(z.number().min(0)).describe('strip px, road units from the previous stop'),
      duration: nullable(z.number().min(300).max(6000)).describe('ms of the move arriving here'),
      ease: nullable(z.string()).describe('an easing id (glide, settle, …)'),
      motion: nullable(motion).describe('model: how the pose travels here'),
      pose: nullable(pose).describe("model: the object's pose at this stop"),
      board: nullable(z.union([board, spacePose])).describe(
        "canvas: where the slide's board lies on the plane {x, y, rotation?, scale?, fill?, shape?}; null: below the previous board. space: the board's place and turn in the world {at, turn?, scale?}; null: the default place",
      ),
      shape: nullable(z.string()).describe('space: the board card, rounded, rect, circle or none'),
      bend: nullable(z.number().min(-1).max(1)).describe(
        "road: the billboard's sideways place, a fraction of the road's half width, -1 to 1, default 0",
      ),
      rise: nullable(z.number().min(-3000).max(3000)).describe(
        "road: the billboard's height above the course's start, units",
      ),
      view: nullable(view).describe(
        'space: the camera at rest, null to frame the board (about 1407 units away at scale 1)',
      ),
      globe: nullable(globe).describe('space: a view over Earth, or null to clear it'),
      city: z
        .string()
        .optional()
        .describe(
          'space: a city, country or region, continent or ocean (name or alias) in place of globe; a place sets the altitude that frames it',
        ),
      page,
    })
    .describe('Set the move arriving at a stop and its pose; null clears a field (one undo step)'),
  arrangeBoards: z
    .object({
      op: z.literal('arrangeBoards'),
      stops: z.array(stop).min(2).describe('the stop ids of the selected canvas boards'),
      mode: z.enum(['align', 'distribute', 'circle']),
      align: z.enum(['left', 'centerH', 'right', 'top', 'centerV', 'bottom']).optional(),
      axis: z.enum(['h', 'v']).optional().describe('the distribution axis'),
      center: stop.optional().describe('the selected stop to keep at the centre of the circle'),
      page,
    })
    .describe('Align, distribute or circle the selected canvas boards (one undo step)'),
  addFlyThroughItem: z
    .object({
      op: z.literal('addFlyThroughItem'),
      stop: stop.optional().describe('strip: the stop the item belongs to'),
      ...itemFields,
      dx: itemFields.dx.optional(),
      role: itemFields.role.optional(),
      object: spaceObject.optional().describe('space: an object with exactly one of body or src'),
      element: decorationElement.optional(),
      lift,
      id: z.string().optional(),
      page,
    })
    .describe(
      'Add a platformer item (stop, dx, role: coin, block, hazard, step, gap, prop), a 3D space object (object), a canvas decoration (element, lift?) or a fixed camera scene object (element). Returns its id',
    ),
  setFlyThroughItem: z
    .object({
      op: z.literal('setFlyThroughItem'),
      id: z.string(),
      stop: stop.optional(),
      dx: itemFields.dx.optional(),
      role: itemFields.role.optional(),
      asset: nullable(z.string()),
      w: nullable(itemFields.w.unwrap()).describe("width, px, up to 50000; null: the piece's"),
      h: nullable(itemFields.h.unwrap()).describe("height, px, up to 50000; null: the piece's"),
      y: nullable(itemFields.y.unwrap()).describe(
        'px above the ground line, -50000 to 50000; null: on the ground',
      ),
      layer: nullable(itemFields.layer.unwrap()),
      pose: nullable(spacePose).describe(
        'space: the base pose or a pose at stop; null clears the stop pose',
      ),
      motion: nullable(motion).describe(
        'space: how the object moves to stop; null clears the motion',
      ),
      spin: spin.describe('space: degrees per second about its own Y'),
      name: name.describe('space: the name of the object'),
      element: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          "canvas: fields merged into the decoration's element (x, y, width, height, rotation, text, fill…)",
        ),
      state: nullable(fixedState).describe(
        "fixed: the object's state at stop (a key; the box in units, 1 = 1 px of a 1080 px high slide); null: back to in between",
      ),
      lift: nullable(lift.unwrap()),
      page,
    })
    .describe(
      'Edit a platformer item, a 3D space object (its pose or motion at a stop), a canvas decoration or a fixed camera scene object (element, or its state at a stop); null clears a field (one undo step)',
    ),
  removeFlyThroughItem: z
    .object({ op: z.literal('removeFlyThroughItem'), id: z.string(), page })
    .describe(
      'Remove a platformer item, a 3D space object, a canvas decoration or a fixed camera scene object',
    ),
} as const

type FlyThroughOp = {
  [K in keyof typeof FLY_THROUGH_OP_SCHEMAS]: z.infer<(typeof FLY_THROUGH_OP_SCHEMAS)[K]>
}[keyof typeof FLY_THROUGH_OP_SCHEMAS]
type ItemOp = Extract<FlyThroughOp, { op: 'addFlyThroughItem' | 'setFlyThroughItem' | 'removeFlyThroughItem' }>

/** the op's fly-through holder: a website's page, else the deck */
function targetOf(doc: ArtboardDocument, ref: number | string | undefined): FlyThroughTarget {
  if (resolveKind(doc) !== 'site') return {}
  if (ref === undefined) throw new OpError('page: a website fly-through belongs to a page; name it')
  return { page: doc.pages[pageIndex(doc, ref)]!.id }
}

function readFlyThroughGlb(src: string): Uint8Array {
  let bytes: Uint8Array | null
  try {
    bytes = glbBytes(src)
  } catch {
    bytes = null
  }
  if (!bytes || !glbJson(bytes) || !isFlyThroughGlb(src))
    throw new OpError('src: give a self-contained GLB as data:model/gltf-binary;base64,…')
  return bytes
}

/** the fly-through the op asks for, from the current one when the kind stays */
function newFlyThrough(
  op: Extract<FlyThroughOp, { op: 'setFlyThrough' }>,
  kind: FlyThroughKind,
  old: FlyThrough | undefined,
) {
  const same = old?.kind === kind ? old : undefined
  if (kind === 'fixed') {
    const prev = same?.kind === 'fixed' ? same : undefined
    return { ...prev, kind, ...(op.backdrop !== undefined ? { backdrop: op.backdrop } : {}) }
  }
  if (kind === 'canvas') {
    const prev = same?.kind === 'canvas' ? same : undefined
    const { plane, card, depth, tiltAtRest } = op
    const fields = Object.entries({ plane, card, depth, tiltAtRest }).filter(
      ([, v]) => v !== undefined,
    )
    return { ...prev, kind, ...Object.fromEntries(fields) }
  }
  if (kind === 'model') {
    const prev = same?.kind === 'model' ? same : undefined
    const src = op.src ?? prev?.src ?? ''
    const bytes = readFlyThroughGlb(src)
    return { ...prev, kind, src, bounds: op.src || !prev ? glbBounds(bytes) : prev.bounds }
  }
  if (kind === 'space') {
    const prev = same?.kind === 'space' ? same : undefined
    const environment = op.environment ?? prev?.environment
    return {
      ...prev,
      kind,
      show: op.show ?? prev?.show,
      follow: op.follow ?? prev?.follow,
      environment:
        op.theme !== undefined
          ? { ...environment, theme: op.theme }
          : (environment ?? (prev ? undefined : { theme: 'night' })),
    }
  }
  const theme = op.theme ?? (same && 'theme' in same ? same.theme : undefined)
  if (!theme) throw new OpError(`theme: a ${kind} fly-through needs a theme`)
  if (kind === 'road') {
    const prev = same?.kind === 'road' ? same : undefined
    return {
      ...prev,
      kind,
      theme,
      ...(op.field ? { field: op.field } : {}),
      ...(op.foreground !== undefined ? { foreground: op.foreground } : {}),
    }
  }
  const prev = same?.kind === 'strip' ? same : undefined
  const flyThrough = { ...prev, kind, theme } as FlyThrough & { kind: 'strip' }
  if (op.ground !== undefined) flyThrough.ground = op.ground
  if (op.hero === null) flyThrough.hero = null
  else if (op.hero !== undefined) {
    if (!flyThrough.assets?.[op.hero])
      throw new OpError(`hero: "${op.hero}" is not in the fly-through's assets`)
    flyThrough.hero = { asset: op.hero }
  }
  return flyThrough
}

function knownStop(stops: readonly FlyThroughStopRef[], id: string): number {
  const index = stops.findIndex((s) => s.id === id)
  if (index < 0) throw new OpError(`stop: "${id}" is no stop (a shown slide or a section)`)
  return index
}

/** a city's or place's globe; a place's altitude frames it for the Earth's size (`radius`) */
function cityGlobe(query: string, radius: number | null) {
  const place = findPlace(query)
  if (place)
    return place.alt === undefined || radius === null
      ? { lat: place.lat, lon: place.lon, name: place.name }
      : { lat: place.lat, lon: place.lon, alt: place.alt * radius, name: place.name }
  let suggestions = searchPlaces(query, 3).map((match) => match.name)
  if (suggestions.length < 3) {
    const guess = didYouMean(
      query,
      CITIES.map((match) => match.name),
    )
    const prefix = searchPlaces(query.trim().slice(0, 1), 3)
    suggestions = [
      ...new Set([
        ...suggestions,
        ...(guess ? [guess] : []),
        ...prefix.map((match) => match.name),
        ...CITIES.slice(0, 3).map((match) => match.name),
      ]),
    ].slice(0, 3)
  }
  throw new OpError(`city: "${query}" is unknown. Try ${suggestions.join(', ')}.`)
}

function applySpaceItemOp(
  doc: ArtboardDocument,
  flyThrough: SpaceFlyThrough,
  op: ItemOp,
  stops: readonly FlyThroughStopRef[],
): OpRecord {
  const objects = flyThrough.objects ?? []
  const object = objects.find((item) => item.id === op.id)
  if (op.op === 'addFlyThroughItem') {
    if (!op.object) throw new OpError('object: give a body or a GLB and its pose')
    if (object) throw new OpError(`id "${op.id}" is already used`)
    if (objects.length >= MAX_OBJECTS) throw new OpError('the space holds 24 objects at most')
    const { body, src } = op.object
    if (body && objects.some((item) => item.body === body))
      throw new OpError(`body: the space already has "${body}"`)
    if (
      src &&
      src.length + objects.reduce((n, item) => n + (item.src?.length ?? 0), 0) > MAX_GLB_CHARS
    )
      throw new OpError(
        'src: the space holds 30 MB of GLB data URLs at most; use a smaller model or remove one',
      )
    const bounds = src === undefined ? undefined : glbBounds(readFlyThroughGlb(src))
    const id = op.id ?? uid()
    flyThrough.objects = [...objects, defined({ ...op.object, id, bounds })]
    return { op: op.op, created: id }
  }
  if (!object) throw new OpError(`no object "${op.id}"`)
  if (op.op === 'removeFlyThroughItem') {
    if (objects.length === 1) delete flyThrough.objects
    else flyThrough.objects = objects.filter((item) => item !== object)
    return { op: op.op, id: op.id }
  }
  if (op.stop === undefined) {
    if (op.motion !== undefined || op.pose === null)
      throw new OpError('stop: name a stop to set motion or clear a pose')
    if (op.pose) object.pose = op.pose
  } else {
    const index = knownStop(stops, op.stop)
    const own = object.poses?.[op.stop]
    if (op.pose === null) {
      if (object.poses) {
        delete object.poses[op.stop]
        if (!Object.keys(object.poses).length) delete object.poses
      }
    } else if (op.pose || op.motion || (op.motion === null && own)) {
      const pose = op.pose ?? own ?? objectPoses(object, flyThroughTrack(flyThrough, stops, doc))[index]!
      const motion = op.motion === undefined ? own?.motion : (op.motion ?? undefined)
      object.poses = { ...object.poses, [op.stop]: defined({ ...pose, motion }) }
    }
  }
  if (op.spin !== undefined) object.spin = op.spin
  if (op.name !== undefined) object.name = op.name
  return { op: op.op, id: op.id }
}

type PreparedPresets = ReadonlyMap<string, Pick<FlyThrough, 'layers' | 'assets'>>

declare module './op-common' {
  interface OpContext {
    /** Background presets and their SVGs resolved by the host before running the batch. */
    flyThroughPresets?: PreparedPresets
  }
}

/** Resolve the presets a batch uses before the synchronous, undoable edit. */
export function prepareFlyThroughPresets(
  ops: readonly unknown[],
  read: ReadAsset,
): Promise<PreparedPresets> | undefined {
  const ids = new Set<string>()
  for (const raw of ops) {
    const op = raw as { op?: unknown; kind?: unknown; preset?: unknown } | null
    if (
      op?.op === 'setFlyThrough' &&
      op.kind !== null &&
      typeof op.preset === 'string' &&
      PRESET_IDS.includes(op.preset)
    )
      ids.add(op.preset)
  }
  if (!ids.size) return undefined
  return Promise.all(
    [...ids].map(async (id) => {
      const flyThrough: CanvasFlyThrough = { kind: 'canvas' }
      await applyPreset(flyThrough, id, read)
      return [id, flyThrough] as const
    }),
  ).then((entries) => new Map(entries))
}

function applyFlyThroughOp(doc: ArtboardDocument, op: FlyThroughOp, presets?: PreparedPresets): OpRecord {
  const target = targetOf(doc, op.page)
  if (op.op === 'setFlyThrough') {
    if (op.kind === null) {
      setFlyThrough(doc, null, target)
      return { op: op.op }
    }
    const unknown = unknownFlyThroughOf(doc, target)
    if (unknown)
      throw new OpError(
        `the fly-through is a ${String(unknown.kind)} fly-through of a newer GladOffice, which this version keeps but cannot edit: remove it first (kind null)`,
      )
    let next = sanitizeFlyThrough(newFlyThrough(op, op.kind, flyThroughOf(doc, target)))
    if (!next) throw new OpError('the fly-through is not well formed')
    if (op.preset) {
      const preset = presets?.get(op.preset)
      if (!preset?.layers) throw new OpError(`preset: load the SVG library to use "${op.preset}"`)
      next.assets = { ...preset.assets, ...next.assets }
      setLayers(next, preset.layers)
      const withPreset = sanitizeFlyThrough(next)
      if (!withPreset || layerAssetIds(preset.layers).some((id) => !withPreset.assets?.[id]))
        throw new OpError(
          `preset: "${op.preset}" is missing SVGs; make the SVG library available and try again`,
        )
      next = withPreset
    } else if (op.layers !== undefined) {
      setLayers(next, cleanLayers(op.layers, next.assets) ?? null)
    }
    setFlyThrough(doc, next, target)
    return { op: op.op }
  }
  const flyThrough = flyThroughOf(doc, target)
  if (!flyThrough) throw new OpError('there is no fly-through: add one with setFlyThrough')
  const stops = flyThroughStops(doc, target)
  if (op.op === 'arrangeBoards') {
    if (flyThrough.kind !== 'canvas') throw new OpError('arranging boards needs a canvas fly-through')
    const ids = new Set(op.stops)
    for (const id of ids) knownStop(stops, id)
    if (ids.size < 2) throw new OpError('stops: give two or more distinct stops')
    if (op.mode === 'align' && !op.align) throw new OpError('align: give an alignment')
    if (op.mode === 'distribute') {
      if (ids.size < 3) throw new OpError('stops: give three or more distinct stops to distribute')
      if (!op.axis) throw new OpError('axis: give h or v to distribute')
    }
    if (op.center !== undefined && !ids.has(op.center))
      throw new OpError('center: name one of the selected stops')
    arrangeBoards(flyThrough, flyThroughTrack(flyThrough, stops, doc), op.stops, op.mode, op)
    return { op: op.op }
  }
  if (op.op === 'setFlyThroughStop') {
    knownStop(stops, op.stop)
    if (op.ease && !isEasingId(op.ease)) throw new OpError(`ease: "${op.ease}" is no easing`)
    if (op.shape !== undefined && flyThrough.kind !== 'space')
      throw new OpError('shape: set it on the board for canvas, or on the stop for 3D space')
    const { op: _op, stop: id, page: _page, city, globe, board: place, ...patch } = op
    if (city !== undefined && globe !== undefined) throw new OpError('city: give city or globe')
    if ((city !== undefined || globe !== undefined) && flyThrough.kind !== 'space')
      throw new OpError('city and globe belong to a 3D space fly-through')
    const over =
      city !== undefined
        ? cityGlobe(
            city,
            flyThrough.kind === 'space'
              ? earthRadiusAt(flyThrough, flyThroughTrack(flyThrough, stops, doc), knownStop(stops, id))
              : null,
          )
        : globe
          ? cleanSpaceStop({ globe }).globe
          : globe
    // a canvas keeps its boards on the fly-through, a space on each stop (10.1, 9.1)
    let board: unknown
    if (place !== undefined) {
      if (flyThrough.kind === 'canvas') {
        if (place && !('x' in place))
          throw new OpError('board: a canvas board is {x, y, rotation?, scale?, fill?, shape?}')
        setCanvasBoard(flyThrough, id, place as Parameters<typeof setCanvasBoard>[2])
      } else if (flyThrough.kind === 'space') {
        if (place && !('at' in place))
          throw new OpError('board: a space board is {at, turn?, scale?}')
        board = place
      } else throw new OpError('board: boards belong to a canvas or a 3D space fly-through')
    }
    const stopPatch = {
      ...patch,
      ...(board !== undefined ? { board } : {}),
      ...(over !== undefined ? { globe: over } : {}),
    }
    if (Object.keys(stopPatch).length)
      setFlyThroughStop(doc, id, stopPatch as Parameters<typeof setFlyThroughStop>[2], target)
    return { op: op.op, id }
  }
  if (flyThrough.kind === 'canvas') return applyDecorationOp(flyThrough, op)
  if (flyThrough.kind === 'fixed') return applyFixedOp(flyThrough, op, stops)
  if (flyThrough.kind === 'space') return applySpaceItemOp(doc, flyThrough, op, stops)
  if (flyThrough.kind !== 'strip')
    throw new OpError('items belong to a platformer (strip), 3D space or canvas fly-through')
  if (op.op === 'addFlyThroughItem') {
    const {
      op: _op,
      page: _page,
      object: _object,
      element: _element,
      lift: _lift,
      id,
      stop,
      dx,
      role,
      ...fields
    } = op
    if (stop === undefined || dx === undefined || role === undefined)
      throw new OpError('a platformer item needs stop, dx and role')
    knownStop(stops, stop)
    const item = { ...fields, id: id ?? uid(), stop, dx, role }
    if (flyThrough.items?.some((i) => i.id === item.id))
      throw new OpError(`id "${item.id}" is already used`)
    if (!addStripItem(doc, item, target)) throw new OpError('the fly-through holds 400 items at most')
    return { op: op.op, created: item.id }
  }
  if (op.op === 'setFlyThroughItem') {
    if (op.stop !== undefined) knownStop(stops, op.stop)
    const {
      op: _op,
      page: _page,
      id,
      pose: _pose,
      motion: _motion,
      spin: _spin,
      name: _name,
      element: _element,
      lift: _lift,
      state: _state,
      ...patch
    } = op
    if (!setStripItem(doc, id, patch, target)) throw new OpError(`no item "${id}"`)
    return { op: op.op, id }
  }
  if (!removeStripItem(doc, op.id, target)) throw new OpError(`no item "${op.id}"`)
  return { op: op.op, id: op.id }
}

/** a decoration op on a canvas (10.7) */
function applyDecorationOp(
  flyThrough: CanvasFlyThrough,
  op: Extract<FlyThroughOp, { op: 'addFlyThroughItem' | 'setFlyThroughItem' | 'removeFlyThroughItem' }>,
): OpRecord {
  if (op.op === 'addFlyThroughItem') {
    if (!op.element) throw new OpError('element: a canvas decoration is an element')
    const element = newElementOf({ ...op.element, ...(op.id ? { id: op.id } : {}) })
    if (typeof element === 'string') throw new OpError(`element: ${element}`)
    const decoration = { element, ...(op.lift ? { lift: op.lift } : {}) } as CanvasDecoration
    if (!addCanvasDecoration(flyThrough, decoration))
      throw new OpError(`id "${element.id}" is already used, or the canvas holds 200 decorations`)
    return { op: op.op, created: element.id }
  }
  if (op.op === 'setFlyThroughItem') {
    const patch = { element: op.element as Partial<CanvasElement> | undefined, lift: op.lift }
    if (!setCanvasDecoration(flyThrough, op.id, patch)) throw new OpError(`no decoration "${op.id}"`)
    const d = flyThrough.decorations!.find((x) => x.element.id === op.id)!
    const problem = elementProblem(d.element)
    if (problem) throw new OpError(`element: it ${problem}`)
    return { op: op.op, id: op.id }
  }
  if (!removeCanvasDecoration(flyThrough, op.id)) throw new OpError(`no decoration "${op.id}"`)
  return { op: op.op, id: op.id }
}

/** a scene object op on a fixed camera (13.7) */
function applyFixedOp(flyThrough: FixedFlyThrough, op: ItemOp, stops: readonly FlyThroughStopRef[]): OpRecord {
  if (op.op === 'addFlyThroughItem') {
    if (!op.element) throw new OpError('element: a fixed camera scene object is an element')
    const element = newElementOf({ ...op.element, ...(op.id ? { id: op.id } : {}) })
    if (typeof element === 'string') throw new OpError(`element: ${element}`)
    if (!addFixedObject(flyThrough, { element }))
      throw new OpError(`id "${element.id}" is already used, or the scene holds 200 objects`)
    return { op: op.op, created: element.id }
  }
  if (op.op === 'removeFlyThroughItem') {
    if (!removeFixedObject(flyThrough, op.id)) throw new OpError(`no scene object "${op.id}"`)
    return { op: op.op, id: op.id }
  }
  if (!flyThrough.objects?.some((o) => o.element.id === op.id))
    throw new OpError(`no scene object "${op.id}"`)
  if (op.state !== undefined) {
    if (op.stop === undefined) throw new OpError('stop: name the stop the state belongs to')
    knownStop(stops, op.stop)
    setFixedState(flyThrough, op.id, op.stop, op.state ? defined(op.state) : null)
  }
  if (op.element) {
    setFixedElement(flyThrough, op.id, op.element as Partial<CanvasElement>)
    const problem = elementProblem(flyThrough.objects.find((o) => o.element.id === op.id)!.element)
    if (problem) throw new OpError(`element: it ${problem}`)
  }
  return { op: op.op, id: op.id }
}

/** what `design read` shows of a fly-through and its stops */
function describeFlyThrough(flyThrough: FlyThrough, stops: { id: string }[]) {
  const items = flyThrough.kind === 'strip' ? (flyThrough.items ?? []) : []
  return {
    kind: flyThrough.kind,
    ...('theme' in flyThrough ? { theme: flyThrough.theme } : {}),
    ...(flyThrough.kind === 'model' && flyThrough.name ? { name: flyThrough.name } : {}),
    ...(flyThrough.layers?.length
      ? {
          layers: flyThrough.layers.map((layer) => ({
            kind: layer.colors?.length
              ? 'gradient'
              : layer.pieces
                ? 'pieces'
                : layer.asset
                  ? 'svg'
                  : layer.src
                    ? 'picture'
                    : null,
            depth: layerDepth(layer),
            repeat: layer.repeat ?? 'x',
            align: layer.align ?? 'bottom',
          })),
        }
      : {}),
    ...(flyThrough.kind === 'space'
      ? {
          show: flyThrough.show,
          follow: flyThrough.follow,
          environment: flyThrough.environment,
          objects: flyThrough.objects?.map(({ id, body, name, pose, poses, spin, orbit, src }) => ({
            id,
            body,
            name,
            pose,
            poses,
            spin,
            orbit,
            ...(src
              ? { src: `${Math.round(((src.length - src.indexOf(',') - 1) * 0.75) / 1024)} KB` }
              : {}),
          })),
        }
      : {}),
    stops: stops.map(({ id }) => {
      const { poster: _p, posterOf: _o, ...entry } = flyThrough.stops?.[id] ?? {}
      const own = items.filter((i) => i.stop === id)
      const board = flyThrough.kind === 'canvas' ? flyThrough.boards?.[id] : undefined
      return {
        stop: id,
        ...entry,
        ...(own.length ? { items: own } : {}),
        ...(board ? { board } : {}),
      }
    }),
    ...(flyThrough.kind === 'canvas' && flyThrough.decorations?.length
      ? {
          decorations: flyThrough.decorations.map(({ element: e, lift }) => ({
            id: e.id,
            type: e.type,
            box: [e.x, e.y, e.width, e.height],
            ...(e.rotation ? { rotation: e.rotation } : {}),
            ...(lift ? { lift } : {}),
          })),
        }
      : {}),
    ...(flyThrough.kind === 'fixed' && flyThrough.backdrop ? { backdrop: flyThrough.backdrop } : {}),
    ...(flyThrough.kind === 'fixed' && flyThrough.objects?.length
      ? {
          objects: flyThrough.objects.map(({ element: e, states }) => ({
            id: e.id,
            type: e.type,
            ...(e.name ? { name: e.name } : {}),
            box: [e.x, e.y, e.width, e.height],
            ...(states ? { states } : {}),
          })),
        }
      : {}),
  }
}

function describe(doc: ArtboardDocument): Record<string, unknown> {
  if (docHoldsFlyThrough(doc)) return doc.flyThrough ? { flyThrough: describeFlyThrough(doc.flyThrough, flyThroughStops(doc)) } : {}
  const pages = doc.pages.flatMap((p) =>
    p.flyThrough ? [{ page: p.id, ...describeFlyThrough(p.flyThrough, flyThroughStops(doc, { page: p.id })) }] : [],
  )
  return pages.length ? { flyThroughs: pages } : {}
}

/** the `fly-through-recipes` guide topic: one recipe per kind (the CLI and MCP guide print it too) */
export const FLY_THROUGH_GUIDE = `The fly-through (docs/spec/fly-through.md): one scene behind a whole deck, or behind a website page, with a camera stop per slide (per section on a website, top to bottom). Moving to the next slide moves the camera; scrolling a website moves it continuously. The slides' own elements stay ordinary elements. Everything about a move belongs to the stop it arrives at (as a transition is the arriving slide's); the fly-through's move replaces the slides' transitions.

Kinds: ${KINDS.map((k) => `${k} (${FLY_THROUGH_KIND_NAMES[k].split('|')[0]})`).join(', ')}. Defaults: strip gap = the slide's width, 1600 ms, glide; model 1400 ms, settle; road gap 3000, 1500 ms, glide; space 1800 ms, glide; canvas 1500 ms, glide; fixed 1500 ms, glide.

Recipes:
- Platformer: setFlyThrough {kind:"strip", theme:"meadow"}; per slide setFlyThroughStop {stop, gap: 2400} for a longer walk; addFlyThroughItem {stop, dx: 600, role:"coin", y: 160} and {role:"block", dx: 900}; the hero jumps every block, hazard and gap on its own. Keep the slide's text off the lower fifth (the ground and the hero).
- For sports platformers use track for athletics, street for skateboarding, dirt-track for BMX, snow-town for nordic combined, ski-slope for freestyle, ski-jump for jumping, snow-forest for biathlon and alpine for ski mountaineering. Set preset:"platformer-<theme>" with the theme to copy its background SVGs.
- 3D object: setFlyThrough {kind:"model", src:"data:model/gltf-binary;base64,…"}; per slide setFlyThroughStop {stop, pose:{x, y, size, rx, ry, rz}, motion:"spin"}; a stop without a pose keeps the previous one. Leave room for the object beside the text.
- Depth road: setFlyThrough {kind:"road", theme:"neon"}; use theme:"snow" with foreground:"skis" for skiing or theme:"circuit" with foreground:"car" for racing. Per slide setFlyThroughStop {stop, bend: -0.4, rise: 300} to curve and raise the road, gap for a longer flight. Each slide flies in as a billboard on the road.
- For sled sports use ice-forest for wooded luge, ice-alpine for mountain bobsleigh or skeleton, and ice-night for a floodlit run; ice-oval is for speed skating.
- For 3D space, start with setFlyThrough {kind:"space"}. Per slide use setFlyThroughStop {stop, board:{at:[x,y,z], turn:[0,ry,0]}} to place its board in the world. A stop without a board stands 3000 units ahead of the previous one, turned as it is. The camera frames each board at rest unless the stop has a view {eye, target, fov}. Keep boards a few thousand units apart and turn them to make the flight curve.
- For a globe flight, setFlyThrough {kind:"space", environment:{sky:"space", stars:0.6}} and addFlyThroughItem {object:{body:"earth", pose:{at:[0,0,-6000], scale:4}}}. Per slide use setFlyThroughStop {stop, city:"Paris"} to fly over the globe; city also takes a country or region, a continent or an ocean (city:"Japan", city:"Europe"), framed whole. Use addFlyThroughItem {object:{body:"moon", pose:{at:[9000,1500,-14000], scale:1.2}}} and a stop with view {eye, target} to fly to the Moon.
- For a solar system, add a body:"sun" (it lights the others from where it stands) and the planets (mercury, venus, earth, mars, jupiter, saturn, uranus, neptune) with orbit:true, placed around the Sun at varied angles; tilt each with pose.turn [0,0,degrees] and give it a slow spin. Frame each planet with a stop's view {eye, target}.
- Canvas: setFlyThrough {kind:"canvas", depth:{tilt:10}}; per slide setFlyThroughStop {stop, board:{x, y, rotation, scale}} to place its board on the plane (units: 1 = 1 px of a 1080 px high slide; a board of scale 1 is the slide's size; a stop without a board lies 1350 below the previous one); addFlyThroughItem {element:{type:"shape", x, y, width, height, fill}, lift: 200} for decorations between the boards. The camera pans, zooms and turns to frame each board.
- Fixed camera: setFlyThrough {kind:"fixed", backdrop:"#0b1020"}; addFlyThroughItem {element:{type:"shape", shapeId:"circle", x, y, width, height, fill}, id:"sun"} for each scene object (units: 1 = 1 px of a 1080 px high slide); per slide setFlyThroughItem {id:"sun", stop, state:{x, y, width?, height?, rotation?, opacity?, fill?}} to key where it is there. The first slide shows the element as it is; a slide without a key lies between the keys around it, so key only the slides where something changes. The objects tween between slides as Morph tweens; the slides' own text cross-fades. PowerPoint gets native shapes named !!fixed-<id> with Morph.
In setFlyThrough, use layers:[...] to replace the background layers or preset:"snow-mountains" to fill them from a landscape or platformer preset.
On a website give page (the page whose sections are the stops). design read shows the fly-through's kind, theme or environment, objects, and stops with their items, boards or views.`

const TOPICS: GuideTopic[] = [
  {
    name: 'fly-through-recipes',
    summary:
      'the fly-through: a platformer, a 3D object, a depth road or a canvas behind every slide',
    text: () => FLY_THROUGH_GUIDE,
  },
]

/** the fly-through op group (design-ops.ts, DesignOpGroup) */
const FLY_THROUGH_OPS: DesignOpGroup = {
  name: 'flyThrough',
  summary:
    'the fly-through behind a deck, a video or a website page: its kind, stops, moves and items',
  schemas: FLY_THROUGH_OP_SCHEMAS,
  accepts: (doc) => doc.kind === 'deck' || doc.kind === 'video' || doc.kind === 'site',
  refusal: 'this op works on a deck, a video or a website only (kind deck, video or site)',
  apply: (doc, op, context) => applyFlyThroughOp(doc, op as FlyThroughOp, context.flyThroughPresets),
  describe,
  notes: ['The fly-through: recipes per kind in guide fly-through-recipes.'],
  topics: TOPICS,
}

/** adds the fly-through ops to the design catalog (once) */
export function registerFlyThroughOps(): void {
  registerDesignOpGroup(FLY_THROUGH_OPS)
}

/** takes them out again: the in-app agent's catalog of a document of another kind */
export function dropFlyThroughOps(): void {
  dropDesignOpGroup(FLY_THROUGH_OPS.name)
}
