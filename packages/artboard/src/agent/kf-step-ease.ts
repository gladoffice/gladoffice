// SPDX-License-Identifier: Apache-2.0
/**
 * Stepped eases inside a keyframes step (docs/spec/video.md, 5, Stepped eases in a
 * keyframe): `on-twos` and `on-threes` step a whole effect's time, so as a keyframe's `ease`
 * they would play linear. addAnimation and setAnimation refuse them in `params.kf`; in best
 * effort (`OpContext.bestEffort`) the ease is dropped and the op's record warns of it.
 * Reading a file is unchanged.
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import { STEPPED_FPS } from '../animation/easing'

type Stepped = keyof typeof STEPPED_FPS

const isStepped = (e: unknown): e is Stepped =>
  typeof e === 'string' && Object.hasOwn(STEPPED_FPS, e)

/** why a stepped ease is refused, as the error and the warning say it */
const steppedEaseWhy = (ease: Stepped) =>
  `steps a whole effect at ${STEPPED_FPS[ease]} fps, not a keyframe's segment (it would play linear); use steps(n) for n held values over the segment`

/**
 * `params` with a keyframes step's stepped eases checked: refused (an OpError naming the
 * keyframe's index as written), or with `bestEffort` dropped, each with a warning pushed to
 * `warnings`. Anything else, unparsable `kf` included, is left to the other checks.
 */
export function checkSteppedEases<P extends Record<string, unknown>>(
  params: P,
  bestEffort: boolean,
  warnings: string[],
): P {
  if (typeof params.kf !== 'string') return params
  let list: unknown
  try {
    list = JSON.parse(params.kf)
  } catch {
    return params
  }
  if (!Array.isArray(list)) return params
  const found = list.flatMap((k, index) => {
    const ease = (k as { ease?: unknown } | null)?.ease
    return isStepped(ease) ? [{ index, ease }] : []
  })
  if (!found.length) return params
  const say = ({ index, ease }: (typeof found)[number], what: string) =>
    `params.kf keyframe ${index}: ease "${ease}" ${what}${steppedEaseWhy(ease)}`
  if (!bestEffort) throw new OpError(found.map((f) => say(f, '')).join('; '))
  for (const f of found) {
    warnings.push(say(f, 'dropped: it '))
    delete (list[f.index] as { ease?: unknown }).ease
  }
  return { ...params, kf: JSON.stringify(list) }
}
