// SPDX-License-Identifier: Apache-2.0
// The batch-3 page transitions (docs/spec/motion.md, 9.12): Material's app transitions
// (`shared-axis`, `container-transform`, `fade-through`) and the film burn. Keyframes on
// the new page, as the others are; the app ones have a back form (an app going back), and
// `shared-axis` an axis. Each played form is a CSS animation of its own, generated once.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect, ParamValue, PptxMapping } from '../registry'
import { fnv1a, mulberry32 } from '../random'
import { baked, round } from './kit-b2'
import { blot } from './transitions-b2'

/** Material's emphasized easing: app motion that settles quickly and quietly */
export const EMPHASIZED = 'cubic-bezier(0.2,0,0,1)'

/** the box `container-transform` grows from without a tapped element: a card across the middle (inset %) */
export const CT_BOX: [number, number, number, number] = [38, 10, 38, 10]

type Params = Record<string, ParamValue>

const transition = (
  id: string,
  duration: number,
  pptx: PptxMapping,
  keyframes: (params: Params) => MotionKeyframe[],
  easing = EMPHASIZED,
): MotionEffect => ({
  id,
  kind: 'transition',
  duration,
  easing,
  params: {},
  // the CSS is generated without a context (keyframes.ts): params may be missing
  keyframes: (ctx) => keyframes(ctx?.params ?? {}),
  reduced: 'fade',
  pptx,
  video: 'the old page is drawn under the new one',
})

/**
 * The new page from `from` to rest, unseen for the first 30 % (the old one fading out),
 * then fading in
 */
const fadeIn = (from: Omit<MotionKeyframe, 'o'>): MotionKeyframe[] => {
  const rest = Object.fromEntries(Object.keys(from).map((k) => [k, k === 'scale' ? 1 : 0]))
  return [
    { o: 0, ...from, opacity: 0 },
    { o: 0.3, opacity: 0 },
    { o: 1, ...rest, opacity: 1 },
  ]
}

export const BATCH3_TRANSITIONS: Record<string, MotionEffect> = {
  // its axis is an option of the Animate panel (9.18): x by default
  'shared-axis': {
    ...transition('shared-axis', 300, { effect: 'push', lossy: true }, (p) => {
      const back = p.back === true
      if (p.axis === 'z') return fadeIn({ scale: back ? 1.1 : 0.8 })
      const d = back ? -30 : 30
      return fadeIn(p.axis === 'y' ? { y: d } : { x: d })
    }),
    params: { axis: 'x' },
  },
  'container-transform': transition(
    'container-transform',
    360,
    { effect: 'zoom', lossy: true },
    (p) =>
      p.back === true
        ? [
            { o: 0, opacity: 0, scale: 0.96 },
            { o: 1, opacity: 1, scale: 1 },
          ]
        : [
            { o: 0, inset: [...CT_BOX], opacity: 0 },
            { o: 0.3, opacity: 1 },
            { o: 1, inset: [0, 0, 0, 0] },
          ],
  ),
  'fade-through': transition('fade-through', 300, { effect: 'fade', lossy: true }, () => {
    const [first, wait, end] = fadeIn({ scale: 0.92 })
    return [first!, { ...wait!, scale: 0.92 }, end!]
  }),
  'film-burn': transition(
    'film-burn',
    900,
    { effect: 'fade', lossy: true },
    () => {
      // a burn hole off centre, the same everywhere (seeded by the id), spreading while
      // the page comes from overexposed and warm to its own colours
      const seed = fnv1a('transition:film-burn')
      const rand = mulberry32(seed)
      const [cx, cy] = [25 + 50 * rand(), 25 + 50 * rand()]
      const frames = baked(10, 'cubic-bezier(0.5,0,0.3,1)', (q) => ({
        polygon: blot(seed, cx, cy, 2 + 150 * q),
        bright: round(3 - 2 * q, 1e3),
        sepia: round(0.7 * (1 - q), 1e3),
        saturate: round(1.6 - 0.6 * q, 1e3),
      }))
      // it burns in from nothing over the first 30 % (frame 3 is at 0.3)
      frames[0] = { ...frames[0]!, opacity: 0 }
      frames[3] = { ...frames[3]!, opacity: 1 }
      return frames
    },
    'linear',
  ),
}

/** the app transitions with a back form */
const BACK = new Set(['shared-axis', 'container-transform', 'fade-through'])

/**
 * The played forms of the batch-3 transitions beyond their own id, each a CSS animation
 * (`artboard-tr-<form>`): its effect and the params it is played with.
 */
export const TRANSITION_FORMS: Record<string, { id: string; params: Params }> = {
  'shared-axis-y': { id: 'shared-axis', params: { axis: 'y' } },
  'shared-axis-z': { id: 'shared-axis', params: { axis: 'z' } },
  'shared-axis-back': { id: 'shared-axis', params: { back: true } },
  'shared-axis-y-back': { id: 'shared-axis', params: { axis: 'y', back: true } },
  'shared-axis-z-back': { id: 'shared-axis', params: { axis: 'z', back: true } },
  'container-transform-back': { id: 'container-transform', params: { back: true } },
  // PowerPoint's own transitions with their effect options (docs/spec/motion.md, 2.11)
  'fade-black': { id: 'fade', params: { through: 'black' } },
  ...Object.fromEntries(
    (
      [
        ['wipe', 'left'],
        ['push', 'right'],
        ['cover', 'right'],
        ['uncover', 'right'],
      ] as const
    ).flatMap(([id, own]) =>
      ['left', 'right', 'top', 'bottom']
        .filter((side) => side !== own)
        .map((side) => [`${id}-from-${side}`, { id, params: { from: side } }]),
    ),
  ),
}

/**
 * The form a transition plays with these params, going forward or back: its id, or a form
 * of `TRANSITION_FORMS`. Going back, only the app transitions play (null: nothing).
 */
export function formOf(effect: string, params: Params = {}, back = false): string | null {
  if (back && !BACK.has(effect)) return null
  if (effect === 'fade-through') return effect
  // a plain transition's effect options: a form of its own when not its default
  if (effect === 'fade' && params.through === 'black') return 'fade-black'
  const side = `${effect}-from-${String(params.from)}`
  if (TRANSITION_FORMS[side]) return side
  const axis = effect === 'shared-axis' && (params.axis === 'y' || params.axis === 'z')
  const name = axis ? `${effect}-${String(params.axis)}` : effect
  return back ? `${name}-back` : name
}
