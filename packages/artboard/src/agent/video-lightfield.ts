// SPDX-License-Identifier: Apache-2.0
/**
 * The light field ops of the video op group (docs/spec/video.md, 14, AI, the CLI and MCP):
 * add a light field, change its field, and key one of its numbers. The schemas come from
 * the numbers' table (lightfield/params.ts), so each range is said once; every field an op
 * writes goes through `sanitizeField`. DOM-free and Node-free.
 */
import { z } from 'zod'
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import { EASING_IDS, isEasingId } from '../animation/easing'
import {
  BLENDS,
  CAMERA_PARAMS,
  DUST_SHAPES,
  FIELD_PARAMS,
  FIELD_SPEED,
  LAYER_KINDS,
  LAYER_PARAMS,
  MAX_COLORS,
  MAX_KEYS,
  MAX_LAYERS,
  STRAND_FORMS,
  rangeOfPath,
  sanitizeField,
  type LayerParam,
} from '../lightfield/params'
import type { ArtboardDocument, FieldKey, LightField, LightFieldElement } from '../types'
import { pageHeight } from '../utils/pages'
import { uid } from '../utils/id'
import {
  boxFields,
  element,
  elementId,
  locate,
  pageIndex,
  pageRef,
  stackIndex,
  type OpRecord,
} from './op-common'

type Range = readonly [number, number, number] | readonly [number, number, number, 'int' | 'fixed']

/** a number of the table: its range, its unit, and what it is for */
const number = (range: Range, unit: string, what: string) =>
  (range[3] === 'int' ? z.number().int() : z.number())
    .min(range[0])
    .max(range[1])
    .describe(`${range[0]} to ${range[1]} ${unit}: ${what}`)

/**
 * each layer number's unit (world units: 1 unit at the origin is 1 px of a 1080 px frame from
 * the default camera)
 */
const LAYER_UNIT: Record<LayerParam, string> = {
  count: 'count',
  points: 'count',
  length: 'units',
  reveal: 'fraction',
  amp: 'units',
  freq: 'multiple',
  phase: 'radians',
  flow: 'radians a second',
  phaseSpread: 'radians',
  spread: 'units (rings, dust: a fraction)',
  twist: 'radians per 1000 units (vortex: turns)',
  spin: 'radians',
  turn: 'degrees a second',
  radius: 'units',
  depth: 'units',
  tilt: 'degrees',
  wobble: 'units',
  stagger: 'fraction',
  gather: 'fraction',
  blast: 'units',
  twinkle: 'fraction',
  size: 'px (glow: units)',
  width: 'px of a 1080 px frame',
  alpha: 'multiple',
  x: 'units',
  y: 'units',
  z: 'units',
  rx: 'degrees',
  ry: 'degrees',
  rz: 'degrees',
  converge: 'fraction',
  spiral: 'radians',
  curl: 'units a second',
  curlScale: 'units',
  octaves: 'count',
  swirl: 'units a second',
  wind: 'multiple',
  front: 'units',
  scatter: 'units',
  trail: 'seconds',
}

/** the kinds that read a layer number, with their defaults: "strands 120, dust 400" */
const defaults = (p: LayerParam) =>
  LAYER_KINDS.filter((k) => LAYER_PARAMS[p][k] !== undefined)
    .map((k) => `${k} ${LAYER_PARAMS[p][k]}`)
    .join(', ')

