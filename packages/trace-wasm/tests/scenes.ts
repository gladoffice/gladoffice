// SPDX-License-Identifier: Apache-2.0
// Draws three deterministic, supersampled pictures for the trace tests.
import type { Rgba } from '../src/types'

const SAMPLES = 4
const SAMPLE_COUNT = SAMPLES ** 2
const FULL_PIXEL = (1 << SAMPLE_COUNT) - 1

type Point = [x: number, y: number]
type Span = [left: number, right: number]
type Outline = (y: number) => Span[]
type Color = [red: number, green: number, blue: number, opacity: number]
type Paint = Color | ((x: number, y: number) => Color)
type Layer = [outline: Outline | Uint16Array, paint: Paint]

function color(rgb: number, opacity = 1): Color {
  return [rgb >> 16, (rgb >> 8) & 255, rgb & 255, opacity]
}

function gradient(offsetAt: (x: number, y: number) => number, stops: [number, Color][]): Paint {
  const mixed: Color = [0, 0, 0, 0]
  return (x, y) => {
    const offset = Math.max(0, Math.min(1, offsetAt(x, y)))
    let end = 1
    while (offset > stops[end]![0]) end++
    const [from, first] = stops[end - 1]!
    const [to, last] = stops[end]!
    const amount = (offset - from) / (to - from)
    for (let i = 0; i < 4; i++) mixed[i] = first[i]! + (last[i]! - first[i]!) * amount
    return mixed
  }
}

function roundedRect(x: number, y: number, width: number, height: number, radius: number): Outline {
  return (row) => {
    if (row < y || row >= y + height) return []
    const dy = Math.max(y + radius - row, row - (y + height - radius), 0)
    const inset = radius - Math.sqrt(radius ** 2 - dy ** 2)
    return [[x + inset, x + width - inset]]
  }
}

function circle(cx: number, cy: number, radius: number): Outline {
  return (y) => {
    const dy = y - cy
    if (Math.abs(dy) >= radius) return []
    const dx = Math.sqrt(radius ** 2 - dy ** 2)
    return [[cx - dx, cx + dx]]
  }
}

function polygon(points: Point[]): Outline {
  return (y) => {
    const crossings: number[] = []
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i]!
      const [bx, by] = points[(i + 1) % points.length]!
      const crosses = y >= Math.min(ay, by) && y < Math.max(ay, by)
      if (crosses) crossings.push(ax + ((y - ay) / (by - ay)) * (bx - ax))
    }
    crossings.sort((a, b) => a - b)
    const spans: Span[] = []
    for (let i = 0; i < crossings.length; i += 2) spans.push([crossings[i]!, crossings[i + 1]!])
    return spans
  }
}

function arc(cx: number, cy: number, radius: number, start: number, end: number): Point[] {
  return Array.from({ length: 65 }, (_, i) => {
    const angle = start + ((end - start) * i) / 64
    return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]
  })
}

function cubicCoordinate(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t
  return u ** 3 * a + 3 * u ** 2 * t * b + 3 * u * t ** 2 * c + t ** 3 * d
}

function cubic(start: Point, control1: Point, control2: Point, end: Point): Point[] {
  return Array.from({ length: 129 }, (_, i) => {
    const t = i / 128
    return [
      cubicCoordinate(start[0], control1[0], control2[0], end[0], t),
      cubicCoordinate(start[1], control1[1], control2[1], end[1], t),
    ]
  })
}

function fillMask(width: number, height: number, outline: Outline): Uint16Array {
  const mask = new Uint16Array(width * height)
  // Each bit records one of the 4 × 4 samples inside a pixel.
  for (let sy = 0; sy < height * SAMPLES; sy++) {
    const row = Math.floor(sy / SAMPLES) * width
    const shift = (sy % SAMPLES) * SAMPLES
    for (const [left, right] of outline((sy + 0.5) / SAMPLES)) {
      const start = Math.ceil(left * SAMPLES - 0.5)
      const end = Math.ceil(right * SAMPLES - 0.5)
      if (start >= end) continue
      const first = Math.floor(start / SAMPLES)
      const last = Math.floor((end - 1) / SAMPLES)
      const before = 1 << (start % SAMPLES)
      const after = 1 << (((end - 1) % SAMPLES) + 1)
      if (first === last) {
        mask[row + first] = mask[row + first]! | ((after - before) << shift)
      } else {
        mask[row + first] = mask[row + first]! | (((1 << SAMPLES) - before) << shift)
        const fullRow = ((1 << SAMPLES) - 1) << shift
        for (let x = first + 1; x < last; x++) mask[row + x] = mask[row + x]! | fullRow
        mask[row + last] = mask[row + last]! | ((after - 1) << shift)
      }
    }
  }
  return mask
}

