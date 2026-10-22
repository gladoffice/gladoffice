// SPDX-License-Identifier: Apache-2.0
// The motion showcase's sample elements (docs/spec/motion.md, 9.12): for each effect, an
// element it suits (text for text effects, a picture for reveals, a chart for chart-grow,
// a group for assembly …), built in a box of the page.
import { createChart } from '../../chart/data'
import { createImage, createLine, createShape, createText } from '../../utils/factory'
import type {
  CanvasElement,
  ChartElement,
  ElementAnimation,
  GroupElement,
  MediaElement,
  ShapeElement,
  TextElement,
} from '../../types'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** what an effect is shown on */
export type SampleKind =
  | 'text'
  | 'number'
  | 'board'
  | 'comments'
  | 'bubble'
  | 'picture'
  | 'glass'
  | 'chart'
  | 'race'
  | 'group'
  | 'gauge'
  | 'line'
  | 'stroke'
  | 'mark'
  | 'bar'
  | 'shape'
  | 'sky'
  | 'media'
  | 'path'

/**
 * The sample of each effect that needs more than a coloured shape. Ids of effects not
 * registered yet are harmless here: they are listed so they get the right sample the day
 * they land (batch 3's scroll half, the gallery effects).
 */
const BY_ID: Readonly<Record<string, SampleKind>> = {
  // text
  typewriter: 'text',
  'text-rise': 'text',
  'text-blur': 'text',
  'text-pop': 'text',
  'track-in': 'text',
  'chalk-write': 'text',
  'neon-on': 'text',
  'neon-strike': 'text',
  'wordart-bounce': 'text',
  'caption-slam': 'text',
  decode: 'text',
  'letters-converge': 'text',
  'underline-draw': 'text',
  highlighter: 'text',
  'hover-underline': 'text',
  marquee: 'text',
  'flip-board': 'board',
  danmaku: 'comments',
  'chat-pop': 'bubble',
  // numbers
  'count-up': 'number',
  odometer: 'number',
  'scroll-value': 'number',
  // pictures and material reveals
  iris: 'picture',
  'diagonal-wipe': 'picture',
  blinds: 'picture',
  'torn-reveal': 'picture',
  'focus-in': 'picture',
  'colour-in': 'picture',
  'ken-burns': 'picture',
  polaroid: 'picture',
  'film-develop': 'picture',
  spotlight: 'picture',
  'light-sweep': 'picture',
  'ink-roll': 'picture',
  'brush-reveal': 'picture',
  'hatch-in': 'picture',
  'scribble-in': 'picture',
  'ink-bleed': 'picture',
  'plate-register': 'picture',
  'cutout-drop': 'picture',
  'slider-reveal': 'picture',
  tape: 'picture',
  'deep-fry': 'picture',
  glitter: 'picture',
  'hover-zoom': 'picture',
  'cursor-trail': 'picture',
  'scroll-parallax': 'picture',
  'glass-focus': 'glass',
  // data
  'chart-grow': 'chart',
  'bar-race': 'race',
  'progress-fill': 'bar',
  'stuck-progress': 'bar',
  'needle-sweep': 'gauge',
  // groups: assembly, explode, deal
  'parts-reveal': 'group',
  deal: 'group',
  explode: 'group',
  'radial-stagger': 'group',
  'row-build': 'group',
  inscribe: 'group',
  // strokes
  'draw-on': 'stroke',
  'line-boil': 'stroke',
  'route-draw': 'line',
  annotate: 'mark',
  // particles over an area
  'fall-loop': 'sky',
  // media and paths
  play: 'media',
  pause: 'media',
  stop: 'media',
  path: 'path',
}

/** the catalogue's preview samples (feat/animate-panel) as showcase samples */
const BY_PREVIEW: Readonly<Record<string, SampleKind>> = {
  text: 'text',
  lines: 'text',
  number: 'number',
  stroke: 'stroke',
  bar: 'bar',
  chart: 'chart',
  shape: 'shape',
}

