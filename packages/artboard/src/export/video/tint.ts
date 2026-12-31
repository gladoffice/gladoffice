// SPDX-License-Identifier: Apache-2.0
// Colour keyframes in the video export (docs/spec/motion/custom-motion-extras.md, 12.9): a
// plain shape or line is painted by the compositor in its colour (`recolour`); any other
// layer whose element changes colour is drawn from a picture captured once per colour it
// shows (8-bit), the colour put on the page by the player itself, so the export paints the
// nodes the player paints. Past MAX_TINTS colours that layer is drawn as the player shows it.
import type { MotionFrame } from '../../animation/frame'
import type { ElementState } from '../../animation/sample'
import type { Step, Timeline } from '../../animation/timeline'
import type { Player } from '../../animation/player'
import { cssColour, paintOn } from '../../animation/effects/keyframes-colour'
import type { VectorShape } from './scene'

/** what planTints reads and writes of a layer (scene.ts LayerMeta) */
interface TintLayer {
  chain: string[]
  recolour?: VectorShape
  tints?: string[]
  sampled?: { from: number; to: number; at?: number }[]
}
/** a frame's draw ops as planTints reads them (capture.ts FrameOps) */
interface TintFrame {
  local: number
  ops: { layer: number; tint?: string }[]
}

/** the most colours a layer is captured in */
const MAX_TINTS = 64

const FIELDS = ['fc', 'sc', 'gc'] as const
const hex2 = (v: number) =>
  Math.round(Math.min(255, Math.max(0, v)))
    .toString(16)
    .padStart(2, '0')

/** a state's colours as one key, 8 bits a channel (`fc#rrggbbaa sc#… gc#…#…`), or undefined */
function tintKey(st: MotionFrame | undefined): string | undefined {
  if (!st || !FIELDS.some((f) => st[f])) return undefined
  return FIELDS.flatMap((f) => {
    const c = st[f]
    if (!c) return []
    let s = f
    for (let i = 0; i + 3 < c.length; i += 4)
      s += `#${hex2(c[i]!)}${hex2(c[i + 1]!)}${hex2(c[i + 2]!)}${hex2(c[i + 3]! * 255)}`
    return [s]
  }).join(' ')
}

/** a key's colours as frame fields */
export function tintFrame(key: string): MotionFrame {
  const out: MotionFrame = {}
  for (const part of key.split(' ')) {
    const [f, ...hexes] = part.split('#') as [(typeof FIELDS)[number], ...string[]]
    out[f] = hexes.flatMap((h) => {
      const n = [0, 2, 4, 6].map((i) => parseInt(h.slice(i, i + 2), 16))
      return [n[0]!, n[1]!, n[2]!, Math.round((n[3]! / 255) * 1000) / 1000]
    })
  }
  return out
}

/** shape `v` in a key's colours, written as the player writes them */
export function tinted(v: VectorShape, key: string): VectorShape {
  const { fc, sc } = tintFrame(key)
  return {
    ...v,
    ...(fc && v.fill ? { fill: cssColour(fc) } : {}),
    ...(sc && v.stroke ? { stroke: cssColour(sc) } : {}),
  }
}

/** the colour a layer shows in a state map: its own target's (the last of its chain) */
export const layerTint = (
  layer: Pick<TintLayer, 'chain'>,
  states: Map<string, ElementState>,
): string | undefined => {
  const key = layer.chain.at(-1)
  return key ? tintKey(states.get(key)) : undefined
}

/**
 * Each layer's colours over the export's frames: listed for capture (`tints`), or, past
 * MAX_TINTS, windows in which it is drawn as the player shows it (`sampled`)
 */
export function planTints(layers: TintLayer[], frames: TintFrame[]): void {
  layers.forEach((layer, i) => {
    if (layer.recolour) return
    const shown = frames.map((f) => f.ops.find((op) => op.layer === i)?.tint)
    const keys = [...new Set(shown.filter((k): k is string => !!k))].sort()
    if (!keys.length) return
    if (keys.length <= MAX_TINTS) {
      layer.tints = keys
      return
    }
    const windows: NonNullable<TintLayer['sampled']> = []
    shown.forEach((k, j) => {
      if (!k) return
      const to = frames[j + 1]?.local ?? frames[j]!.local + 1
      const last = windows.at(-1)
      if (last && last.to === frames[j]!.local) last.to = to
      else windows.push({ from: frames[j]!.local, to })
    })
    layer.sampled = [...(layer.sampled ?? []), ...windows]
  })
}

/**
 * Element `id` painted in the colours of `key` by the player (a held step at those colours),
 * for one capture; the returned function puts it back
 */
export function tintElement(
  make: (root: HTMLElement, timeline: Timeline) => Player,
  root: HTMLElement,
  timeline: Timeline,
  id: string,
  key: string,
): () => void {
  const paint = paintOn(timeline, id)
  if (!paint) return () => {}
  const f = tintFrame(key)
  const step: Step = {
    id,
    effect: 'keyframes',
    kind: 'emphasis',
    duration: 1,
    delay: 0,
    hold: true,
    kf: [
      { o: 0, ...f },
      { o: 1, ...f },
    ],
    ease: 'linear',
    paint,
  }
  const player = make(root, { auto: [step], clicks: [] })
  void player.playAuto()
  player.seek(0)
  return () => player.cancel()
}
