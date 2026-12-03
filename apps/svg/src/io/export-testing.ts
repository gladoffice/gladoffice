// SPDX-License-Identifier: Apache-2.0
// Test players for the exports: a small Lottie evaluator (as players compute a layer's matrix)
// and the bone CSS of the animated SVG played as a browser does. Shared by the export tests
// and the bones' randomised sessions.
import { expect } from 'vitest'
import { boneLocalMatrix } from '../bones/pose'
import { evalEasing } from '../engine/easing'
import { multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { Easing } from '../model/types'

// ── Lottie ─────────────────────────────────────────────────────────────

interface LottieKey {
  t: number
  s: unknown
  e?: unknown
  h?: number
  o?: { x: number; y: number }
  i?: { x: number; y: number }
}
interface LottieProperty {
  a: number
  k: unknown
}
export type Layer = Record<string, unknown> & { ind: number; ty: number; parent?: number }

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

function numbers(value: unknown): number[] {
  return Array.isArray(value) ? (value as number[]) : [value as number]
}

/** The cubic Bezier easing `(0,0) o i (1,1)` at `x`, solved by bisection. */
function bezierAt(o: { x: number; y: number }, i: { x: number; y: number }, x: number): number {
  const coordinate = (t: number, p1: number, p2: number) =>
    3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t
  let low = 0
  let high = 1
  for (let step = 0; step < 80; step += 1) {
    const middle = (low + high) / 2
    if (coordinate(middle, o.x, i.x) < x) low = middle
    else high = middle
  }
  return coordinate((low + high) / 2, o.y, i.y)
}

function valueAt(property: LottieProperty, frame: number): number[] {
  if (property.a !== 1) return numbers(property.k)
  const keys = property.k as LottieKey[]
  if (frame <= keys[0].t) return numbers(keys[0].s)
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]
    const next = keys[index + 1]
    if (!next) return numbers(key.s)
    if (frame >= next.t) continue
    if (key.h === 1) return numbers(key.s)
    const eased = bezierAt(key.o!, key.i!, (frame - key.t) / (next.t - key.t))
    const start = numbers(key.s)
    const end = numbers(key.e ?? next.s)
    return start.map((value, axis) => value + (end[axis] - value) * eased)
  }
  return numbers(keys.at(-1)!.s)
}

