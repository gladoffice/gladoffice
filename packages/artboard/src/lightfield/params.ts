// SPDX-License-Identifier: Apache-2.0
/**
 * A light field's numbers (docs/spec/video.md, 14): each one's range and default, the
 * paths keyframes name them by, a field read from a file or an op made safe
 * (`sanitizeField`), and the field at a moment of its clock with its keyframes applied
 * (`fieldAt`). Pure and DOM-free: the ops, the file reader and the drawing share it.
 */
import type { FieldKey, FieldLayer, FieldTarget, LightField } from '../types-lightfield'
import { easing, isEasingId } from '../animation/easing'
import { DUST_PARAMS, sanitizeTarget } from './targets'

/**
 * [min, max, default]; `int`: a whole number that is never keyframed; `fixed`: a number
 * that is never keyframed (it shapes what is worked out once, as a flow's paths)
 */
type Range = readonly [number, number, number] | readonly [number, number, number, 'int' | 'fixed']

const BIG = 100_000

/** the camera's numbers */
export const CAMERA_PARAMS = {
  x: [-BIG, BIG, 0],
  y: [-BIG, BIG, 0],
  z: [-BIG, BIG, 1400],
  tx: [-BIG, BIG, 0],
  ty: [-BIG, BIG, 0],
  tz: [-BIG, BIG, 0],
  fov: [5, 150, 42],
  roll: [-3600, 3600, 0],
  /** depth of field (lightfield/dof.ts): the distance in focus, units */
  focus: [1, BIG, 1400],
  /** the blur, px of a 1080 px frame, of light far behind the focus (0: all sharp) */
  aperture: [0, 200, 0],
} as const satisfies Record<string, Range>

/** The field's playback rate is constant, so it has no key path. */
export const FIELD_SPEED = [0.25, 4, 1] as const

/** the field's keyable numbers */
export const FIELD_PARAMS = {
  bloom: [0, 4, 1],
  exposure: [0, 8, 1],
  flash: [0, 1, 0],
} as const satisfies Record<string, Range>

/** the most strands × points and dust specks one field draws (an untrusted file stays light) */
export const MAX_POINTS = 60_000
export const MAX_SPECKS = 30_000
export const MAX_LAYERS = 8
export const MAX_KEYS = 64
export const MAX_COLORS = 8

/** every layer number: its range, and its default for each kind (absent: not read) */
export const LAYER_PARAMS: Record<
  Exclude<keyof FieldLayer, 'kind' | 'form' | 'shape' | 'colors' | 'hidden' | 'from' | 'to'>,
  { range: Range; strands?: number; dust?: number; glow?: number; use: string }