/** a shape that reads as the effect (a heart beats, a star twinkles) */
const SHAPE_OF: Readonly<Record<string, string>> = {
  heartbeat: 'heart',
  twinkle: 'star-4',
  breeze: 'leaf',
  'rotate-loop': 'sun',
  stamp: 'seal',
  hourglass: 'diamond',
  'shape-morph': 'star-5',
  'fan-reveal': 'semicircle',
  confetti: 'burst-12',
  fireworks: 'burst-12',
  'popup-slam': 'rect',
  'window-drag': 'rect',
  'block-slam': 'rect',
  sheen: 'rounded-rect',
  pendulum: 'circle',
  'ripple-ring': 'circle',
}

/** the sample an effect is shown on: its own, the catalogue's preview, else a shape */
export function sampleOf(id: string, preview?: string): SampleKind {
  return BY_ID[id] ?? (preview ? BY_PREVIEW[preview] : undefined) ?? 'shape'
}

/** parameters the showcase sets so the effect shows (loops keep going, a race has periods) */
export function showcaseParams(
  id: string,
  defaults: Record<string, unknown> | undefined,
): ElementAnimation['params'] {
  const params: Record<string, number | string | boolean> = {}
  // a loop that would stop after a while loops until the page leaves
  if (defaults && 'stop' in defaults && typeof defaults.stop === 'number') params.stop = 0
  if (id === 'bar-race') params.periods = '2,6,3,4;5,3,6,2;3,5,2,6'
  if (id === 'annotate') params.shape = 'circle'
  return Object.keys(params).length ? params : undefined
}

export const INK = '#1d2433'
export const MUTED = '#5c6475'
const COLOURS = ['#5b6cf4', '#f2994a', '#27ae80', '#e2557b', '#2d9cdb', '#9b51e0']
export const colourAt = (i: number) => COLOURS[i % COLOURS.length]!

