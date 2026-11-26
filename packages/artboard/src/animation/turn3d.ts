// SPDX-License-Identifier: Apache-2.0
import { KEYFRAME_REST, keyframesParam, parseKeyframes, type Keyframe } from './effects/keyframes'
import { pivotOf } from './effects/keyframes-extras'
import { r3 } from './effects/units'
import type { ParamValue } from './registry'

type Params = Record<string, ParamValue>

export const HINGES = [
  { value: '50 50', label: 'Center' },
  { value: '50 0', label: 'Top' },
  { value: '50 100', label: 'Bottom' },
  { value: '0 50', label: 'Left' },
  { value: '100 50', label: 'Right' },
] as const

/** The largest turn about either axis, before rounding for display. */
export const peakTurn = (keys: readonly Keyframe[]) =>
  keys.reduce((peak, k) => Math.max(peak, Math.abs(k.rx ?? 0), Math.abs(k.ry ?? 0)), 0)

export const isTurn = (kf: unknown) => peakTurn(parseKeyframes(kf)) > 0

export function turnValues(params: Params | undefined) {
  const keys = parseKeyframes(params?.kf)
  return {
    turn: r3(peakTurn(keys)),
    depth: keys.find((k) => k.perspective !== undefined)?.perspective ?? KEYFRAME_REST.perspective,
    hinge: pivotOf(params?.origin)?.join(' ') ?? HINGES[0].value,
  }
}

export function withTurn(params: Params | undefined, deg: number): Params {
  const keys = parseKeyframes(params?.kf)
  const peak = peakTurn(keys)
  if (peak) {
    for (const k of keys) {
      if (k.rx !== undefined) k.rx = r3((k.rx / peak) * deg)
      if (k.ry !== undefined) k.ry = r3((k.ry / peak) * deg)
    }
  }
  return { ...params, kf: keyframesParam(keys) }
}

export function withDepth(params: Params | undefined, px: number | undefined): Params {
  const keys = parseKeyframes(params?.kf)
  for (const k of keys) {
    if (px === undefined || px === KEYFRAME_REST.perspective) delete k.perspective
    else k.perspective = px
  }
  return { ...params, kf: keyframesParam(keys) }
}

export function withHinge(params: Params | undefined, value: string | undefined): Params {
  const next: Params = { ...params, kf: keyframesParam(parseKeyframes(params?.kf)) }
  const point = pivotOf(value)
  if (point) next.origin = point.join(' ')
  else delete next.origin
  return next
}

export function setTurnParam(
  params: Params | undefined,
  key: 'turn' | 'depth' | 'hinge',
  value: ParamValue | undefined,
) {
  switch (key) {
    case 'turn':
      return withTurn(params, Number(value))
    case 'depth':
      return withDepth(params, value === undefined ? undefined : Number(value))
    case 'hinge':
      return withHinge(params, value === undefined ? undefined : String(value))
  }
}