> = {
  count: {
    range: [1, MAX_SPECKS, 0, 'int'],
    strands: 120,
    dust: 400,
    use: 'strands or specks (strands × points at most 60 000, specks 30 000)',
  },
  points: { range: [2, 600, 0, 'int'], strands: 220, use: 'points along each strand' },
  length: {
    range: [0, BIG, 0],
    strands: 1250,
    use: 'ribbon, tunnel, grid: half the strands’ length',
  },
  reveal: {
    range: [0, 1, 0],
    strands: 1,
    use: 'the part of each strand drawn from its middle (0 a point, 1 all; grid: its cross-section’s size)',
  },
  amp: {
    range: [-BIG, BIG, 0],
    strands: 215,
    use: 'the waves’ height (ribbon, tunnel, rings: wobble size)',
  },
  freq: {
    range: [0, 50, 0],
    strands: 1,
    use: 'how many waves along a strand, a multiple (grid: cross rings a 1000 units)',
  },
  phase: {
    range: [-BIG, BIG, 0],
    strands: 0,
    use: 'radians the waves are moved along (grid: units the rings have travelled towards +z)',
  },
  flow: {
    range: [-100, 100, 0],
    strands: 1.15,
    use: 'radians a second added to phase (grid: units a second)',
  },
  phaseSpread: {
    range: [-100, 100, 0],
    strands: 5.2,
    use: 'radians of phase from the first strand to the last',
  },
  spread: {
    range: [-BIG, BIG, 0],
    strands: 300,
    dust: 0.2,
    use: 'ribbon: its width; grid: half its width; rings: the share of the radius the rings fill; dust: a shell’s thickness, a share',
  },
  twist: {
    range: [-100, 100, 0],
    strands: 0,
    use: 'ribbon, tunnel: radians of turn per 1000 units; vortex: turns from rim to centre',
  },
  spin: {
    range: [-BIG, BIG, 0],
    strands: 0,
    use: 'radians every strand is turned about its axis (grid: the cross-section about z)',
  },
  turn: {
    range: [-3600, 3600, 0],
    strands: 0,
    dust: 0,
    use: 'degrees a second the layer turns about its axis',
  },
  radius: {
    range: [0, BIG, 0],
    strands: 400,
    dust: 300,
    use: 'tunnel, vortex, rings, dust: the radius; grid: half its height',
  },
  depth: {
    range: [-BIG, BIG, 0],
    strands: 0,
    use: 'vortex: how far the centre lies behind the rim',
  },
  tilt: {
    range: [0, 180, 0],
    strands: 0,
    use: 'rings: degrees the rings’ planes lean apart (0 one flat disc)',
  },
  wobble: { range: [-BIG, BIG, 0], strands: 0, use: 'rings: the waves round each ring, units' },
  stagger: {
    range: [0, 1, 0],
    strands: 0,
    dust: 0,
    use: 'how far each strand’s reveal lags the one before; dust: each speck’s converge, by its target’s x, left to right (0 together)',
  },
  gather: {
    range: [0, 1, 0],
    strands: 0,
    dust: 0,
    use: 'everything drawn into the layer’s centre (1 a point)',
  },
  blast: {
    range: [0, BIG, 0],
    strands: 0,
    dust: 0,
    use: 'units everything is thrown out from the centre',
  },
  twinkle: { range: [0, 1, 0], dust: 0.5, use: 'how much the specks flicker' },
  size: {
    range: [0, BIG, 0],
    dust: 1.6,
    glow: 60,
    use: 'dust: a speck’s size in px; glow: its radius in units',
  },
  width: { range: [0.1, 40, 0], strands: 1.25, use: 'a strand’s width in px of a 1080 px frame' },
  alpha: {
    range: [0, 8, 0],
    strands: 0.27,
    dust: 0.5,
    glow: 1,
    use: 'how bright, before exposure',
  },
  x: { range: [-BIG, BIG, 0], strands: 0, dust: 0, glow: 0, use: 'the layer’s centre' },
  y: { range: [-BIG, BIG, 0], strands: 0, dust: 0, glow: 0, use: 'the layer’s centre' },
  z: { range: [-BIG, BIG, 0], strands: 0, dust: 0, glow: 0, use: 'the layer’s centre' },
  rx: { range: [-3600, 3600, 0], strands: 0, dust: 0, use: 'degrees the layer is turned about x' },
  ry: { range: [-3600, 3600, 0], strands: 0, dust: 0, use: 'degrees about y' },
  rz: { range: [-3600, 3600, 0], strands: 0, dust: 0, use: 'degrees about z' },
  ...DUST_PARAMS,
}

export type LayerParam = keyof typeof LAYER_PARAMS
export const STRAND_FORMS = ['ribbon', 'tunnel', 'vortex', 'rings', 'grid'] as const
export const DUST_SHAPES = ['sphere', 'shell', 'disc', 'burst'] as const
export const LAYER_KINDS = ['strands', 'dust', 'glow'] as const
/** how a field's light is laid down (`light` adds up and blooms; `ink` for a pale ground) */
export const BLENDS = ['light', 'ink'] as const
/** ink (a pale ground): the most alpha a piece is drawn with, so glass stays see-through */
export const INK_ALPHA = 0.6

/** a layer's numbers with its kind's defaults filled in (what the drawing reads) */
export type ResolvedLayer = Required<Pick<FieldLayer, LayerParam>> & {
  kind: FieldLayer['kind']
  form: NonNullable<FieldLayer['form']>
  shape: NonNullable<FieldLayer['shape']>
  colors: string[]
  hidden: boolean
  /** the written (un-keyed) width and height: a grid shares its lines out over its walls by them */
  rest: { spread: number; radius: number }
  from?: FieldTarget
  to?: FieldTarget
}

/** the field with every default filled and its keys applied for one moment */
export interface ResolvedField {
  seed: number
  background?: string
  blend: NonNullable<LightField['blend']>
  camera: { [K in keyof typeof CAMERA_PARAMS]: number }
  bloom: number
  exposure: number
  flash: number
  layers: ResolvedLayer[]
  /** seconds on the field's clock */
  seconds: number
  /** the field resolved (what a flow's clock and a trail's earlier moment read) */
  field: LightField
}

export const DEFAULT_COLORS: Record<FieldLayer['kind'], string[]> = {
  strands: ['#30d6ff', '#6260ff', '#ff4eac', '#ffb256'],
  dust: ['#cfe3ff'],
  glow: ['#ffffff'],
}

const clampTo = (r: Range, v: number) => {
  const n = Math.min(r[1], Math.max(r[0], v))
  return r[3] === 'int' ? Math.round(n) : n
}

