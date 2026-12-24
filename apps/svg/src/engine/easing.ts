// SPDX-License-Identifier: Apache-2.0
import type { Easing, EasingPresetName, Vec2 } from '../model/types'

export const EASING_PRESETS: Record<EasingPresetName, { p1: Vec2; p2: Vec2 }> = {
  easeInQuad: { p1: { x: 0.55, y: 0.085 }, p2: { x: 0.68, y: 0.53 } },
  easeOutQuad: { p1: { x: 0.25, y: 0.46 }, p2: { x: 0.45, y: 0.94 } },
  easeInOutQuad: { p1: { x: 0.455, y: 0.03 }, p2: { x: 0.515, y: 0.955 } },
  easeInCubic: { p1: { x: 0.55, y: 0.055 }, p2: { x: 0.675, y: 0.19 } },
  easeOutCubic: { p1: { x: 0.215, y: 0.61 }, p2: { x: 0.355, y: 1 } },
  easeInOutCubic: { p1: { x: 0.645, y: 0.045 }, p2: { x: 0.355, y: 1 } },
  easeInBack: { p1: { x: 0.6, y: -0.28 }, p2: { x: 0.735, y: 0.045 } },
  easeOutBack: { p1: { x: 0.175, y: 0.885 }, p2: { x: 0.32, y: 1.275 } },
  easeInOutBack: { p1: { x: 0.68, y: -0.55 }, p2: { x: 0.265, y: 1.55 } },
  easeOutBounce: { p1: { x: 0.22, y: 0.61 }, p2: { x: 0.36, y: 1 } },
  easeOutElastic: { p1: { x: 0.5, y: 1.5 }, p2: { x: 0.5, y: 1 } },
}

function cubicCoordinate(time: number, p1: number, p2: number): number {
  const inverse = 1 - time
  return 3 * inverse * inverse * time * p1 + 3 * inverse * time * time * p2 + time * time * time
}

function cubicDerivative(time: number, p1: number, p2: number): number {
  const inverse = 1 - time
  return 3 * inverse * inverse * p1 + 6 * inverse * time * (p2 - p1) + 3 * time * time * (1 - p2)
}

function evalBezier(p1: Vec2, p2: Vec2, x: number): number {
  if (x === 0 || x === 1) return x

  let parameter = x
  let needsBisection = false
  for (let iteration = 0; iteration < 8; iteration += 1) {
    const error = cubicCoordinate(parameter, p1.x, p2.x) - x
    if (Math.abs(error) < 1e-7) {
      return cubicCoordinate(parameter, p1.y, p2.y)
    }
    const slope = cubicDerivative(parameter, p1.x, p2.x)
    if (Math.abs(slope) < 1e-7) {
      needsBisection = true
      break
    }
    const next = parameter - error / slope
    if (next < 0 || next > 1) {
      needsBisection = true
      break
    }
    parameter = next
  }

  if (needsBisection || Math.abs(cubicCoordinate(parameter, p1.x, p2.x) - x) >= 1e-7) {
    let lower = 0
    let upper = 1
    for (let iteration = 0; iteration < 30; iteration += 1) {
      parameter = (lower + upper) / 2
      const estimate = cubicCoordinate(parameter, p1.x, p2.x)
      if (Math.abs(estimate - x) < 1e-7) break
      if (estimate < x) lower = parameter
      else upper = parameter
    }
  }

  return cubicCoordinate(parameter, p1.y, p2.y)
}

function easeOutBounce(t: number): number {
  const divisor = 2.75
  const factor = 7.5625
  if (t < 1 / divisor) return factor * t * t
  if (t < 2 / divisor) {
    const shifted = t - 1.5 / divisor
    return factor * shifted * shifted + 0.75
  }
  if (t < 2.5 / divisor) {
    const shifted = t - 2.25 / divisor
    return factor * shifted * shifted + 0.9375
  }
  const shifted = t - 2.625 / divisor
  return factor * shifted * shifted + 0.984375
}

function easeOutElastic(t: number): number {
  if (t === 0 || t === 1) return t
  const period = (2 * Math.PI) / 3
  return 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * period) + 1
}

export function evalEasing(easing: Easing, t: number): number {
  const time = Math.min(1, Math.max(0, t))
  if (easing.kind === 'linear') return time
  if (easing.kind === 'hold') return time < 1 ? 0 : 1
  if (easing.kind === 'preset') {
    if (easing.name === 'easeOutBounce') return easeOutBounce(time)
    if (easing.name === 'easeOutElastic') return easeOutElastic(time)
    const preset = EASING_PRESETS[easing.name]
    return evalBezier(preset.p1, preset.p2, time)
  }
  return evalBezier(easing.p1, easing.p2, time)
}

/**
 * The cubic Bézier handles an easing draws with, or null where no Bézier describes it (hold,
 * bounce, elastic); linear is the straight curve its handles sit on.
 */
export function easingHandles(easing: Easing): { p1: Vec2; p2: Vec2 } | null {
  if (easing.kind === 'bezier') return { p1: { ...easing.p1 }, p2: { ...easing.p2 } }
  if (easing.kind === 'linear') return { p1: { x: 0.25, y: 0.25 }, p2: { x: 0.75, y: 0.75 } }
  if (easing.kind === 'hold') return null
  if (easing.name === 'easeOutBounce' || easing.name === 'easeOutElastic') return null
  const preset = EASING_PRESETS[easing.name]
  return { p1: { ...preset.p1 }, p2: { ...preset.p2 } }
}
