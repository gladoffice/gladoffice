// SPDX-License-Identifier: Apache-2.0
// A scene's entering transition in a Remotion project (docs/spec/video.md, 13): a
// `<TransitionSeries.Transition>` of @remotion/transitions, a dependency of the generated
// project only. Fade, wipe, uncover and circle have a documented presentation that draws
// them as the show does; any other that moves only opacity, position, scale and rotation
// plays as `none()` with the scene's own `interpolate()` style; the rest cut in. Pure.
import { bezierOf } from '../../animation/easing'
import { TRANSITIONS } from '../../animation/effects/transitions'
import { frames, transitionStyle } from './motion'

interface Played {
  effect: string
  duration: number
  params?: Record<string, unknown>
}

export interface Enter {
  /** the transition's JSX */
  jsx: string
  /** the names it imports, by module */
  imports: [module: string, name: string][]
  /** with `none()`: the scene's own style over the transition */
  style?: Record<string, string>
  /** nothing draws it: the scene cuts in (listed as left out) */
  cut: boolean
}

const SIDES = ['left', 'right', 'top', 'bottom']
const sideOf = (params: Record<string, unknown> | undefined, own: string) =>
  typeof params?.from === 'string' && SIDES.includes(params.from) ? params.from : own

const module = (name: string) => `@remotion/transitions/${name}`

/** the documented presentation that draws `tr` as the show does, if any */
function presentation(
  tr: Played,
  size: { width: number; height: number },
): { name: string; expr: string } | null {
  if (tr.effect === 'fade' && tr.params?.through !== 'black')
    return { name: 'fade', expr: 'fade()' }
  // both sweep the new page in from an edge over the old one (effects/transitions.ts)
  if (tr.effect === 'wipe' || tr.effect === 'uncover') {
    const side = sideOf(tr.params, tr.effect === 'wipe' ? 'left' : 'right')
    return { name: 'wipe', expr: `wipe({ direction: 'from-${side}' })` }
  }
  if (tr.effect === 'circle')
    return { name: 'iris', expr: `iris({ width: ${size.width}, height: ${size.height} })` }
  return null
}

/** `linearTiming` over the transition's frames with its easing as `Easing.bezier` */
function timing(tr: Played, n: number): string {
  const spec = TRANSITIONS[tr.effect]?.easing
  const curve = typeof spec === 'string' && spec !== 'linear' ? bezierOf(spec) : undefined
  return `linearTiming({ durationInFrames: ${n}${curve ? `, easing: Easing.bezier(${curve.join(', ')})` : ''} })`
}

/** the transition a scene enters with over `n` frames (at least one) */
export function enterOf(tr: Played, n: number, size: { width: number; height: number }): Enter {
  const native = presentation(tr, size)
  const imports: Enter['imports'] = [['@remotion/transitions', 'linearTiming']]
  if (native) {
    imports.push([module(native.name), native.name])
    return {
      jsx: `<TransitionSeries.Transition presentation={${native.expr}} timing={${timing(tr, n)}} />`,
      imports,
      cut: false,
    }
  }
  const style = transitionStyle(tr) ?? undefined
  return { ...noneEnter(n), ...(style ? { style } : {}), cut: !style }
}

/** `none()` over `n` frames: the scenes animate themselves (a fly-through's move too) */
export const noneEnter = (n: number): Enter => ({
  jsx: `<TransitionSeries.Transition presentation={none()} timing={linearTiming({ durationInFrames: ${n} })} />`,
  imports: [
    ['@remotion/transitions', 'linearTiming'],
    [module('none'), 'none'],
  ],
  cut: false,
})

/** frames a planned transition overlaps the scene before (0: none) */
export const overlapOf = (tr: Played | undefined) => (tr ? frames(tr.duration) : 0)