/** a landscape drawn as SVG (sky, sun, hills, water) in one of three palettes, as a data URL */
export function pictureSrc(variant: number): string {
  const palettes = [
    ['#7cc4ff', '#ffd9a8', '#ffb23f', '#3f8f6b', '#2c6b52', '#4aa3c7'],
    ['#2b2d6e', '#d96aa7', '#ffe08a', '#5a3d7a', '#33244f', '#7d5fb8'],
    ['#a8e6cf', '#fdf6c3', '#ff8b5c', '#d46a3a', '#8c3b26', '#5cb8a8'],
  ]
  const [sky, glow, sun, hill, far, water] = palettes[variant % palettes.length]!
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">` +
    `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/>` +
    `<stop offset="1" stop-color="${glow}"/></linearGradient></defs>` +
    `<rect width="600" height="400" fill="url(#s)"/>` +
    `<circle cx="420" cy="150" r="56" fill="${sun}"/>` +
    `<path d="M0 260 L120 150 L230 240 L340 120 L470 230 L600 170 L600 400 L0 400Z" fill="${far}"/>` +
    `<path d="M0 300 C120 230 220 320 330 270 C440 220 520 300 600 260 L600 400 L0 400Z" fill="${hill}"/>` +
    `<rect y="330" width="600" height="70" fill="${water}" opacity="0.85"/>` +
    `<path d="M60 350 H180 M260 365 H420 M470 345 H560" stroke="#ffffff" stroke-opacity="0.6" stroke-width="4"/>` +
    `</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** a quarter of a second of silence as a WAV data URL (the media effects' clip) */
export function silentWav(): string {
  const rate = 8000
  const samples = rate / 4
  const bytes = new Uint8Array(44 + samples)
  const view = new DataView(bytes.buffer)
  const text = (at: number, s: string) =>
    [...s].forEach((c, i) => (bytes[at + i] = c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  text(36, 'data')
  view.setUint32(40, samples, true)
  bytes.fill(128, 44) // 8-bit silence
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return `data:audio/wav;base64,${btoa(binary)}`
}

/** a text box of `lines` lines at `size` px */
export function text(
  id: string,
  box: Box,
  content: string,
  over: Partial<TextElement> = {},
): TextElement {
  const size = over.fontSize ?? 40
  const lines = content.split('\n').length
  return createText({
    id,
    ...box,
    height: Math.max(box.height, Math.ceil(size * 1.25 * lines)),
    text: content,
    fontFamily: 'Inter',
    fontSize: size,
    fontWeight: 700,
    color: INK,
    align: 'center',
    ...over,
  })
}

export function picture(id: string, box: Box, variant: number, radius = 12) {
  return createImage({
    id,
    ...box,
    src: pictureSrc(variant),
    naturalAspect: 1.5,
    radius,
  })
}

export function shape(id: string, box: Box, over: Partial<ShapeElement> = {}): ShapeElement {
  return createShape({ id, ...box, shapeId: 'rounded-rect', ...over })
}

/** a box of the given size centred in `box` */
export function centred(box: Box, width: number, height: number): Box {
  const w = Math.min(width, box.width)
  const h = Math.min(height, box.height)
  return {
    x: Math.round(box.x + (box.width - w) / 2),
    y: Math.round(box.y + (box.height - h) / 2),
    width: Math.round(w),
    height: Math.round(h),
  }
}

/** the sample: static helpers first (drawn under it), then the element the effect plays on */
export interface Sample {
  helpers: CanvasElement[]
  target: CanvasElement
  /** a motion path's path data (effect `path`) */
  path?: string
}

/** the sample of `kind` for the effect `id` in `box`; `n` varies colours and pictures */
export function buildSample(
  kind: SampleKind,
  id: string,
  key: string,
  box: Box,
  n: number,
): Sample {
  const colour = colourAt(n)
  const fit = (w: number, h: number) => centred(box, w, h)
  switch (kind) {
    case 'text':
      return {
        helpers: [],
        target: text(key, fit(box.width, 110), 'Motion\nshowcase', {
          fontSize: Math.min(44, Math.round(box.height / 3.2)),
          color: id === 'neon-on' || id === 'neon-strike' ? colour : INK,
        }),
      }
    case 'number':
      return {
        helpers: [],
        target: text(key, fit(box.width, 90), '12,480', {
          fontSize: Math.min(72, Math.round(box.height / 2.4)),
          color: colour,
        }),
      }
    case 'board':
      return {
        helpers: [shape(`${key}-board`, fit(box.width * 0.9, 90), { fill: INK })],
        target: text(key, fit(box.width * 0.9, 70), 'GATE 42', {
          fontSize: 48,
          color: '#ffd84a',
          fontFamily: 'Roboto Mono',
          letterSpacing: 0.1,
        }),
      }
    case 'comments':
      return {
        helpers: [picture(`${key}-bg`, box, n)],
        target: text(key, box, 'First!\nSo smooth\nwow\nagain please\n10/10', {
          fontSize: 26,
          color: '#ffffff',
          align: 'left',
          shadow: { x: 0, y: 1, blur: 3, color: 'rgba(0,0,0,0.6)' },
        }),
      }
    case 'bubble': {
      const b = fit(box.width * 0.75, box.height * 0.6)
      return {
        helpers: [],
        target: shape(key, b, { shapeId: 'speech-round', fill: '#34c759' }),
      }
    }
    case 'picture':
      return { helpers: [], target: picture(key, fit(box.width * 0.86, box.height), n) }
    case 'glass': {
      const behind = picture(`${key}-bg`, fit(box.width * 0.9, box.height), n)
      return {
        helpers: [behind],
        target: shape(key, fit(box.width * 0.6, box.height * 0.6), {
          fill: 'rgba(255,255,255,0.45)',
          stroke: 'rgba(255,255,255,0.8)',
          strokeWidth: 2,
        }),
      }
    }
    case 'chart':
    case 'race': {
      const c: ChartElement = {
        ...createChart({ type: kind === 'race' ? 'bar' : 'column' }),
        id: key,
        ...fit(box.width * 0.9, box.height),
      }
      c.chart = {
        type: kind === 'race' ? 'bar' : 'column',
        grouping: 'clustered',
        categories: ['North', 'East', 'South', 'West'],
        series: [{ name: 'Sales', values: kind === 'race' ? [4, 6, 3, 5] : [3, 5, 4, 6] }],
        legend: 'none',
        gridlines: true,
        fontSize: 12,
      }
      return { helpers: [], target: c }
    }
    case 'bar': {
      const track = fit(box.width * 0.8, 28)
      return {
        helpers: [shape(`${key}-track`, track, { fill: '#e3e6ee', shapeId: 'pill' })],
        target: shape(
          key,
          { ...track, width: Math.round(track.width * 0.8) },
          {
            fill: colour,
            shapeId: 'pill',
          },
        ),
      }
    }
    case 'gauge': {
      const dial = fit(
        Math.min(box.width * 0.8, box.height * 1.8),
        Math.min(box.height * 0.9, box.width * 0.4),
      )
      const cx = dial.x + dial.width / 2
      const base = dial.y + dial.height
      const needle = {
        x: Math.round(cx - 4),
        y: Math.round(base - dial.height * 0.85),
        width: 8,
        height: Math.round(dial.height * 0.85),
      }
      return {
        helpers: [
          shape(
            `${key}-dial`,
            { ...dial, height: dial.height * 2 },
            {
              shapeId: 'semicircle',
              fill: '#e3e6ee',
            },
          ),
        ],
        target: shape(key, needle, { shapeId: 'rect', fill: '#e2557b', rotation: 30 }),
      }
    }
    case 'group': {
      const g = fit(box.width * 0.86, box.height * 0.9)
      const size = Math.round(Math.min(g.width / 4.5, g.height / 2.2))
      const children: CanvasElement[] = []
      for (let i = 0; i < 6; i++) {
        const col = i % 3
        const row = Math.floor(i / 3)
        children.push(
          shape(
            `${key}-${i}`,
            {
              x: Math.round((col * (g.width - size)) / 2),
              y: Math.round(row * (g.height - size)),
              width: size,
              height: size,
            },
            { fill: colourAt(n + i), shapeId: i % 2 ? 'circle' : 'rounded-rect' },
          ),
        )
      }
      const group: GroupElement = {
        id: key,
        type: 'group',
        ...g,
        rotation: 0,
        opacity: 1,
        children,
      }
      return { helpers: [], target: group }
    }
    case 'stroke':
      return {
        helpers: [],
        target: shape(key, fit(box.height * 1.2, box.height * 0.8), {
          shapeId: 'blob-1',
          fill: colour,
          stroke: INK,
          strokeWidth: 6,
        }),
      }
    case 'line': {
      const b = fit(box.width * 0.85, 24)
      return {
        helpers: [],
        target: createLine({ id: key, ...b, stroke: colour, strokeWidth: 8, endCap: 'arrow' }),
      }
    }
    case 'mark': {
      const words = text(`${key}-text`, fit(box.width, 60), 'Look here', { fontSize: 40 })
      return {
        helpers: [words],
        target: shape(key, fit(box.width * 0.75, 110), {
          shapeId: 'circle',
          fill: 'transparent',
          stroke: '#e53935',
          strokeWidth: 6,
        }),
      }
    }
    case 'sky':
      return {
        helpers: [],
        target: shape(key, fit(box.width * 0.9, box.height), { fill: '#203a5c' }),
      }
    case 'media': {
      const m: MediaElement = {
        id: key,
        type: 'media',
        kind: 'audio',
        src: silentWav(),
        mimeType: 'audio/wav',
        ...fit(96, 96),
        rotation: 0,
        opacity: 1,
      }
      return { helpers: [], target: m }
    }
    case 'path': {
      const size = Math.round(Math.min(64, box.height / 2.5))
      const at = { x: box.x + 10, y: Math.round(box.y + box.height / 2 - size / 2) }
      const run = Math.round(box.width - size - 20)
      const lift = Math.round(box.height / 3)
      return {
        helpers: [],
        target: shape(
          key,
          { ...at, width: size, height: size },
          { shapeId: 'circle', fill: colour },
        ),
        path: `M0 0 C${Math.round(run / 3)} ${-lift} ${Math.round((2 * run) / 3)} ${lift} ${run} 0`,
      }
    }
    case 'shape':
      return {
        helpers: [],
        target: shape(key, fit(Math.min(box.width * 0.6, box.height * 1.3), box.height * 0.8), {
          fill: colour,
          shapeId: SHAPE_OF[id] ?? 'rounded-rect',
        }),
      }
  }
}