/** `translate(p) · rotate(r) · skew(sk) · scale(s) · translate(-a)`, as Lottie players do. */
function layerMatrix(layer: Layer, frame: number): Matrix {
  const ks = layer.ks as Record<string, LottieProperty>
  expect(valueAt(ks.sa, frame)[0]).toBe(0)
  const [ax, ay] = valueAt(ks.a, frame)
  // a position written per axis (`"s": true`) has its own x and y properties
  const split = ks.p as unknown as { s?: boolean; x: LottieProperty; y: LottieProperty }
  const [px, py] = split.s
    ? [valueAt(split.x, frame)[0], valueAt(split.y, frame)[0]]
    : valueAt(ks.p, frame)
  const [sx, sy] = valueAt(ks.s, frame)
  const radians = (valueAt(ks.r, frame)[0] * Math.PI) / 180
  const skew = (valueAt(ks.sk, frame)[0] * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const steps: Matrix[] = [
    { ...IDENTITY, e: px, f: py },
    { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 },
    { ...IDENTITY, c: -Math.tan(skew) },
    { ...IDENTITY, a: sx / 100, d: sy / 100 },
    { ...IDENTITY, e: -ax, f: -ay },
  ]
  return steps.reduce(multiplyMatrices)
}

function worldMatrix(layers: Layer[], layer: Layer, frame: number, depth = 0): Matrix {
  expect(depth).toBeLessThan(layers.length)
  const own = layerMatrix(layer, frame)
  if (layer.parent === undefined) return own
  const parent = layers.find((candidate) => candidate.ind === layer.parent)
  expect(parent).toBeDefined()
  return multiplyMatrices(worldMatrix(layers, parent!, frame, depth + 1), own)
}

export interface Drawn {
  matrix: Matrix
  opacity: number
}

/** The shape groups from a layer's contents down to the node's group (outermost first). */
function groupPath(items: unknown, nodeId: string): Layer[] | null {
  if (!Array.isArray(items)) return null
  for (const item of items as Layer[]) {
    if (item.ty !== ('gr' as unknown)) continue
    if (item.smId === nodeId) return [item]
    const inner = groupPath(item.it, nodeId)
    if (inner) return [item, ...inner]
  }
  return null
}

/**
 * Where and how opaque a player draws the node: the layer chain's matrices, then the
 * shape groups' `tr`. Opacity is the shape layer's own (parents do not pass it down)
 * times the groups' `tr` opacity.
 */
export function playerNode(layers: Layer[], nodeId: string, frame: number): Drawn {
  for (const layer of layers) {
    if (layer.ty !== 4) continue
    const path = layer.smId === nodeId ? [] : groupPath(layer.shapes, nodeId)
    if (!path) continue
    let matrix = worldMatrix(layers, layer, frame)
    let opacity = valueAt((layer.ks as Record<string, LottieProperty>).o, frame)[0] / 100
    for (const group of path) {
      const transform = (group.it as Layer[]).find((item) => item.ty === ('tr' as unknown))!
      matrix = multiplyMatrices(matrix, layerMatrix({ ...group, ks: transform }, frame))
      opacity *= valueAt((transform as Record<string, LottieProperty>).o, frame)[0] / 100
    }
    return { matrix, opacity }
  }
  throw new Error(`node ${nodeId} is not drawn`)
}

// ── animated SVG: the bones' CSS ───────────────────────────────────────

interface BoneKey {
  offset: number
  local: { x: number; y: number; rotation: number }
  /** For a moving group conjugation (`bg-` class): its `matrix()` at this key. */
  matrix?: Matrix
  timing: string
}

function readLocal(css: string): BoneKey['local'] {
  const match = /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) rotate\((-?[\d.e-]+)deg\)$/.exec(
    css.trim(),
  )
  if (!match) throw new Error(`unexpected bone transform ${css}`)
  return { x: Number(match[1]), y: Number(match[2]), rotation: Number(match[3]) }
}

/** A `matrix(a, b, c, d, e, f)` key read as a key with that matrix. */
function readKey(css: string): Pick<BoneKey, 'local' | 'matrix'> {
  if (!css.trim().startsWith('matrix(')) return { local: readLocal(css) }
  const [a, b, c, d, e, f] = /\(([^)]*)\)/.exec(css)![1].split(',').map(Number)
  return { local: { x: 0, y: 0, rotation: 0 }, matrix: { a, b, c, d, e, f } }
}

/** Each bone class's keyframes (and each moving group conjugation's); a static one is one key. */
export function readBoneCss(svg: string): Map<string, BoneKey[]> {
  const result = new Map<string, BoneKey[]>()
  const rules =
    /\.(bg?-[\w-]+)\{transform-box:view-box;transform-origin:0 0;transform:([^;]+);(?:animation-name:([\w-]+);)?/g
  for (const [, className, transform, name] of svg.matchAll(rules)) {
    if (!name) {
      result.set(className, [{ offset: 0, ...readKey(transform), timing: 'linear' }])
      continue
    }
    const body = new RegExp(`@keyframes ${name}\\{(.*?)\\}\\}`).exec(svg)![1] + '}'
    const keys = [
      ...body.matchAll(/([\d.]+)%\{transform:([^;]+);(?:animation-timing-function:([^;]+);)?\}/g),
    ]
    result.set(
      className,
      keys.map(([, percent, value, timing]) => ({
        offset: Number(percent) / 100,
        ...readKey(value),
        timing: timing ?? 'linear',
      })),
    )
  }
  return result
}

function timingEasing(timing: string): Easing {
  if (timing === 'linear') return { kind: 'linear' }
  if (timing === 'steps(1, end)') return { kind: 'hold' }
  const values = /^cubic-bezier\(([^)]*)\)$/.exec(timing)![1].split(',').map(Number)
  return { kind: 'bezier', p1: { x: values[0], y: values[1] }, p2: { x: values[2], y: values[3] } }
}