const HEX = /^#[0-9a-f]{6}$/i
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** the range of the number a path names, or null (an unknown path, or a whole number) */
export function rangeOfPath(field: Pick<LightField, 'layers'>, path: string): Range | null {
  const parts = path.split('.')
  if (parts.length === 1)
    return Object.hasOwn(FIELD_PARAMS, path)
      ? FIELD_PARAMS[path as keyof typeof FIELD_PARAMS]
      : null
  if (parts.length === 2 && parts[0] === 'camera')
    return Object.hasOwn(CAMERA_PARAMS, parts[1]!)
      ? CAMERA_PARAMS[parts[1] as keyof typeof CAMERA_PARAMS]
      : null
  if (parts.length !== 3 || parts[0] !== 'layers' || !/^\d+$/.test(parts[1]!)) return null
  const layer = field.layers[Number(parts[1])]
  const p = parts[2]!
  if (!layer || !Object.hasOwn(LAYER_PARAMS, p)) return null
  const def = LAYER_PARAMS[p as LayerParam]
  if (def.range[3] || def[layer.kind] === undefined) return null
  return def.range
}

function sanitizeLayer(raw: unknown): FieldLayer | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!(LAYER_KINDS as readonly unknown[]).includes(r.kind)) return null
  const kind = r.kind as FieldLayer['kind']
  const out: FieldLayer = { kind }
  if (kind === 'strands' && (STRAND_FORMS as readonly unknown[]).includes(r.form))
    out.form = r.form as FieldLayer['form']
  if (kind === 'dust' && (DUST_SHAPES as readonly unknown[]).includes(r.shape))
    out.shape = r.shape as FieldLayer['shape']
  if (Array.isArray(r.colors)) {
    const colors = r.colors.filter((c): c is string => typeof c === 'string' && HEX.test(c))
    if (colors.length) out.colors = colors.slice(0, MAX_COLORS).map((c) => c.toLowerCase())
  }
  if (r.hidden === true) out.hidden = true
  if (kind === 'dust')
    for (const k of ['from', 'to'] as const) {
      const t = sanitizeTarget(r[k])
      if (t) out[k] = t
    }
  for (const [key, def] of Object.entries(LAYER_PARAMS)) {
    const v = r[key]
    if (isNum(v) && def[kind] !== undefined)
      (out as unknown as Record<string, number>)[key] = clampTo(def.range, v)
  }
  return out
}

/** the layers' strands × points and specks kept within MAX_POINTS and MAX_SPECKS */
function capCounts(layers: FieldLayer[]) {
  let points = 0
  let specks = 0
  for (const l of layers) {
    if (l.kind === 'strands') {
      const per = l.points ?? LAYER_PARAMS.points.strands!
      const count = Math.max(
        1,
        Math.min(l.count ?? LAYER_PARAMS.count.strands!, Math.floor((MAX_POINTS - points) / per)),
      )
      if (count !== (l.count ?? LAYER_PARAMS.count.strands)) l.count = count
      points += count * per
    } else if (l.kind === 'dust') {
      const count = Math.max(1, Math.min(l.count ?? LAYER_PARAMS.count.dust!, MAX_SPECKS - specks))
      if (count !== (l.count ?? LAYER_PARAMS.count.dust)) l.count = count
      specks += count
    }
  }
}

/**
 * A light field from a file or an op, made safe: unknown fields dropped, numbers clamped to
 * their ranges, counts capped, keys sorted and limited to the paths that name a number.
 * Null when it has no layer it can draw.
 */
export function sanitizeField(raw: unknown): LightField | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const layers = (Array.isArray(r.layers) ? r.layers : [])
    .slice(0, MAX_LAYERS)
    .map(sanitizeLayer)
    .filter((l): l is FieldLayer => l !== null)
  if (!layers.length) return null
  capCounts(layers)
  const out: LightField = { layers }
  if (isNum(r.seed)) out.seed = Math.round(Math.abs(r.seed)) % 2 ** 32
  if (isNum(r.speed)) out.speed = clampTo(FIELD_SPEED, r.speed)
  if (isNum(r.still)) out.still = Math.max(0, Math.min(3_600_000, r.still))
  if (typeof r.background === 'string' && HEX.test(r.background))
    out.background = r.background.toLowerCase()
  if ((BLENDS as readonly unknown[]).includes(r.blend)) out.blend = r.blend as LightField['blend']
  for (const [key, range] of Object.entries(FIELD_PARAMS))
    if (isNum(r[key])) (out as unknown as Record<string, number>)[key] = clampTo(range, r[key])
  if (r.camera && typeof r.camera === 'object') {
    const cam: Record<string, number> = {}
    for (const [key, range] of Object.entries(CAMERA_PARAMS)) {
      const v = (r.camera as Record<string, unknown>)[key]
      if (isNum(v)) cam[key] = clampTo(range, v)
    }
    if (Object.keys(cam).length) out.camera = cam
  }
  if (r.keys && typeof r.keys === 'object') {
    const keys: Record<string, FieldKey[]> = {}
    for (const [path, list] of Object.entries(r.keys as Record<string, unknown>).slice(0, 256)) {
      const range = rangeOfPath(out, path)
      if (!range || !Array.isArray(list)) continue
      const kept = list
        .filter((k): k is FieldKey => !!k && isNum(k.at) && isNum(k.value))
        .slice(0, MAX_KEYS)
        .map((k) => ({
          at: Math.max(0, k.at),
          value: clampTo(range, k.value),
          ...(typeof k.ease === 'string' && isEasingId(k.ease) ? { ease: k.ease } : {}),
        }))
        .sort((a, b) => a.at - b.at)
      if (kept.length) keys[path] = kept
    }
    if (Object.keys(keys).length) out.keys = keys
  }
  return out
}