function stroke(mask: Uint16Array, width: number, points: Point[], diameter: number): void {
  const radius = diameter / 2
  for (let segment = 1; segment < points.length; segment++) {
    const [ax, ay] = points[segment - 1]!
    const [bx, by] = points[segment]!
    const dx = bx - ax
    const dy = by - ay
    const lengthSquared = dx ** 2 + dy ** 2
    const left = Math.ceil((Math.min(ax, bx) - radius) * SAMPLES - 0.5)
    const right = Math.floor((Math.max(ax, bx) + radius) * SAMPLES - 0.5)
    const top = Math.ceil((Math.min(ay, by) - radius) * SAMPLES - 0.5)
    const bottom = Math.floor((Math.max(ay, by) + radius) * SAMPLES - 0.5)
    for (let sy = top; sy <= bottom; sy++) {
      const row = Math.floor(sy / SAMPLES) * width
      const shift = (sy % SAMPLES) * SAMPLES
      const y = (sy + 0.5) / SAMPLES - ay
      for (let sx = left; sx <= right; sx++) {
        const x = (sx + 0.5) / SAMPLES - ax
        const t = Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared))
        if ((x - t * dx) ** 2 + (y - t * dy) ** 2 <= radius ** 2) {
          const p = row + Math.floor(sx / SAMPLES)
          mask[p] = mask[p]! | (1 << (shift + (sx % SAMPLES)))
        }
      }
    }
  }
}

function render(width: number, height: number, background: Color, layers: Layer[]): Rgba {
  const masks = layers.map(([outline]) =>
    typeof outline === 'function' ? fillMask(width, height, outline) : outline,
  )
  const paints = layers.map(([, paint]) => (typeof paint === 'function' ? paint : () => paint))
  const data = new Uint8ClampedArray(width * height * 4)
  const rgb = [0, 0, 0]
  function sample(p: number, bit: number, x: number, y: number): void {
    let remaining = 1
    let red = 0
    let green = 0
    let blue = 0
    // Composite source-over from the top, stopping at the first opaque sample.
    for (let i = masks.length - 1; i >= 0 && remaining > 0; i--) {
      if (!(masks[i]![p]! & bit)) continue
      const paint = paints[i]!(x, y)
      const weight = remaining * paint[3]
      red += weight * paint[0]
      green += weight * paint[1]
      blue += weight * paint[2]
      remaining -= weight
    }
    rgb[0] = red + remaining * background[0]
    rgb[1] = green + remaining * background[1]
    rgb[2] = blue + remaining * background[2]
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      const offset = p * 4
      let edge = false
      for (const mask of masks) {
        const bits = mask[p]!
        if (bits !== 0 && bits !== FULL_PIXEL) {
          edge = true
          break
        }
      }
      // Sample gradients at the centre away from edges. At edges, composite each sample.
      if (edge) {
        let red = 0
        let green = 0
        let blue = 0
        for (let sy = 0; sy < SAMPLES; sy++) {
          for (let sx = 0; sx < SAMPLES; sx++) {
            sample(p, 1 << (sy * SAMPLES + sx), x + (sx + 0.5) / SAMPLES, y + (sy + 0.5) / SAMPLES)
            red += rgb[0]!
            green += rgb[1]!
            blue += rgb[2]!
          }
        }
        data[offset] = red / SAMPLE_COUNT
        data[offset + 1] = green / SAMPLE_COUNT
        data[offset + 2] = blue / SAMPLE_COUNT
      } else {
        sample(p, FULL_PIXEL, x + 0.5, y + 0.5)
        data[offset] = rgb[0]!
        data[offset + 1] = rgb[1]!
        data[offset + 2] = rgb[2]!
      }
      data[offset + 3] = 255
    }
  }
  return { width, height, data }
}

export function syntheticIcon(withShine = true): Rgba {
  const background = gradient(
    (x, y) => (x + y - 128) / 1280,
    [
      [0, color(0x7b5cff)],
      [0.55, color(0x2f7bff)],
      [1, color(0x18d4c8)],
    ],
  )
  const shine = polygon([
    ...arc(214, 214, 150, Math.PI, (3 * Math.PI) / 2),
    ...arc(554, 214, 150, -Math.PI / 2, 0),
    ...cubic([704, 334], [520, 400], [250, 400], [64, 330]),
  ])
  // The two middle y coordinates coincide, so the middle derivative term vanishes.
  const turn = Math.sqrt(400 - 334) / (Math.sqrt(400 - 334) + Math.sqrt(400 - 330))
  const shineBottom = cubicCoordinate(334, 400, 400, 330, turn)
  const shinePaint = gradient(
    (_, y) => (y - 64) / (shineBottom - 64),
    [
      [0, color(0xffffff, 0.45)],
      [1, color(0xffffff, 0)],
    ],
  )

  const orbX = 264 + 0.35 * 240
  const orbY = 180 + 0.3 * 240
  const orb = gradient(
    (x, y) => Math.sqrt((x - orbX) ** 2 + (y - orbY) ** 2) / (0.8 * 240),
    [
      [0, color(0xfff6c8)],
      [0.45, color(0xffb347)],
      [1, color(0xe2471f)],
    ],
  )

  const layers: Layer[] = [[roundedRect(64, 64, 640, 640, 150), background]]
  if (withShine) layers.push([shine, shinePaint])
  layers.push([circle(384, 300, 120), orb])
  for (const [left, top] of [
    [190, 470],
    [339, 430],
    [488, 380],
  ] as const) {
    const height = 620 - top
    const bar = gradient(
      (_, y) => (y - top) / height,
      [
        [0, color(0xffffff, 0.95)],
        [1, color(0xcfe3ff, 0.85)],
      ],
    )
    layers.push([roundedRect(left, top, 90, height, 22), bar])
  }
  return render(768, 768, color(0xeef2f8), layers)
}