/** A bone's local values at `offset` (0…1 of the animation), as a browser plays the CSS. */
function boneAt(keys: BoneKey[], offset: number): BoneKey['local'] {
  if (keys.length === 1 || offset <= keys[0].offset) return keys[0].local
  for (let index = 0; index < keys.length - 1; index += 1) {
    const left = keys[index]
    const right = keys[index + 1]
    if (offset > right.offset + 1e-12) continue
    const progress = (offset - left.offset) / (right.offset - left.offset)
    const eased = evalEasing(timingEasing(left.timing), progress)
    const mix = (key: keyof BoneKey['local']) =>
      left.local[key] + (right.local[key] - left.local[key]) * eased
    return { x: mix('x'), y: mix('y'), rotation: mix('rotation') }
  }
  return keys.at(-1)!.local
}

/**
 * A moving conjugation's matrix at `offset`: its key's at a key (every frame has one), and
 * linear between keys (a browser interpolates decomposed matrices there; only frames are
 * compared).
 */
function matrixAt(keys: BoneKey[], offset: number): Matrix {
  if (keys.length === 1 || offset <= keys[0].offset) return keys[0].matrix!
  for (let index = 0; index < keys.length - 1; index += 1) {
    const [left, right] = [keys[index], keys[index + 1]]
    if (offset > right.offset + 1e-12) continue
    const progress = (offset - left.offset) / (right.offset - left.offset)
    const mix = (key: keyof Matrix) =>
      left.matrix![key] + (right.matrix![key] - left.matrix![key]) * progress
    return { a: mix('a'), b: mix('b'), c: mix('c'), d: mix('d'), e: mix('e'), f: mix('f') }
  }
  return keys.at(-1)!.matrix!
}

/** The element's ancestors up to (not including) the root `<svg>`, outermost first. */
export function ancestors(element: Element): Element[] {
  const chain: Element[] = []
  for (let current = element.parentElement; current; current = current.parentElement) {
    if (current.localName === 'svg') break
    chain.unshift(current)
  }
  return chain
}

/** The transform attribute shapes the serializer writes. */
export function parseTransform(value: string): Matrix {
  let matrix: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  for (const [, name, args] of value.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const n = args
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
    let next: Matrix
    if (name === 'matrix') next = { a: n[0], b: n[1], c: n[2], d: n[3], e: n[4], f: n[5] }
    else if (name === 'translate') next = { a: 1, b: 0, c: 0, d: 1, e: n[0], f: n[1] ?? 0 }
    else if (name === 'scale') next = { a: n[0], b: 0, c: 0, d: n[1] ?? n[0], e: 0, f: 0 }
    else if (name === 'rotate') next = boneLocalMatrix({ x: 0, y: 0, rotation: n[0] })
    else if (name === 'skewX') next = { ...IDENTITY, c: Math.tan((n[0] * Math.PI) / 180) }
    else throw new Error(`unexpected transform ${name}`)
    matrix = multiplyMatrices(matrix, next)
  }
  return matrix
}

/** The matrix of `elements`' static or CSS transforms, outermost first, at `offset`. */
export function chainMatrix(
  elements: Element[],
  css: Map<string, BoneKey[]>,
  offset: number,
): Matrix {
  let matrix: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  for (const current of elements) {
    const classes = current.getAttribute('class')?.split(' ') ?? []
    const boneClass = classes.find((name) => name.startsWith('b-'))
    if (boneClass)
      matrix = multiplyMatrices(matrix, boneLocalMatrix(boneAt(css.get(boneClass)!, offset)))
    const movingClass = classes.find((name) => name.startsWith('bg-'))
    if (movingClass) matrix = multiplyMatrices(matrix, matrixAt(css.get(movingClass)!, offset))
    const transform = current.getAttribute('transform')
    if (transform) matrix = multiplyMatrices(matrix, parseTransform(transform))
  }
  return matrix
}

/** The element's matrix in the artboard at `offset`: every ancestor's static or CSS transform. */
export function svgWorldMatrix(
  element: Element,
  css: Map<string, BoneKey[]>,
  offset: number,
): Matrix {
  const matrix = chainMatrix([...ancestors(element), element], css, offset)
  // a pure move is written as the rectangle's own x and y
  const x = Number(element.getAttribute('x') ?? 0)
  const y = Number(element.getAttribute('y') ?? 0)
  return multiplyMatrices(matrix, { a: 1, b: 0, c: 0, d: 1, e: x, f: y })
}
