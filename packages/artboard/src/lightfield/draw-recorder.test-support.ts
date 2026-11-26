// SPDX-License-Identifier: Apache-2.0
import { fnv1a } from '../animation/random'
import type { LightField } from '../types-lightfield'
import { drawField, type AnyCanvas, type Ctx2D } from './draw'

/** where the contexts write: the log of the draw under way (scratch canvases are kept between draws) */
let log: string[] = []
const num = (v: unknown) =>
  typeof v === 'number'
    ? v.toFixed(2)
    : typeof v === 'object'
      ? `[${(v as { id?: string }).id}]`
      : String(v)

/** a 2D context that writes down every call and every property set */
function recorder(name: string) {
  const target: Record<string, unknown> = {}
  const gradient = () => ({
    addColorStop: (o: number, c: string) => log.push(`${name}.stop ${o} ${c}`),
  })
  return new Proxy(target, {
    get(t, key: string) {
      if (key in t) return t[key]
      if (key === 'createImageData')
        return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
      if (key === 'putImageData')
        return (pixels: ImageData, x: number, y: number) =>
          log.push(`${name}.putImageData ${x},${y} ${fnv1a(String(pixels.data))}`)
      if (key === 'createLinearGradient' || key === 'createRadialGradient')
        return (...a: number[]) => (log.push(`${name}.${key} ${a.map(num)}`), gradient())
      return (...a: unknown[]) => log.push(`${name}.${key} ${a.map(num)}`)
    },
    set(t, key: string, value) {
      t[key] = value
      log.push(`${name}.${key}=${typeof value === 'object' ? 'gradient' : String(value)}`)
      return true
    },
  }) as unknown as Ctx2D
}

export let made = 0
const make = (width: number, height: number) => {
  const id = `c${made++}`
  const ctx = recorder(id)
  return { id, width, height, getContext: () => ctx } as unknown as AnyCanvas
}

/** the calls drawing `field` at `ms` on a `w` × `h` output make */
export function draw(field: LightField, ms: number, w = 320, h = 180) {
  log = []
  drawField(recorder('out'), field, ms, w, h, make)
  return log
}