/** a shape dust is sampled from (lightfield/targets.ts sanitizeTarget has the same bounds) */
const targetSchema = z
  .object({
    text: z.string().min(1).max(200).optional().describe('the text (\\n splits lines)'),
    font: z
      .string()
      .max(80)
      .optional()
      .describe('its font family, one the document uses (default Inter)'),
    weight: z
      .number()
      .int()
      .min(100)
      .max(900)
      .optional()
      .describe('100 to 900, the font weight level (default 700)'),
    size: z
      .number()
      .min(4)
      .max(2000)
      .optional()
      .describe('units, px of a 1080 px frame (default 200)'),
    tracking: z
      .number()
      .min(-200)
      .max(1000)
      .optional()
      .describe('units between letters (default 0)'),
    picture: z
      .string()
      .regex(/^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/)
      .optional()
      .describe('a picture or SVG as a data URL (its opaque pixels); never a web address'),
    width: z.number().min(1).optional().describe("the picture's box, units (default 540 high)"),
    height: z.number().min(1).optional().describe("the picture's box, units, at least 1"),
    x: z.number().optional().describe("units from the layer's centre, any (default 0)"),
    y: z.number().optional().describe("units from the layer's centre, up +y, any (default 0)"),
  })
  .strict()
  .describe('a text or a picture (one of the two)')

