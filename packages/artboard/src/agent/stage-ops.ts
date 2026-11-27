// SPDX-License-Identifier: Apache-2.0
/**
 * The continuous stage's ops (docs/spec/slides-stage.md, 6): a design op group (`stage`) on
 * decks and website pages. DOM-free: every edit is a `stage/edit.ts` function, run inside
 * the batch (one undo step in the app); the result passes the reader's `sanitizeStage`.
 */
import { z } from 'zod'
import { OpError, type GuideTopic } from '@gladoffice/platform/op-catalog'
import { glbBounds, glbBytes, glbJson } from '@gladoffice/scene3d-core/embed'
import type { ArtboardDocument, CanvasElement } from '../types'
import type {
  CanvasDecoration,
  CanvasStage,
  Stage,
  StageKind,
  StageStop,
  StripItem,
} from '../types-stage'
import { resolveKind } from '../export/html/kind'
import { glbLoadsOutside } from '../model3d/glad'
import { GLB_DATA_URL } from '../model3d/glb-url'
import { isEasingId } from '../animation/easing'
import {
  addStripItem,
  docStaged,
  removeStripItem,
  setStage,
  setStageStop,
  setStripItem,
  stageOf,
  stageStops,
  unknownStageOf,
  type StageTarget,
} from '../stage/edit'
import { sanitizeStage } from '../stage/sanitize'
import {
  addCanvasDecoration,
  removeCanvasDecoration,
  setCanvasBoard,
  setCanvasDecoration,
} from '../stage/canvas/edit'
import { elementProblem } from '../export/glad-strict'
import { STAGE_KIND_NAMES } from '../stage/names'
import { STAGE_STYLES } from '../stage/styles'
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
  .describe('a website: the page whose stage it is; a deck or a video ignores it')
const stop = z
  .string()
  .describe(
    "the stop: a slide's or a scene's page id (a deck, a video) or a section's element id (a website page)",
  )
const nullable = <T extends z.ZodType>(t: T) => t.nullable().optional()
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

/** `strip: a, b; model: c, d`: the recommended styles of every kind that has a name (stage/styles.ts) */
function stageStyleLines(): string {
  return (Object.keys(STAGE_KIND_NAMES) as StageKind[])
    .map((k) => `${k}: ${STAGE_STYLES[k].join(', ')}`)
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
})
const lift = z
  .number()
  .min(0)
  .max(1000)
  .optional()
  .describe('canvas: units above the plane (parallax and a shadow with depth), default 0')
const decorationElement = z
  .record(z.string(), z.unknown())
  .describe('canvas: an element as addElement takes it, its box in plane units')
const canvasFields = {
  plane: z.string().max(64).optional().describe("canvas: the plane's colour"),
  card: z
    .object({
      fill: z.string().max(64).optional(),
      radius: z.number().min(0).max(2000).optional(),
      shadow: z.boolean().optional(),
    })
    .nullable()
    .optional()
    .describe("canvas: the boards' cards; null: none"),
  depth: z
    .object({ tilt: z.number().min(0).max(20).optional() })
    .nullable()
    .optional()
    .describe('canvas: slight depth, the plane leaning up to tilt degrees in flight; null: flat'),
  tiltAtRest: z.boolean().optional().describe('canvas: keep the lean at the stops too'),
}

