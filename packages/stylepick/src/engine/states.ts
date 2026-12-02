// SPDX-License-Identifier: Apache-2.0
/**
 * Interaction states (docs/spec/stylepick.md 5.8.8): how a web export's buttons, cards and
 * pictures answer hover and press, from the motion option's family, its own `states` and the
 * shapes item's shadow.
 */
import { cleanStates, DEFAULT_STATES, type InteractionStates } from '@gladoffice/artboard/model'
import type { MotionValues, StateLook } from '../items/motion'
import type { ShapeValues } from '../items/types'

type Pair = { hover: StateLook; press: StateLook }
const look = (
  tint: number,
  lift: number,
  duration: number,
  easing: string,
  shadow = 0,
): StateLook => ({ tint, lift, shadow, duration, easing })
const SPRING = 'cubic-bezier(.34,1.56,.64,1)'
const EXPO = 'cubic-bezier(.16,1,.3,1)'
const STANDARD = 'cubic-bezier(.4,0,.2,1)'

/** each motion family's numbers; `smooth` is the export's defaults */
const FAMILIES: Record<string, Pair> = {
  none: { hover: look(0.1, 2, 120, 'ease-out'), press: look(0.18, 0, 80, 'ease-out') },
  calm: {
    hover: look(0.08, 2, 240, 'cubic-bezier(.25,.1,.25,1)'),
    press: look(0.14, 0, 120, 'ease-out'),
  },
  smooth: DEFAULT_STATES,
  spring: { hover: look(0.14, 5, 260, SPRING), press: look(0.22, -1, 90, SPRING) },
  'stop-motion': {
    hover: look(0.16, 3, 160, 'steps(2,end)'),
    press: look(0.24, -1, 80, 'steps(1,end)'),
  },
  showcase: { hover: look(0.12, 6, 320, EXPO), press: look(0.2, 2, 140, EXPO) },
  editorial: { hover: look(0.08, 0, 180, 'ease-out'), press: look(0.14, 0, 100, 'ease-out') },
  cinematic: { hover: look(0.1, 2, 400, STANDARD), press: look(0.16, 0, 160, STANDARD) },
}

/** a motion option's family: its id up to the family name; unknown or none, `smooth` */
export function motionFamily(id: string | undefined): string {
  if (!id) return 'smooth'
  const family = Object.keys(FAMILIES)
    .sort((a, b) => b.length - a.length)
    .find((f) => id === f || id.startsWith(`${f}-`))
  return family ?? 'smooth'
}

/**
 * The states a document takes from its motion option (`motionId`, `motion`) and its shapes
 * option: the family's numbers, the option's own `states` over them, then the shape's depth (a
 * soft shadow deepens while the hover lifts, a hard one is what a press sinks into).
 */
export function statesOf(
  motionId: string | undefined,
  motion: Pick<MotionValues, 'states'> | undefined,
  shapes: Pick<ShapeValues, 'shadow'> | undefined,
): InteractionStates {
  const own = motion?.states
  const base = FAMILIES[motionFamily(motionId)]!
  const hover = { ...base.hover, ...own?.hover }
  const press = { ...base.press, ...own?.press }
  const sh = shapes?.shadow
  if (sh && !sh.inner && sh.blur > 0 && hover.lift > 0 && own?.hover?.shadow === undefined)
    hover.shadow = sh.blur * 1.5
  if (sh && !sh.inner && sh.blur === 0 && own?.press?.lift === undefined)
    // a press sinks by the shadow's depth whichever way it falls; it never rises
    press.lift = -Math.abs(sh.y)
  // last, so every number the shape added is clamped too
  return cleanStates({ hover, press }, base)
}