export function syntheticLogo(): Rgba {
  const width = 800
  const height = 800
  const cream = color(0xf4efe6)
  const star = polygon([
    [400, 200],
    [440, 300],
    [548, 306],
    [464, 372],
    [492, 476],
    [400, 418],
    [308, 476],
    [336, 372],
    [252, 306],
    [360, 300],
  ])
  const curve = new Uint16Array(width * height)
  stroke(curve, width, cubic([120, 560], [260, 640], [540, 640], [680, 560]), 26)
  const blocks = [190, 300, 410, 520, 630].map((center) =>
    roundedRect(center - 28, 640, 56, 60, 10),
  )
  const letters: Outline = (y) => blocks.flatMap((block) => block(y))
  return render(width, height, cream, [
    [roundedRect(60, 60, 680, 680, 120), color(0x16284c)],
    [circle(400, 330, 190), cream],
    [circle(400, 330, 130), color(0xe8552d)],
    [star, color(0xffc83d)],
    [curve, color(0x2fb7a4)],
    [letters, cream],
  ])
}

export function syntheticScan(): Rgba {
  const width = 800
  const height = 533
  const mask = new Uint16Array(width * height)
  const ink = (points: Point[], diameter: number) => {
    stroke(mask, width, points, diameter)
  }

  // A sketched frame, two irregular rings and a bank of hand-drawn waves.
  ink(
    [
      [113, 113],
      [252, 110],
      [408, 113],
      [558, 111],
      [684, 115],
      [687, 249],
      [683, 380],
      [546, 384],
      [393, 380],
      [253, 383],
      [114, 379],
      [111, 243],
      [113, 113],
    ],
    6,
  )
  for (const [radius, diameter] of [
    [77, 6.6],
    [48, 4.5],
  ] as const) {
    const ring: Point[] = Array.from({ length: 129 }, (_, i) => {
      const angle = (i * 2 * Math.PI) / 128
      const r = radius + 2.3 * Math.sin(3 * angle) + 1.1 * Math.cos(7 * angle)
      return [242 + r * Math.cos(angle), 244 + r * Math.sin(angle)]
    })
    ink(ring, diameter)
  }
  for (const [baseline, amplitude, diameter] of [
    [174, 15, 4.7],
    [240, 29, 6.2],
    [306, 12, 4.2],
  ] as const) {
    const wave: Point[] = Array.from({ length: 151 }, (_, i) => {
      const t = i / 150
      const y = baseline + amplitude * Math.sin(t * 7 * Math.PI + baseline / 60)
      return [351 + t * 300, y + 2.5 * Math.sin(41 * t) + 4 * t]
    })
    ink(wave, diameter)
  }
  ink(
    [
      [140, 244],
      [164, 245],
      [240, 242],
      [321, 244],
      [340, 242],
    ],
    2.4,
  )
  ink(
    [
      [332, 235],
      [340, 242],
      [331, 250],
    ],
    2.7,
  )

  // WAVE, lettered below the frame.
  ink(
    [
      [347, 401],
      [353, 428],
      [361, 409],
      [370, 427],
      [376, 400],
    ],
    3.5,
  )
  ink(
    [
      [384, 427],
      [397, 401],
      [408, 428],
    ],
    4,
  )
  ink(
    [
      [390, 418],
      [403, 417],
    ],
    3.1,
  )
  ink(
    [
      [416, 402],
      [427, 427],
      [439, 401],
    ],
    4,
  )
  ink(
    [
      [466, 401],
      [448, 401],
      [449, 427],
      [467, 426],
    ],
    4,
  )
  ink(
    [
      [449, 414],
      [463, 413],
    ],
    3.4,
  )

  const coverage = new Uint8Array(mask.length)
  for (let i = 0; i < mask.length; i++) {
    let count = 0
    for (let bits = mask[i]!; bits; bits &= bits - 1) count++
    coverage[i] = count
  }
  const data = new Uint8ClampedArray(width * height * 4)
  let seed = 0x77617665
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width
      const falloff = 88 * Math.exp(-8 * (u ** 2 + v ** 2))
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const noise = (seed / 0x1_0000_0000 - 0.5) * 8
      const paper = 238 + 3.5 * (u + v) - falloff + 2 * Math.sin(4 * u + 3 * v) + noise

      // The ink mask is zero near the border, so only interior pixels need the box blur.
      let sum = 0
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        for (let row = y - 1; row <= y + 1; row++) {
          const p = row * width + x
          sum += coverage[p - 1]! + coverage[p]! + coverage[p + 1]!
        }
      }
      const grey = paper + (40 - paper) * (sum / (9 * SAMPLE_COUNT))
      const p = (y * width + x) * 4
      data[p] = grey
      data[p + 1] = grey
      data[p + 2] = grey
      data[p + 3] = 255
    }
  }
  return { width, height, data }
}
