// SPDX-License-Identifier: Apache-2.0
// The kept effects and transitions (docs/spec/motion.md, 2.1) look as they did before the
// engine: the first player's CSS keyframes and easings, kept here verbatim as the
// reference, are interpolated on their own and compared with the sampler's frames.
import { describe, expect, it } from 'vitest'
import { createPage, createText } from '../utils/factory'
import type { AnimationEffect, ElementAnimation } from '../types'
import { buildTimeline } from './timeline'
import { stepFrame } from './sample'
import { ANIMATION_CSS, transitionAnimation } from './keyframes'
import type { MotionFrame } from './frame'

/** the first player's keyframes (animation/keyframes.ts before the motion engine) */
const OLD_CSS = `
@keyframes artboard-fade{from{opacity:0}}
@keyframes artboard-fly-up{from{opacity:0;translate:0 120px}}
@keyframes artboard-fly-down{from{opacity:0;translate:0 -120px}}
@keyframes artboard-fly-left{from{opacity:0;translate:-160px 0}}
@keyframes artboard-fly-right{from{opacity:0;translate:160px 0}}
@keyframes artboard-zoom{from{opacity:0;scale:.6}}
@keyframes artboard-wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes artboard-count-up{from{opacity:0}20%{opacity:1}}
@keyframes artboard-typewriter{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes artboard-pulse{50%{scale:1.1}}
@keyframes artboard-spin{to{rotate:360deg}}
@keyframes artboard-grow{50%{scale:1.5}}
@keyframes artboard-teeter{20%{rotate:-6deg}40%{rotate:6deg}60%{rotate:-6deg}80%{rotate:6deg}}
@keyframes artboard-disappear{to{opacity:0}}
@keyframes artboard-fade-out{to{opacity:0}}
@keyframes artboard-fly-out-down{to{opacity:0;translate:0 120px}}
@keyframes artboard-fly-out-up{to{opacity:0;translate:0 -120px}}
@keyframes artboard-fly-out-left{to{opacity:0;translate:-160px 0}}
@keyframes artboard-fly-out-right{to{opacity:0;translate:160px 0}}
@keyframes artboard-wipe-out{from{clip-path:inset(0 0 0 0)}to{clip-path:inset(0 0 0 100%)}}
@keyframes artboard-zoom-out{to{opacity:0;scale:.6}}
@keyframes artboard-shrink-turn{to{opacity:0;scale:.1;rotate:-90deg}}
@keyframes artboard-tr-fade{from{opacity:0}}
@keyframes artboard-tr-push{from{translate:100% 0}}
@keyframes artboard-tr-zoom{from{opacity:0;scale:.92}}
@keyframes artboard-tr-wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes artboard-tr-split{from{clip-path:inset(0 50% 0 50%)}to{clip-path:inset(0 0 0 0)}}
@keyframes artboard-tr-circle{from{clip-path:circle(0% at 50% 50%)}to{clip-path:circle(75% at 50% 50%)}}
@keyframes artboard-tr-cover{from{translate:100% 0}}
@keyframes artboard-tr-uncover{from{clip-path:inset(0 0 0 100%)}to{clip-path:inset(0 0 0 0)}}
@keyframes artboard-tr-dissolve{from{opacity:0}}
`

type Stop = { o: number; frame: MotionFrame }
const num = (v: string) => Number.parseFloat(v)

