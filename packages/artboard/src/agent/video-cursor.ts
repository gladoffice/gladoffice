// SPDX-License-Identifier: Apache-2.0
/**
 * The cursorPath op of the video op group (docs/spec/video.md, 6, Cursor path): a pointer
 * picture's stops, holds and clicks written as ordinary Custom motion steps the user edits
 * afterwards in the keyframe lane (the motion itself: video/cursor-path.ts). DOM-free.
 */
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { effectsOf, nextOrder, setEffects } from '../animation/effects'
import { keyframesParam } from '../animation/effects/keyframes'
import { sampleTimeline } from '../animation/sample'
import { buildTimeline } from '../animation/timeline-build'
import { pageContext } from '../animation/timeline'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../types'
import {
  CLICK_DELAY,
  CURSOR_DEFAULTS,
  CursorError,
  MOVE_MAX,
  MOVE_MIN,
  cursorKeyframes,
  planCursor,
  type CursorSettings,
} from '../video/cursor-path'
import { ARROW_POINTER_PATH, HAND_POINTER_PATH, HAND_POINTER_SRC } from './video-motion-guide'
import { element, elementId, type OpRecord } from './op-common'

/** the pointer drawings' tips, % of the picture (both 96 × 128: video-motion-guide.ts) */
const ARROW_TIP: [number, number] = [14.6, 7.8]
const HAND_TIP: [number, number] = [43.8, 7]

const ms = (what: string) => z.number().min(0).describe(`${what}, ms ≥ 0`)

const stop = z
  .object({
    x: z
      .number()
      .min(-100000)
      .max(100000)
      .describe(
        'the tip, page px as laid out, -100000-100000 (inside a camera group: before the camera moves it)',
      ),
    y: z.number().min(-100000).max(100000).describe('the tip, page px as laid out, -100000-100000'),
    at: ms(
      "when the tip arrives, on the scene's clock (the first stop and an appear stop: when it shows; default: right after the stop before)",
    ).optional(),
    move: z
      .number()
      .min(150)
      .max(5000)
      .optional()
      .describe(
        `ms the move to it takes, 150-5000 (default from the distance, ${MOVE_MIN}-${MOVE_MAX})`,
      ),
    hold: ms(
      'it rests there before the next move (default 400, 600 with a click, 300 for the first)',
    ).optional(),
    click: z.boolean().optional().describe(`a press ${CLICK_DELAY} ms after it arrives`),
    appear: z
      .boolean()
      .optional()
      .describe('it shows here after a hidden gap instead of moving here'),
    bend: z
      .number()
      .min(-0.5)
      .max(0.5)
      .optional()
      .describe(
        "the arc's bend, a signed fraction of the distance, -0.5-0.5 (default ±0.17, alternating)",
      ),
  })
  .strict()

const setting = (key: keyof CursorSettings, schema: z.ZodNumber, what: string) =>
  schema.optional().describe(`${what} (default ${CURSOR_DEFAULTS[key]})`)

export const CURSOR_SCHEMAS = {
  cursorPath: z
    .object({
      op: z.literal('cursorPath'),
      id: elementId.describe('the cursor: a pointer picture (svg-cursor-arrow, svg-cursor-hand)'),
      stops: z.array(stop).min(2).max(32).describe('2-32 stops in order, the first where it shows'),
      tip: z
        .tuple([z.number().min(0).max(100), z.number().min(0).max(100)])
        .optional()
        .describe(
          'the tip in % of the picture, 0-100 each (default: the arrow 14.6, 7.8; the hand 43.8, 7)',
        ),
      camera: elementId
        .optional()
        .describe('the group whose zoom it counters (default: every group it is in)'),
      seed: z
        .number()
        .int()
        .min(0)
        .max(4294967295)
        .optional()
        .describe('the tremor pattern, a seed 0-4294967295'),
      bend: setting(
        'bend',
        z.number().min(0).max(0.5),
        'the arcs bend, a fraction 0-0.5 of the distance',
      ),
      overshoot: setting(
        'overshoot',
        z.number().min(0).max(40),
        'px 0-40 past each stop, at most 5 % of the move',
      ),
      settle: setting(
        'settle',
        z.number().min(50).max(2000),
        'ms 50-2000 it takes back onto the stop',
      ),
      fade: setting('fade', z.number().min(0).max(2000), 'ms 0-2000 of each fade in and out'),
      press: setting(
        'press',
        z.number().min(0.3).max(1),
        'the scale factor 0.3-1 at the bottom of a click',
      ),
      hideAfter: setting(
        'hideAfter',
        z.number().min(300).max(60000),
        'ms 300-60000: a longer rest hides it',
      ),
      counter: setting(
        'counter',
        z.number().min(0).max(1),
        'the exponent 0-1 of the counter-scale zoom^-counter',
      ),
      tremor: z.number().min(0).max(10).optional().describe('px 0-10 of seeded drift (default 1)'),
    })
    .strict()
    .describe(
      'Move a cursor like a hand through stops: arcs that slow late, an overshoot that settles, a press dip at each click, fades while it rests, a counter-scale inside a zooming camera. Writes two Custom motion steps (replacing the ones it wrote before); returns the press times',
    ),
}

