// SPDX-License-Identifier: Apache-2.0
/**
 * The continuous stage's ops (docs/spec/slides-stage.md, 6): a design op group (`stage`) on
 * decks and website pages. DOM-free: every edit is a `stage/edit.ts` function, run inside
 * the batch (one undo step in the app); the result passes the reader's `sanitizeStage`.
 */
import { z } from 'zod'
import { OpError, type GuideTopic } from '@gladoffice/platform/op-catalog'
import { glbBounds, glbBytes, glbJson } from '@gladoffice/scene3d-core/embed'
import type { ArtboardDocument } from '../types'
import type { Stage, StageKind, StageStop, StripItem } from '../types-stage'
import { resolveKind } from '../export/html/kind'
import { glbLoadsOutside } from '../model3d/glad'
import { GLB_DATA_URL } from '../model3d/glb-url'
import { isEasingId } from '../animation/easing'
import {
  addStripItem,
  removeStripItem,
  setStage,
  setStageStop,
  setStripItem,
  stageOf,
  stageStops,
  type StageTarget,
} from '../stage/edit'
import { sanitizeStage } from '../stage/sanitize'
import { STAGE_KIND_NAMES } from '../stage/names'
import { uid } from '../utils/id'
import { pageIndex, pageRef, type OpRecord } from './op-common'
import { dropDesignOpGroup, registerDesignOpGroup, type DesignOpGroup } from './design-ops'

const page = pageRef.optional().describe('a website: the page whose stage it is; a deck ignores it')
const stop = z
  .string()
  .describe("the stop: a slide's page id (a deck) or a section's element id (a website page)")