function parseDecl(decls: string): MotionFrame {
  const f: MotionFrame = {}
  for (const d of decls.split(';').filter(Boolean)) {
    const [k, v] = d.split(/:(.*)/s) as [string, string]
    if (k === 'opacity') f.opacity = num(v)
    if (k === 'scale') f.scale = num(v)
    if (k === 'rotate') f.rotate = num(v)
    if (k === 'translate') {
      const [x = '0', y = '0'] = v.split(' ')
      if (x.endsWith('%')) f.xp = num(x)
      else f.x = num(x)
      if (y.endsWith('%')) f.yp = num(y)
      else f.y = num(y)
    }
    if (k === 'clip-path' && v.startsWith('inset'))
      f.inset = v.slice(6, -1).split(' ').map(num) as [number, number, number, number]
    if (k === 'clip-path' && v.startsWith('circle')) {
      const m = /circle\(([\d.]+)% at ([\d.]+)% ([\d.]+)%\)/.exec(v)!
      f.circle = [num(m[1]!), num(m[2]!), num(m[3]!)]
    }
  }
  return f
}

/** the stops of one @keyframes rule */
function oldStops(name: string): Stop[] {
  const rule = new RegExp(`@keyframes ${name}\\{(.*)\\}$`, 'm').exec(OLD_CSS)![1]!
  return [...rule.matchAll(/(from|to|[\d.]+%)\{([^}]*)\}/g)].map(([, at, decls]) => ({
    o: at === 'from' ? 0 : at === 'to' ? 1 : num(at!) / 100,
    frame: parseDecl(decls!),
  }))
}

/** an independent cubic-bezier (bisection on the curve's parameter) */
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const c = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3
  return (p: number) => {
    let lo = 0
    let hi = 1
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2
      if (c(x1, x2, mid) < p) lo = mid
      else hi = mid
    }
    return c(y1, y2, (lo + hi) / 2)
  }
}
const CLASSIC = bezier(0.2, 0.7, 0.2, 1)
const EASE_OUT = bezier(0, 0, 0.58, 1)
const steps = (n: number) => (p: number) => (p >= 1 ? 1 : Math.floor(p * n) / n)

const REST: Required<MotionFrame> = {
  opacity: 1,
  x: 0,
  y: 0,
  xp: 0,
  yp: 0,
  scale: 1,
  rotate: 0,
  inset: [0, 0, 0, 0],
  circle: [75, 50, 50],
  // the fields batch 1 added; no kept effect sets them
  stretch: 1,
  lift: 0,
  polygon: [0, 0, 100, 0, 100, 100, 0, 100],
  plates: [0, 0],
  draw: 1,
  mark: 1,
  fill: 1,
  boil: -1,
}

/** the old CSS animation at progress p: each property between the stops that set it */
function oldFrame(stops: Stop[], p: number, ease: (p: number) => number): MotionFrame {
  const out: MotionFrame = {}
  const props = new Set(stops.flatMap((s) => Object.keys(s.frame))) as Set<keyof MotionFrame>
  for (const prop of props) {
    const set = stops.filter((s) => s.frame[prop] !== undefined)
    const all: { o: number; v: unknown }[] = set.map((s) => ({ o: s.o, v: s.frame[prop] }))
    if (all[0]!.o !== 0) all.unshift({ o: 0, v: REST[prop] })
    if (all.at(-1)!.o !== 1) all.push({ o: 1, v: REST[prop] })
    let i = 0
    while (i < all.length - 2 && p >= all[i + 1]!.o) i++
    const a = all[i]!
    const b = all[i + 1]!
    const k = ease((p - a.o) / (b.o - a.o))
    ;(out as Record<string, unknown>)[prop] = Array.isArray(a.v)
      ? (a.v as number[]).map((v, j) => v + ((b.v as number[])[j]! - v) * k)
      : (a.v as number) + ((b.v as number) - (a.v as number)) * k
  }
  return out
}

function expectClose(actual: MotionFrame, expected: MotionFrame) {
  for (const key of new Set([...Object.keys(actual), ...Object.keys(expected)])) {
    const k = key as keyof MotionFrame
    const a = actual[k] ?? REST[k]
    const e = expected[k] ?? REST[k]
    if (Array.isArray(e)) (a as number[]).forEach((v, j) => expect(v).toBeCloseTo(e[j]!, 3))
    else expect(a as number).toBeCloseTo(e as number, 3)
  }
}