/** the value of a keyframed number `ms` into the clock: held before the first key and after the last */
export function keyValue(keys: readonly FieldKey[], ms: number): number {
  const first = keys[0]!
  if (ms <= first.at || keys.length === 1) return first.value
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]!
    const b = keys[i + 1]!
    if (ms < b.at) {
      const span = b.at - a.at
      const p = span > 0 ? easing(a.ease)((ms - a.at) / span) : 1
      return a.value + (b.value - a.value) * p
    }
  }
  return keys[keys.length - 1]!.value
}

function resolveLayer(l: FieldLayer): ResolvedLayer {
  const out = {
    kind: l.kind,
    form: l.form ?? 'ribbon',
    shape: l.shape ?? 'sphere',
    colors: l.colors?.length ? l.colors : DEFAULT_COLORS[l.kind],
    hidden: !!l.hidden,
    rest: {
      spread: l.spread ?? LAYER_PARAMS.spread[l.kind] ?? 0,
      radius: l.radius ?? LAYER_PARAMS.radius[l.kind] ?? 0,
    },
    ...(l.from ? { from: l.from } : {}),
    ...(l.to ? { to: l.to } : {}),
  } as ResolvedLayer
  for (const [key, def] of Object.entries(LAYER_PARAMS))
    (out as unknown as Record<string, number>)[key] =
      (l as unknown as Record<string, number | undefined>)[key] ?? def[l.kind] ?? def.range[2]
  return out
}

/**
 * The field `ms` into its element's clock: every default filled in and every keyframed
 * number at its value then (keys on paths the field no longer has are ignored).
 */
export function fieldAt(field: LightField, ms: number): ResolvedField {
  return fieldAtClock(field, ms * (field.speed ?? FIELD_SPEED[2]))
}

/** Resolves a moment already on the field's clock, including the earlier end of a trail. */
export function fieldAtClock(field: LightField, fieldMs: number): ResolvedField {
  const camera = Object.fromEntries(
    Object.entries(CAMERA_PARAMS).map(([k, r]) => [
      k,
      (field.camera as Record<string, number | undefined> | undefined)?.[k] ?? r[2],
    ]),
  ) as ResolvedField['camera']
  const out: ResolvedField = {
    seed: field.seed ?? 1,
    blend: field.blend ?? 'light',
    camera,
    bloom: field.bloom ?? FIELD_PARAMS.bloom[2],
    exposure: field.exposure ?? FIELD_PARAMS.exposure[2],
    flash: field.flash ?? FIELD_PARAMS.flash[2],
    layers: field.layers.slice(0, MAX_LAYERS).map(resolveLayer),
    seconds: Math.max(0, fieldMs) / 1000,
    field,
    ...(field.background ? { background: field.background } : {}),
  }
  for (const [path, keys] of Object.entries(field.keys ?? {})) {
    if (!keys.length) continue
    const v = keyValue(keys, fieldMs)
    const parts = path.split('.')
    if (parts.length === 1 && Object.hasOwn(FIELD_PARAMS, path))
      (out as unknown as Record<string, number>)[path] = v
    else if (parts[0] === 'camera' && Object.hasOwn(CAMERA_PARAMS, parts[1]!))
      (out.camera as Record<string, number>)[parts[1]!] = v
    else if (parts[0] === 'layers') {
      const layer = out.layers[Number(parts[1])]
      if (layer && Object.hasOwn(LAYER_PARAMS, parts[2]!))
        (layer as unknown as Record<string, number>)[parts[2]!] = v
    }
  }
  return out
}