const STAGE_OP_SCHEMAS = {
  setStage: z
    .object({
      op: z.literal('setStage'),
      kind: z
        .enum(['strip', 'model', 'road', 'canvas'])
        .nullable()
        .describe(
          'strip: Platformer; model: 3D object; road: Depth road; canvas: Canvas; null removes the stage',
        ),
      theme: z.string().optional().describe('strip and road: the theme id'),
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
      field: z
        .record(z.string(), z.unknown())
        .optional()
        .describe("road: a light field replacing the theme's"),
      ...canvasFields,
      page,
    })
    .describe(
      `Add, replace or remove the continuous stage: a scene behind the whole deck (or website page) with a camera stop per slide (section); the same kind keeps its stops and items (one undo step). Styles that suit a kind (style ids, best fit first; advice, any style works): ${stageStyleLines()}. Recipes per kind: guide topic stage-recipes.`,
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
      board: nullable(board).describe(
        "canvas: where the slide's board lies on the plane; null: below the previous board",
      ),
      bend: nullable(z.number().min(-1).max(1)).describe(
        "road: the billboard's sideways place, a fraction of the road's half width, -1 to 1, default 0",
      ),
      page,
    })
    .describe('Set the move arriving at a stop and its pose; null clears a field (one undo step)'),
  addStageItem: z
    .object({
      op: z.literal('addStageItem'),
      stop: stop.optional().describe('strip: the stop the item belongs to'),
      dx: itemFields.dx.optional(),
      role: itemFields.role.optional(),
      asset: itemFields.asset,
      w: itemFields.w,
      h: itemFields.h,
      y: itemFields.y,
      layer: itemFields.layer,
      element: decorationElement.optional(),
      lift,
      id: z.string().optional(),
      page,
    })
    .describe(
      'Place a platformer item (stop, dx, role: coin, block, hazard, step, gap, prop), or a canvas decoration (element, lift?). Returns its id',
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
      element: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          "canvas: fields merged into the decoration's element (x, y, width, height, rotation, text, fill…)",
        ),
      lift: nullable(lift.unwrap()),
      page,
    })
    .describe(
      'Move, resize or change a platformer item or a canvas decoration; null clears a field (one undo step)',
    ),
  removeStageItem: z
    .object({ op: z.literal('removeStageItem'), id: z.string(), page })
    .describe('Remove a platformer item or a canvas decoration'),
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
  doc: ArtboardDocument,
  op: Extract<StageOp, { op: 'setStage' }>,
  kind: StageKind,
  old: Stage | undefined,
): Stage {
  const same = old?.kind === kind ? old : undefined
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
    const src = op.src ?? prev?.src
    const bytes = src && GLB_DATA_URL.test(src) ? glbBytes(src) : null
    if (!src || !bytes || !glbJson(bytes) || glbLoadsOutside(src))
      throw new OpError('src: not a GLB; give the model as data:model/gltf-binary;base64,…')
    return { ...prev, kind, src, bounds: op.src || !prev ? glbBounds(bytes) : prev.bounds }
  }
  const theme = op.theme ?? (same && 'theme' in same ? same.theme : undefined)
  if (!theme) throw new OpError(`theme: a ${kind} stage needs a theme`)
  if (kind === 'road') {
    const prev = same?.kind === 'road' ? same : undefined
    return { ...prev, kind, theme, ...(op.field ? { field: op.field as never } : {}) }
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
    const unknown = unknownStageOf(doc, target)
    if (unknown)
      throw new OpError(
        `the stage is a ${String(unknown.kind)} stage of a newer GladOffice, which this version keeps but cannot edit: remove it first (kind null)`,
      )
    const clean = sanitizeStage(newStage(doc, op, op.kind, stageOf(doc, target)))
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
    const { op: _op, stop: id, page: _page, board: place, ...patch } = op
    if (place !== undefined) {
      if (stage.kind !== 'canvas') throw new OpError('board: boards belong to a canvas stage')
      setCanvasBoard(stage, id, place)
    }
    if (Object.keys(patch).length)
      setStageStop(doc, id, patch as { [K in keyof StageStop]?: StageStop[K] | null }, target)
    return { op: op.op, id }
  }
  if (stage.kind === 'canvas') return applyDecorationOp(stage, op)
  if (stage.kind !== 'strip') throw new OpError('items belong to a platformer (strip) stage')
  if (op.op === 'addStageItem') {
    const { op: _op, page: _page, id, element: _e, lift: _l, ...fields } = op
    if (fields.stop === undefined || fields.dx === undefined || fields.role === undefined)
      throw new OpError('a platformer item needs its stop, dx and role')
    known(fields.stop)
    const item = { ...fields, id: id ?? uid() } as StripItem
    if (stage.items?.some((i) => i.id === item.id))
      throw new OpError(`id "${item.id}" is already used`)
    if (!addStripItem(doc, item, target)) throw new OpError('the stage holds 400 items at most')
    return { op: op.op, created: item.id }
  }
  if (op.op === 'setStageItem') {
    if (op.stop !== undefined) known(op.stop)
    const { op: _op, page: _page, id, element: _e, lift: _l, ...patch } = op
    if (!setStripItem(doc, id, patch, target)) throw new OpError(`no item "${id}"`)
    return { op: op.op, id }
  }
  if (!removeStripItem(doc, op.id, target)) throw new OpError(`no item "${op.id}"`)
  return { op: op.op, id: op.id }
}

/** a decoration op on a canvas (10.7) */
function applyDecorationOp(
  stage: CanvasStage,
  op: Extract<StageOp, { op: 'addStageItem' | 'setStageItem' | 'removeStageItem' }>,
): OpRecord {
  if (op.op === 'addStageItem') {
    if (!op.element) throw new OpError('element: a canvas decoration is an element')
    const element = newElementOf({ ...op.element, ...(op.id ? { id: op.id } : {}) })
    if (typeof element === 'string') throw new OpError(`element: ${element}`)
    const decoration = { element, ...(op.lift ? { lift: op.lift } : {}) } as CanvasDecoration
    if (!addCanvasDecoration(stage, decoration))
      throw new OpError(`id "${element.id}" is already used, or the canvas holds 200 decorations`)
    return { op: op.op, created: element.id }
  }
  if (op.op === 'setStageItem') {
    const patch = { element: op.element as Partial<CanvasElement> | undefined, lift: op.lift }
    if (!setCanvasDecoration(stage, op.id, patch)) throw new OpError(`no decoration "${op.id}"`)
    const d = stage.decorations!.find((x) => x.element.id === op.id)!
    const problem = elementProblem(d.element)
    if (problem) throw new OpError(`element: it ${problem}`)
    return { op: op.op, id: op.id }
  }
  if (!removeCanvasDecoration(stage, op.id)) throw new OpError(`no decoration "${op.id}"`)
  return { op: op.op, id: op.id }
}