export type CursorOp = z.infer<typeof CURSOR_SCHEMAS.cursorPath>

export const isCursorOp = (op: { op: string }): op is CursorOp => op.op in CURSOR_SCHEMAS

export const CURSOR_NOTES = [
  'cursorPath: a demo\'s pointer in one op: put the pointer picture (svg-cursor-arrow or svg-cursor-hand) inside the camera group, then give its stops: the tip\'s x, y as laid out, at (ms it arrives) or move (ms the move takes), hold, click true. It writes two Custom motion steps (the move, params.cursorPath "move"; the tremor, "tremor") that the user can edit; calling it again on the same cursor replaces them. It returns clicks (ms of each press): put a click sound and any ripple there. appear true on a stop shows it there after a hidden gap; a rest longer than hideAfter (1500 ms) hides it by itself.',
]

const B64 = /^data:image\/svg\+xml;base64,/

/** the tip of a known pointer drawing, else the arrow's */
function tipOf(el: CanvasElement): [number, number] {
  const src = (el as { src?: unknown }).src
  if (typeof src !== 'string') return ARROW_TIP
  if (src === HAND_POINTER_SRC) return HAND_TIP
  let svg = ''
  try {
    svg = B64.test(src) ? atob(src.replace(B64, '')) : decodeURIComponent(src)
  } catch {}
  if (svg.includes(HAND_POINTER_PATH.slice(0, 24))) return HAND_TIP
  if (svg.includes(ARROW_POINTER_PATH.slice(0, 24))) return ARROW_TIP
  return /hand/i.test(el.name ?? '') ? HAND_TIP : ARROW_TIP
}

/** the groups `id` is in, outermost first */
function groupsOf(page: Page, id: string): CanvasElement[] {
  const walk = (list: CanvasElement[], path: CanvasElement[]): CanvasElement[] | null => {
    for (const el of list) {
      if (el.id === id) return path
      if (el.type === 'group') {
        const hit = walk(el.children, [...path, el])
        if (hit) return hit
      }
    }
    return null
  }
  return walk(page.elements, []) ?? []
}

/** what the op wrote before on an element */
const generated = (a: ElementAnimation) => a.params?.cursorPath !== undefined

export function applyCursorOp(doc: ArtboardDocument, op: CursorOp): OpRecord {
  const { el, page } = element(doc, op.id)
  const set: CursorSettings = { ...CURSOR_DEFAULTS }
  for (const key of Object.keys(CURSOR_DEFAULTS) as (keyof CursorSettings)[])
    if (op[key] !== undefined) set[key] = op[key]!
  let plan
  try {
    plan = planCursor(op.stops, set)
  } catch (err) {
    if (err instanceof CursorError) throw new OpError(err.message, 'out_of_range')
    throw err
  }
  const groups = groupsOf(page, el.id)
  let cameras = groups
  if (op.camera !== undefined) {
    cameras = groups.filter((g) => g.id === op.camera)
    if (!cameras.length) {
      element(doc, op.camera)
      throw new OpError(`element "${op.camera}" is not a group the cursor "${op.id}" is in`)
    }
  }
  // the steps it wrote before go first, so the camera is read without them
  const kept = effectsOf(el).filter((a) => !generated(a))
  setEffects(el, kept)
  let zoom = (_t: number) => 1
  if (cameras.length && set.counter > 0) {
    const timeline = buildTimeline(page, pageContext(doc, page))
    zoom = (t) =>
      cameras.reduce((k, g) => k * (sampleTimeline(timeline, t).get(g.id)?.scale ?? 1), 1)
  }
  const tip = op.tip ?? tipOf(el)
  // the stops are page px; a group's children are placed relative to its top-left corner
  const [gx, gy] = groups.reduce(([x, y], g) => [x + g.x, y + g.y], [0, 0])
  const rest: [number, number] = [
    gx + el.x + (tip[0] / 100) * el.width,
    gy + el.y + (tip[1] / 100) * el.height,
  ]
  const { start, duration, kf } = cursorKeyframes(plan, set, rest, zoom)
  const order = nextOrder(page.elements)
  const step = (params: ElementAnimation['params']): ElementAnimation => ({
    effect: 'keyframes',
    duration: Math.round(duration),
    delay: 0,
    trigger: 'auto',
    order,
    at: Math.round(start),
    params,
  })
  const tremor = op.tremor ?? 1
  setEffects(el, [
    ...kept,
    step({ kf: keyframesParam(kf), origin: `${tip[0]} ${tip[1]}`, cursorPath: 'move' }),
    ...(tremor > 0
      ? [
          step({
            kf: '[{"offset":0}]',
            add: true,
            noise: tremor,
            noiseHz: 7,
            ...(op.seed !== undefined ? { seed: op.seed } : {}),
            cursorPath: 'tremor',
          }),
        ]
      : []),
  ])
  return { op: op.op, id: el.id, index: kept.length, clicks: plan.clicks.map(Math.round) }
}