const nullable = <T extends z.ZodType>(t: T) => t.nullable().optional()
const KINDS = ['strip', 'model', 'road', 'space'] as const
const lightField = z.record(z.string(), z.unknown())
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
const coordinate = z.number().min(-10_000_000).max(10_000_000).describe('world units')
const worldPoint = z.tuple([coordinate, coordinate, coordinate])
const angle = z.number().min(-3600).max(3600).describe('degrees')
const board = z.object({
  at: worldPoint.describe("the board's centre [x, y, z], one unit per px of a 1080 px high frame"),
  turn: z
    .tuple([angle, angle, angle])
    .optional()
    .describe('degrees, X then Y then Z, default [0, 0, 0]'),
  scale: z
    .number()
    .min(0.01)
    .max(100)
    .optional()
    .describe("multiple of the slide's size, default 1"),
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
const ROLES = ['coin', 'block', 'hazard', 'step', 'gap', 'prop'] as const
const itemFields = {
  dx: z
    .number()
    .min(-1_000_000)
    .max(1_000_000)
    .describe("px from the stop's frame's left edge to the item's left edge, -1000000 to 1000000"),
  role: z.enum(ROLES),
  asset: z.string().optional().describe("an id in the stage's assets; absent: the theme's piece"),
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

const STAGE_OP_SCHEMAS = {
  setStage: z
    .object({
      op: z.literal('setStage'),
      kind: z
        .enum(KINDS)
        .nullable()
        .describe(
          'strip: Platformer; model: 3D object; road: Depth road; space (3D space: slides as boards anywhere in a 3D world, the camera flying between their views); null removes the stage',
        ),
      theme: z
        .string()
        .optional()
        .describe('strip and road: the theme id; space: environment.theme'),
      hero: nullable(z.string()).describe(
        "strip: the hero's asset id (in the stage's assets); null: none",
      ),
      ground: z
        .number()
        .min(0.5)
        .max(0.95)
        .optional()
        .describe('strip: the ground line, a share of the height from the top'),
      src: z.string().optional().describe('model: the GLB as data:model/gltf-binary;base64,…'),
      field: lightField.optional().describe("road: a light field replacing the theme's"),
      show: z
        .enum(['all', 'fade'])
        .optional()
        .describe('space: which boards show besides the current one, default all'),
      environment: z
        .object({
          theme: z.string().optional().describe('a road theme id'),
          field: lightField.optional().describe("a light field replacing the theme's"),
        })
        .optional()
        .describe('space: the environment, default a night theme on a new space'),
      page,
    })
    .describe(
      'Add, replace or remove the continuous stage: a scene behind the whole deck (or website page) with a camera stop per slide (section); the same kind keeps its stops and items (one undo step)',
    ),
  setStageStop: z
    .object({
      op: z.literal('setStageStop'),
      stop,
      gap: nullable(z.number().min(0)).describe('strip px, road units from the previous stop'),
      duration: nullable(z.number().min(300).max(6000)).describe('ms of the move arriving here'),
      ease: nullable(z.string()).describe('an easing id (glide, settle, …)'),
      motion: nullable(z.enum(['straight', 'spin', 'bounce', 'burst'])).describe(
        'model: how the pose travels here',
      ),
      pose: nullable(pose).describe("model: the object's pose at this stop"),
      bend: nullable(z.number().min(-1).max(1)).describe(
        "road: the billboard's sideways place, a fraction of the road's half width, -1 to 1, default 0",
      ),
      board: nullable(board).describe(
        "space: the slide's place and turn, null for the default place",
      ),
      view: nullable(view).describe(
        'space: the camera at rest, null to frame the board (about 1407 units away at scale 1)',
      ),
      page,
    })
    .describe('Set the move arriving at a stop and its pose; null clears a field (one undo step)'),
  addStageItem: z
    .object({
      op: z.literal('addStageItem'),
      stop,
      ...itemFields,
      id: z.string().optional(),
      page,
    })
    .describe(
      'Place a platformer item (coin, block, hazard, step, gap, prop) at a stop. Returns its id',
    ),
  setStageItem: z
    .object({
      op: z.literal('setStageItem'),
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
      page,
    })
    .describe('Move, resize or change a platformer item; null clears a field (one undo step)'),
  removeStageItem: z
    .object({ op: z.literal('removeStageItem'), id: z.string(), page })
    .describe('Remove a platformer item'),
} as const

type StageOp = {
  [K in keyof typeof STAGE_OP_SCHEMAS]: z.infer<(typeof STAGE_OP_SCHEMAS)[K]>
}[keyof typeof STAGE_OP_SCHEMAS]

/** the op's stage holder: a website's page, else the deck */
function targetOf(doc: ArtboardDocument, ref: number | string | undefined): StageTarget {
  if (resolveKind(doc) !== 'site') return {}
  if (ref === undefined) throw new OpError('page: a website stage belongs to a page; name it')
  return { page: doc.pages[pageIndex(doc, ref)]!.id }
}

/** the stage the op asks for, from the current one when the kind stays */
function newStage(
  op: Extract<StageOp, { op: 'setStage' }>,
  kind: StageKind,
  old: Stage | undefined,
) {
  const same = old?.kind === kind ? old : undefined
  if (kind === 'model') {
    const prev = same?.kind === 'model' ? same : undefined
    const src = op.src ?? prev?.src
    const bytes = src && GLB_DATA_URL.test(src) ? glbBytes(src) : null
    if (!src || !bytes || !glbJson(bytes) || glbLoadsOutside(src))
      throw new OpError('src: not a GLB; give the model as data:model/gltf-binary;base64,…')
    return { ...prev, kind, src, bounds: op.src || !prev ? glbBounds(bytes) : prev.bounds }
  }
  if (kind === 'space') {
    const prev = same?.kind === 'space' ? same : undefined
    const environment = op.environment ?? prev?.environment
    return {
      ...prev,
      kind,
      show: op.show ?? prev?.show,
      environment:
        op.theme !== undefined
          ? { ...environment, theme: op.theme }
          : (environment ?? (prev ? undefined : { theme: 'night' })),
    }
  }
  const theme = op.theme ?? (same && 'theme' in same ? same.theme : undefined)
  if (!theme) throw new OpError(`theme: a ${kind} stage needs a theme`)
  if (kind === 'road') {
    const prev = same?.kind === 'road' ? same : undefined
    return { ...prev, kind, theme, ...(op.field ? { field: op.field } : {}) }
  }
  const prev = same?.kind === 'strip' ? same : undefined
  const stage = { ...prev, kind, theme } as Stage & { kind: 'strip' }
  if (op.ground !== undefined) stage.ground = op.ground
  if (op.hero === null) stage.hero = null
  else if (op.hero !== undefined) {
    if (!stage.assets?.[op.hero])
      throw new OpError(`hero: "${op.hero}" is not in the stage's assets`)
    stage.hero = { asset: op.hero }
  }
  return stage
}

function applyStageOp(doc: ArtboardDocument, op: StageOp): OpRecord {
  const target = targetOf(doc, op.page)
  if (op.op === 'setStage') {
    if (op.kind === null) {
      setStage(doc, null, target)
      return { op: op.op }
    }
    const clean = sanitizeStage(newStage(op, op.kind, stageOf(doc, target)))
    if (!clean) throw new OpError('the stage is not well formed')
    setStage(doc, clean, target)
    return { op: op.op }
  }
  const stage = stageOf(doc, target)
  if (!stage) throw new OpError('there is no stage: add one with setStage')
  const stops = new Set(stageStops(doc, target).map((s) => s.id))
  const known = (id: string) => {
    if (!stops.has(id)) throw new OpError(`stop: "${id}" is no stop (a shown slide or a section)`)
  }
  if (op.op === 'setStageStop') {
    known(op.stop)
    if (op.ease && !isEasingId(op.ease)) throw new OpError(`ease: "${op.ease}" is no easing`)
    const { op: _op, stop: id, page: _page, ...patch } = op
    setStageStop(doc, id, patch as { [K in keyof StageStop]?: StageStop[K] | null }, target)
    return { op: op.op, id }
  }
  if (stage.kind !== 'strip') throw new OpError('items belong to a platformer (strip) stage')
  if (op.op === 'addStageItem') {
    known(op.stop)
    const { op: _op, page: _page, id, ...fields } = op
    const item = { ...fields, id: id ?? uid() } as StripItem
    if (stage.items?.some((i) => i.id === item.id))
      throw new OpError(`id "${item.id}" is already used`)
    if (!addStripItem(doc, item, target)) throw new OpError('the stage holds 400 items at most')
    return { op: op.op, created: item.id }
  }
  if (op.op === 'setStageItem') {
    if (op.stop !== undefined) known(op.stop)
    const { op: _op, page: _page, id, ...patch } = op
    if (!setStripItem(doc, id, patch, target)) throw new OpError(`no item "${id}"`)
    return { op: op.op, id }
  }
  if (!removeStripItem(doc, op.id, target)) throw new OpError(`no item "${op.id}"`)
  return { op: op.op, id: op.id }
}

/** what `design read` shows of a stage and its stops */
function describeStage(stage: Stage, stops: { id: string }[]) {
  const items = stage.kind === 'strip' ? (stage.items ?? []) : []
  return {
    kind: stage.kind,
    ...('theme' in stage ? { theme: stage.theme } : {}),
    ...(stage.kind === 'model' && stage.name ? { name: stage.name } : {}),
    ...(stage.kind === 'space' ? { show: stage.show, environment: stage.environment } : {}),
    stops: stops.map(({ id }) => {
      const { poster: _p, posterOf: _o, ...entry } = stage.stops?.[id] ?? {}
      const own = items.filter((i) => i.stop === id)
      return { stop: id, ...entry, ...(own.length ? { items: own } : {}) }
    }),
  }
}

function describe(doc: ArtboardDocument): Record<string, unknown> {
  if (resolveKind(doc) === 'deck')
    return doc.stage ? { stage: describeStage(doc.stage, stageStops(doc)) } : {}
  const pages = doc.pages.flatMap((p) =>
    p.stage ? [{ page: p.id, ...describeStage(p.stage, stageStops(doc, { page: p.id })) }] : [],
  )
  return pages.length ? { stages: pages } : {}
}

const GUIDE = `The continuous stage (docs/spec/slides-stage.md): one scene behind a whole deck, or behind a website page, with a camera stop per slide (per section on a website, top to bottom). Moving to the next slide moves the camera; scrolling a website moves it continuously. The slides' own elements stay ordinary elements. Everything about a move belongs to the stop it arrives at (as a transition is the arriving slide's); the stage's move replaces the slides' transitions.

Kinds: ${KINDS.map((k) => `${k} (${STAGE_KIND_NAMES[k].split('|')[0]})`).join(', ')}. Defaults: strip gap = the slide's width, 1600 ms, glide; model 1400 ms, settle; road gap 3000, 1500 ms, glide; space 1800 ms, glide.

Recipes:
- Platformer: setStage {kind:"strip", theme:"meadow"}; per slide setStageStop {stop, gap: 2400} for a longer walk; addStageItem {stop, dx: 600, role:"coin", y: 160} and {role:"block", dx: 900}; the hero jumps every block, hazard and gap on its own. Keep the slide's text off the lower fifth (the ground and the hero).
- 3D object: setStage {kind:"model", src:"data:model/gltf-binary;base64,…"}; per slide setStageStop {stop, pose:{x, y, size, rx, ry, rz}, motion:"spin"}; a stop without a pose keeps the previous one. Leave room for the object beside the text.
- Depth road: setStage {kind:"road", theme:"neon"}; per slide setStageStop {stop, bend: -0.4} to curve the road, gap for a longer flight. Each slide flies in as a billboard on the road.
- For 3D space, start with setStage {kind:"space"}. Per slide use setStageStop {stop, board:{at:[x,y,z], turn:[0,ry,0]}} to place its board in the world. A stop without a board stands 3000 units ahead of the previous one, turned as it is. The camera frames each board at rest unless the stop has a view {eye, target, fov}. Keep boards a few thousand units apart and turn them to make the flight curve.
On a website give page (the page whose sections are the stops). design read shows the stage's kind, theme or environment, and stops with their items, boards or views.`

const TOPICS: GuideTopic[] = [
  {
    name: 'stage',
    summary: 'the continuous stage: a platformer, a 3D object, a depth road or a 3D space',
    text: () => GUIDE,
  },
]

/** the stage op group (design-ops.ts, DesignOpGroup) */
const STAGE_OPS: DesignOpGroup = {
  name: 'stage',
  summary: 'the continuous stage behind a deck or website page: its kind, stops, moves and items',
  schemas: STAGE_OP_SCHEMAS,
  accepts: (doc) => doc.kind === 'deck' || doc.kind === 'site',
  refusal: 'this op works on a deck or a website only (kind deck or site)',
  apply: (doc, op) => applyStageOp(doc, op as StageOp),
  describe,
  notes: ['The continuous stage: guide stage.'],
  topics: TOPICS,
}

/** adds the stage ops to the design catalog (once) */
export function registerStageOps(): void {
  registerDesignOpGroup(STAGE_OPS)
}

/** takes them out again: the in-app agent's catalog of a document of another kind */
export function dropStageOps(): void {
  dropDesignOpGroup(STAGE_OPS.name)
}