const layerSchema = z
  .object({
    kind: z
      .enum(LAYER_KINDS)
      .describe('strands (glowing lines), dust (specks) or glow (a soft light)'),
    form: z.enum(STRAND_FORMS).optional().describe('strands: the formula (default ribbon)'),
    shape: z.enum(DUST_SHAPES).optional().describe('dust: where the specks lie (default sphere)'),
    colors: z
      .array(z.string().regex(/^#[0-9a-fA-F]{6}$/))
      .min(1)
      .max(MAX_COLORS)
      .optional()
      .describe('#rrggbb colours spread over the strands or specks; a glow takes the first'),
    hidden: z.literal(true).optional(),
    from: targetSchema
      .optional()
      .describe('dust: the specks lie on samples of this text or picture (instead of shape)'),
    to: targetSchema
      .optional()
      .describe('dust: the text or picture `converge` brings the specks onto, left to right'),
    ...(Object.fromEntries(
      (Object.keys(LAYER_PARAMS) as LayerParam[]).map((p) => [
        p,
        number(
          LAYER_PARAMS[p].range,
          LAYER_UNIT[p],
          `${LAYER_PARAMS[p].use} (default ${defaults(p)})`,
        ).optional(),
      ]),
    ) as Record<LayerParam, z.ZodOptional<z.ZodNumber>>),
  })
  .strict()

const keySchema = z
  .object({
    at: z.number().min(0).describe("ms on the element's clock"),
    value: z
      .number()
      .describe("the number then, in the path's own unit; any, clamped to the path's range"),
    ease: z
      .string()
      .optional()
      .describe(
        `the easing to the next key (${EASING_IDS.slice(0, 6).join(', ')}, …; default linear)`,
      ),
  })
  .strict()

const keysSchema = z
  .array(keySchema)
  .min(1)
  .max(MAX_KEYS)
  .describe(`at most ${MAX_KEYS} keys; before the first and after the last the value holds`)

const cameraNumber = (k: keyof typeof CAMERA_PARAMS, what: string) =>
  number(
    CAMERA_PARAMS[k],
    k === 'fov' || k === 'roll' ? 'degrees' : k === 'aperture' ? 'px of a 1080 px frame' : 'units',
    `${what} (default ${CAMERA_PARAMS[k][2]})`,
  )
const CAMERA_WHAT: Record<keyof typeof CAMERA_PARAMS, string> = {
  x: 'the camera',
  y: 'the camera (up is +y)',
  z: 'the camera',
  tx: 'the point looked at',
  ty: 'the point looked at',
  tz: 'the point looked at',
  fov: 'vertical field of view, degrees',
  roll: 'degrees about the line of sight',
  focus: 'depth of field: the distance from the camera that is sharp, units',
  aperture:
    'depth of field: the blur in px (of a 1080 px frame) of light far behind the focus; nearer light blurs more; 0 all sharp',
}
const cameraShape = (nullable: boolean) =>
  z
    .object(
      Object.fromEntries(
        (Object.keys(CAMERA_PARAMS) as (keyof typeof CAMERA_PARAMS)[]).map((k) => {
          const n = cameraNumber(k, CAMERA_WHAT[k])
          return [k, nullable ? n.nullable().optional() : n.optional()]
        }),
      ),
    )
    .strict()
    .describe(
      'a perspective camera; from the default (z 1400, fov 42) 1 unit at the origin is 1 px of a 1080 px frame',
    )

const FIELD_WHAT: Record<keyof typeof FIELD_PARAMS, string> = {
  bloom: 'the glow around bright light',
  exposure: "every layer's light times this",
  flash: 'a white flash over everything',
}

/** the field's own fields; `patch`: each one may be null (removed) */
const fieldShape = (patch: boolean) => {
  const opt = <T extends z.ZodType>(t: T) => (patch ? t.nullable().optional() : t.optional())
  return {
    seed: opt(
      z.number().int().min(0).describe('0 or more: the seed of every random choice (default 1)'),
    ),
    speed: opt(number(FIELD_SPEED, 'times', 'how fast the field clock runs (default 1)')),
    still: opt(
      z.number().min(0).describe("ms on its clock the element's picture shows (default 0)"),
    ),
    background: opt(
      z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .describe('#rrggbb under the light; absent: see-through'),
    ),
    blend: opt(
      z
        .enum(BLENDS)
        .describe(
          'light (default): light adds up and blooms, for a dark ground; ink: laid normal-over, alpha at most 0.6, no bloom, for a pale ground',
        ),
    ),
    camera: patch ? cameraShape(true).nullable().optional() : cameraShape(false).optional(),
    ...(Object.fromEntries(
      (Object.keys(FIELD_PARAMS) as (keyof typeof FIELD_PARAMS)[]).map((k) => [
        k,
        opt(
          number(
            FIELD_PARAMS[k],
            k === 'flash' ? 'fraction' : 'multiple',
            `${FIELD_WHAT[k]} (default ${FIELD_PARAMS[k][2]})`,
          ),
        ),
      ]),
    ) as Record<keyof typeof FIELD_PARAMS, z.ZodOptional<z.ZodNumber>>),
    keys: opt(
      z
        .record(z.string(), keysSchema)
        .describe('keys by path: camera.z, bloom, exposure, flash, layers.<n>.<number>'),
    ),
  }
}

const layersSchema = z
  .array(layerSchema)
  .min(1)
  .max(MAX_LAYERS)
  .describe('drawn in order, their light added together')

export const LIGHTFIELD_SCHEMAS = {
  addLightField: z
    .object({
      op: z.literal('addLightField'),
      page: pageRef,
      id: z.string().optional(),
      ...boxFields,
      index: stackIndex,
      field: z
        .object({ ...fieldShape(false), layers: layersSchema })
        .strict()
        .describe('the light field: layers, camera, bloom, exposure, flash, speed, keys'),
    })
    .strict()
    .describe(
      'Add a light field (glowing strands, dust and glows in 3D, keyframed; guide video-motion, Light fields); the whole scene unless x/y/width/height are given. Returns the new id',
    ),
  setLightField: z
    .object({
      op: z.literal('setLightField'),
      id: elementId,
      field: z
        .object({ ...fieldShape(true), layers: layersSchema.optional() })
        .strict()
        .describe(
          'the fields given replace its own (layers and keys whole); camera merges key by key; null removes one',
        ),
    })
    .strict()
    .describe("Change a light field's field"),
  keyLightField: z
    .object({
      op: z.literal('keyLightField'),
      id: elementId,
      path: z
        .string()
        .describe('the number: camera.z, bloom, exposure, flash, layers.<n>.<number>'),
      keys: keysSchema.nullable().describe('its keys; null removes them'),
    })
    .strict()
    .describe(
      "Key one number of a light field on the element's clock (replaces that number's keys)",
    ),
}

export type LightFieldOp = {
  [K in keyof typeof LIGHTFIELD_SCHEMAS]: z.infer<(typeof LIGHTFIELD_SCHEMAS)[K]>
}[keyof typeof LIGHTFIELD_SCHEMAS]

export const isLightFieldOp = (op: { op: string }): op is LightFieldOp =>
  Object.hasOwn(LIGHTFIELD_SCHEMAS, op.op)

/** a field made safe, or refused */
function safe(raw: unknown): LightField {
  const field = sanitizeField(raw)
  if (!field) throw new OpError('a light field needs at least one layer')
  return field
}

/** every path a key may name in `field` */
function pathsOf(field: LightField): string[] {
  const out = [
    ...Object.keys(FIELD_PARAMS),
    ...Object.keys(CAMERA_PARAMS).map((k) => `camera.${k}`),
  ]
  field.layers.forEach((_, n) => {
    for (const p of Object.keys(LAYER_PARAMS))
      if (rangeOfPath(field, `layers.${n}.${p}`)) out.push(`layers.${n}.${p}`)
  })
  return out
}

function lightFieldOf(doc: ArtboardDocument, id: string): LightFieldElement {
  const { el } = element(doc, id)
  if (el.type !== 'lightfield') throw new OpError(`"${id}" is a ${el.type}, not a light field`)
  return el
}

export function applyLightFieldOp(doc: ArtboardDocument, op: LightFieldOp): OpRecord {
  if (op.op === 'addLightField') {
    const page = doc.pages[pageIndex(doc, op.page)]!
    if (op.id !== undefined && locate(doc, op.id))
      throw new OpError(`element id "${op.id}" is already used`)
    const el: LightFieldElement = {
      id: op.id ?? uid(),
      type: 'lightfield',
      x: op.x ?? 0,
      y: op.y ?? 0,
      width: op.width ?? doc.width,
      height: op.height ?? pageHeight(doc, page),
      rotation: 0,
      opacity: 1,
      field: safe(op.field),
    }
    const index =
      op.index === undefined ? page.elements.length : Math.min(op.index, page.elements.length)
    page.elements.splice(index, 0, el)
    return { op: op.op, page: page.id, created: el.id }
  }
  const el = lightFieldOf(doc, op.id)
  if (op.op === 'setLightField') {
    const next: Record<string, unknown> = { ...el.field }
    for (const [key, v] of Object.entries(op.field)) {
      if (v === undefined) continue
      if (v === null) delete next[key]
      else if (key === 'camera') {
        const camera: Record<string, unknown> = { ...el.field.camera }
        for (const [k, c] of Object.entries(v as Record<string, number | null | undefined>))
          if (c === null) delete camera[k]
          else if (c !== undefined) camera[k] = c
        next.camera = camera
      } else next[key] = v
    }
    // keys on paths whose layer is gone are dropped here
    el.field = safe(next)
    return { op: op.op, id: el.id }
  }
  if (!rangeOfPath(el.field, op.path)) {
    const paths = pathsOf(el.field)
    const guess = didYouMean(op.path, paths)
    throw new OpError(
      `"${op.path}" is not a number of this light field (e.g. ${paths
        .filter((p) => p !== guess)
        .slice(0, 4)
        .join(', ')})`,
      'op_rejected',
      { available: paths.slice(0, 40), ...(guess ? { did_you_mean: guess } : {}) },
    )
  }
  const keys = { ...el.field.keys }
  if (op.keys === null) delete keys[op.path]
  else {
    const bad = op.keys.find((k) => k.ease !== undefined && !isEasingId(k.ease))
    if (bad) throw new OpError(`ease "${bad.ease}" is not an easing id (${EASING_IDS.join(', ')})`)
    keys[op.path] = op.keys as FieldKey[]
  }
  // values clamped to the path's range, keys sorted
  el.field = safe({ ...el.field, keys })
  return { op: op.op, id: el.id }
}

export const LIGHTFIELD_NOTES = [
  "Light fields (addLightField, setLightField, keyLightField): glowing strands, dust and glows in 3D for hero, abstract, light and energy shots, keyframed by path (layers.0.reveal, camera.z) in ms on the element's clock. Never behind text that must be read; recipes: guide video-motion, Light fields.",
]