/** what `design read` shows of a stage: its kind, theme, stops and items by stop */
function describeStage(stage: Stage, stops: { id: string }[]) {
  const items = stage.kind === 'strip' ? (stage.items ?? []) : []
  return {
    kind: stage.kind,
    ...('theme' in stage ? { theme: stage.theme } : {}),
    ...(stage.kind === 'model' && stage.name ? { name: stage.name } : {}),
    stops: stops.map(({ id }) => {
      const { poster: _p, posterOf: _o, ...entry } = stage.stops?.[id] ?? {}
      const own = items.filter((i) => i.stop === id)
      const board = stage.kind === 'canvas' ? stage.boards?.[id] : undefined
      return {
        stop: id,
        ...entry,
        ...(own.length ? { items: own } : {}),
        ...(board ? { board } : {}),
      }
    }),
    ...(stage.kind === 'canvas' && stage.decorations?.length
      ? {
          decorations: stage.decorations.map(({ element: e, lift }) => ({
            id: e.id,
            type: e.type,
            box: [e.x, e.y, e.width, e.height],
            ...(e.rotation ? { rotation: e.rotation } : {}),
            ...(lift ? { lift } : {}),
          })),
        }
      : {}),
  }
}

function describe(doc: ArtboardDocument): Record<string, unknown> {
  if (docStaged(doc)) return doc.stage ? { stage: describeStage(doc.stage, stageStops(doc)) } : {}
  const pages = doc.pages.flatMap((p) =>
    p.stage ? [{ page: p.id, ...describeStage(p.stage, stageStops(doc, { page: p.id })) }] : [],
  )
  return pages.length ? { stages: pages } : {}
}

/** the `stage-recipes` guide topic: one recipe per kind (the CLI and MCP guide print it too) */
export const STAGE_GUIDE = `The continuous stage (docs/spec/slides-stage.md): one scene behind a whole deck, or behind a website page, with a camera stop per slide (per section on a website, top to bottom). Moving to the next slide moves the camera; scrolling a website moves it continuously. The slides' own elements stay ordinary elements. Everything about a move belongs to the stop it arrives at (as a transition is the arriving slide's); the stage's move replaces the slides' transitions.

Kinds: ${(['strip', 'model', 'road', 'canvas'] as const).map((k) => `${k} (${STAGE_KIND_NAMES[k].split('|')[0]})`).join(', ')}. Defaults: strip gap = the slide's width, 1600 ms, glide; model 1400 ms, settle; road gap 3000, 1500 ms, glide; canvas 1500 ms, glide.

Recipes:
- Platformer: setStage {kind:"strip", theme:"meadow"}; per slide setStageStop {stop, gap: 2400} for a longer walk; addStageItem {stop, dx: 600, role:"coin", y: 160} and {role:"block", dx: 900}; the hero jumps every block, hazard and gap on its own. Keep the slide's text off the lower fifth (the ground and the hero).
- 3D object: setStage {kind:"model", src:"data:model/gltf-binary;base64,…"}; per slide setStageStop {stop, pose:{x, y, size, rx, ry, rz}, motion:"spin"}; a stop without a pose keeps the previous one. Leave room for the object beside the text.
- Depth road: setStage {kind:"road", theme:"neon"}; per slide setStageStop {stop, bend: -0.4} to curve the road, gap for a longer flight. Each slide flies in as a billboard on the road.
- Canvas: setStage {kind:"canvas", depth:{tilt:10}}; per slide setStageStop {stop, board:{x, y, rotation, scale}} to place its board on the plane (units: 1 = 1 px of a 1080 px high slide; a board of scale 1 is the slide's size; a stop without a board lies 1350 below the previous one); addStageItem {element:{type:"shape", x, y, width, height, fill}, lift: 200} for decorations between the boards. The camera pans, zooms and turns to frame each board.
On a website give page (the page whose sections are the stops). design read shows the stage: its kind, theme, stops and items by stop.`

const TOPICS: GuideTopic[] = [
  {
    name: 'stage-recipes',
    summary:
      'the continuous stage: a platformer, a 3D object, a depth road or a canvas behind every slide',
    text: () => STAGE_GUIDE,
  },
]

/** the stage op group (design-ops.ts, DesignOpGroup) */
const STAGE_OPS: DesignOpGroup = {
  name: 'stage',
  summary:
    'the continuous stage behind a deck, a video or a website page: its kind, stops, moves and items',
  schemas: STAGE_OP_SCHEMAS,
  accepts: (doc) => doc.kind === 'deck' || doc.kind === 'video' || doc.kind === 'site',
  refusal: 'this op works on a deck, a video or a website only (kind deck, video or site)',
  apply: (doc, op) => applyStageOp(doc, op as StageOp),
  describe,
  notes: ['The continuous stage: recipes per kind in guide stage-recipes.'],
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