const KEPT: AnimationEffect[] = [
  'fade',
  'fly-up',
  'fly-down',
  'fly-left',
  'fly-right',
  'zoom',
  'wipe',
  'count-up',
  'typewriter',
  'pulse',
  'spin',
  'grow',
  'teeter',
  'disappear',
  'fade-out',
  'fly-out-down',
  'fly-out-up',
  'fly-out-left',
  'fly-out-right',
  'wipe-out',
  'zoom-out',
  'shrink-turn',
]

describe('golden: the kept effects', () => {
  it.each(KEPT)("%s samples as the first player's keyframes did", (effect) => {
    const text = createText({ text: 'Typed out' })
    const a: ElementAnimation = { effect, duration: 1000, delay: 0, trigger: 'auto', order: 0 }
    const page = { ...createPage(), elements: [{ ...text, animation: a }] }
    const [step] = buildTimeline(page).auto
    // the old player's easing: ease-out for fades, steps per character for typewriter
    const ease =
      effect === 'fade' ? EASE_OUT : effect === 'typewriter' ? steps('Typed out'.length) : CLASSIC
    const stops = oldStops(`artboard-${effect}`)
    for (let i = 0; i <= 20; i++) {
      const p = i / 20
      expectClose(stepFrame(step!, p * 1000), oldFrame(stops, p, ease))
    }
  })

  it('a motion path follows its path eased over the whole run', () => {
    const a: ElementAnimation = {
      effect: 'path',
      path: 'M0 0 L300 0 L300 100',
      duration: 1000,
      delay: 0,
      trigger: 'auto',
      order: 0,
    }
    const page = { ...createPage(), elements: [{ ...createText(), animation: a }] }
    const [step] = buildTimeline(page).auto
    const ease = bezier(0.42, 0, 0.58, 1)
    for (let i = 0; i <= 10; i++) {
      // the old player: 33 points along the length, eased with ease-in-out
      const d = ease(i / 10) * 400
      const f = stepFrame(step!, i * 100)
      expect(f.x).toBeCloseTo(Math.min(300, d), 1)
      expect(f.y).toBeCloseTo(Math.max(0, d - 300), 1)
    }
  })
})

describe('golden: the page transitions', () => {
  const TRANSITIONS = [
    'fade',
    'push',
    'zoom',
    'wipe',
    'split',
    'circle',
    'cover',
    'uncover',
    'dissolve',
  ]

  it.each(TRANSITIONS)('%s keeps its keyframes and easing', (id) => {
    const rule = new RegExp(`@keyframes artboard-tr-${id}\\{(.*)\\}$`, 'm').exec(ANIMATION_CSS)![1]!
    const stops = [...rule.matchAll(/([\d.]+)%\{([^}]*)\}/g)].map(([, at, decls]) => ({
      o: num(at!) / 100,
      frame: parseDecl(decls!),
    }))
    const old = oldStops(`artboard-tr-${id}`)
    for (let i = 0; i <= 10; i++)
      expectClose(oldFrame(stops, i / 10, CLASSIC), oldFrame(old, i / 10, CLASSIC))
    expect(transitionAnimation(id as never, 600)).toBe(
      `artboard-tr-${id} 600ms ${id === 'dissolve' ? 'steps(8,end)' : 'cubic-bezier(0.2,0.7,0.2,1)'} both`,
    )
  })

  it('morph is a fade outside the show; random picks from the seed', () => {
    expect(transitionAnimation('morph', 500)).toMatch(/^artboard-tr-fade 500ms/)
    const picks = new Set(
      Array.from({ length: 20 }, (_, i) => transitionAnimation('random', 500, 'full', `s${i}`)),
    )
    expect(picks.size).toBeGreaterThan(2)
    expect(transitionAnimation('random', 500, 'full', 's1')).toBe(
      transitionAnimation('random', 500, 'full', 's1'),
    )
  })
})
