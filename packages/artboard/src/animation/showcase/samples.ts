// SPDX-License-Identifier: Apache-2.0
// The motion showcase's sample elements (docs/spec/motion.md, 9.15): for each effect, an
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
import { toBase64 } from '@gladoffice/platform/base64'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** what an effect is shown on */
type SampleKind =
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
  | 'slider'
  | 'deck'
  | 'parts'
  | 'drawing'
  | 'cells'
  | 'bricks'
  | 'axes'
  | 'gradient'
  | 'shader'
  | 'button'

/** the sample of each effect that needs more than a coloured shape */
const BY_ID: Readonly<Record<string, SampleKind>> = {
  // text
  typewriter: 'text',
  'text-rise': 'text',
  'text-blur': 'text',
  'text-stream': 'text',
  'text-pop': 'text',
  'track-in': 'text',
  'chalk-write': 'text',
  'neon-on': 'text',
  'neon-strike': 'text',
  'wordart-bounce': 'text',
  'caption-slam': 'text',
  decode: 'text',
  'letters-converge': 'text',
  // the sheen lights the glyphs of a text (docs/spec/motion.md, 9.20)
  sheen: 'text',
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
  'barn-door': 'picture',
  wheel: 'picture',
  blinds: 'picture',
  'torn-reveal': 'picture',
  'focus-in': 'picture',
  'blur-in': 'picture',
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
  'slider-reveal': 'slider',
  'infinite-zoom': 'picture',
  carve: 'picture',
  drip: 'picture',
  'film-burn': 'picture',
  'row-build': 'picture',
  'turntable-3d': 'picture',
  'hover-tilt': 'picture',
  tape: 'picture',
  'deep-fry': 'picture',
  glitter: 'picture',
  'hover-zoom': 'picture',
  'cursor-trail': 'picture',
  'scroll-parallax': 'picture',
  'glass-focus': 'glass',
  // the signature effects (docs/spec/motion.md, 9.17)
  stitch: 'picture',
  weave: 'picture',
  'pull-print': 'picture',
  'cut-unfold': 'picture',
  'fold-unfold': 'picture',
  'tile-flip': 'picture',
  'lead-light': 'picture',
  'paint-fill': 'picture',
  backlight: 'picture',
  'halftone-develop': 'picture',
  'dab-in': 'picture',
  'spray-in': 'picture',
  'pixel-resolve': 'picture',
  'key-block': 'picture',
  'scroll-unroll': 'picture',
  'glitch-in': 'picture',
  'crt-on': 'picture',
  'pattern-grow': 'cells',
  'iso-build': 'bricks',
  // data
  'chart-grow': 'chart',
  'bar-race': 'race',
  'chart-focus': 'chart',
  'progress-fill': 'bar',
  'stuck-progress': 'bar',
  'needle-sweep': 'gauge',
  // groups: assembly, explode, deal
  'parts-reveal': 'group',
  deal: 'deck',
  explode: 'parts',
  'callout-draw': 'parts',
  'radial-stagger': 'cells',
  inscribe: 'drawing',
  'build-up': 'bricks',
  // variable axes, generated grounds, buttons
  'axis-morph': 'axes',
  'axis-lens': 'axes',
  'axis-wave': 'axes',
  'mesh-drift': 'gradient',
  'brush-write': 'text',
  'neon-hum': 'text',
  scan: 'picture',
  'gate-weave': 'picture',
  'contour-rise': 'picture',
  'shader-bg': 'shader',
  'tap-press': 'button',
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
  pendulum: 'circle',
  'ripple-ring': 'circle',
  'fire-flicker': 'droplet',
  'lamp-flicker': 'circle',
  quake: 'rounded-rect',
  shake: 'rounded-rect',
  wiggle: 'star-5',
  'glow-up': 'circle',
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
function pictureSrc(variant: number): string {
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
function silentWav(): string {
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
  return `data:audio/wav;base64,${toBase64(bytes)}`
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

/** a group of `children` (their boxes relative to the group) in `box` */
export function groupOf(id: string, box: Box, children: CanvasElement[]): GroupElement {
  return { id, type: 'group', ...box, rotation: 0, opacity: 1, children }
}

/** the sample: static helpers first (drawn under it), then the element the effect plays on */
interface Sample {
  helpers: CanvasElement[]
  target: CanvasElement
  /** static elements drawn over it (a gauge's hub, a button's label) */
  above?: CanvasElement[]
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
      // a dial (a half disc on its flat side), the needle drawn at its value about its foot
      const h = Math.round(Math.min(box.height * 0.85, box.width * 0.4))
      const dial = fit(h * 2, h)
      const cx = dial.x + dial.width / 2
      const base = dial.y + dial.height
      const hub = Math.round(h * 0.16)
      return {
        helpers: [shape(`${key}-dial`, dial, { shapeId: 'semicircle', fill: '#e3e6ee' })],
        target: shape(
          key,
          {
            x: Math.round(cx - hub / 2),
            y: Math.round(base - h * 0.88),
            width: hub,
            height: Math.round(h * 0.88),
          },
          { shapeId: 'triangle', fill: '#e2557b', rotation: 35 },
        ),
        above: [
          shape(
            `${key}-hub`,
            { x: Math.round(cx - hub), y: Math.round(base - hub), width: hub * 2, height: hub * 2 },
            { shapeId: 'circle', fill: INK },
          ),
        ],
      }
    }
    case 'slider': {
      // the "after" picture over the "before" one, in the same box
      const b = fit(box.width * 0.86, box.height)
      const before = picture(`${key}-before`, b, n)
      before.filters = { ...before.filters, grayscale: 100 }
      return { helpers: [before], target: picture(key, b, n + 1) }
    }
    case 'deck': {
      // five cards in a row, dealt from one stack
      const g = fit(box.width * 0.92, box.height * 0.8)
      const w = Math.round(g.width / 5.6)
      const kids = Array.from({ length: 5 }, (_, i) =>
        shape(
          `${key}-${i}`,
          { x: Math.round((i * (g.width - w)) / 4), y: 0, width: w, height: g.height },
          { fill: '#ffffff', stroke: colourAt(n + i), strokeWidth: 4 },
        ),
      )
      return { helpers: [], target: groupOf(key, g, kids) }
    }
    case 'parts': {
      // three layers spread along the group, each with a callout line and label
      const g = fit(box.width * 0.92, box.height)
      const w = Math.round(g.width / 4)
      const kids: CanvasElement[] = []
      for (let i = 0; i < 3; i++) {
        const x = Math.round((i * (g.width - w)) / 2)
        const y = Math.round(g.height * 0.42)
        kids.push(
          shape(
            `${key}-part-${i}`,
            { x, y, width: w, height: Math.round(g.height * 0.5) },
            {
              fill: colourAt(n + i),
            },
          ),
          createLine({
            id: `${key}-line-${i}`,
            x: x + Math.round(w / 2) - 1,
            y: Math.round(g.height * 0.22),
            width: 2,
            height: Math.round(g.height * 0.2),
            stroke: INK,
            strokeWidth: 2,
          }),
          text(
            `${key}-label-${i}`,
            { x, y: 0, width: w, height: 24 },
            ['Lid', 'Core', 'Base'][i]!,
            {
              fontSize: 18,
            },
          ),
        )
      }
      return { helpers: [], target: groupOf(key, g, kids) }
    }
    case 'drawing': {
      // stroked shapes and a line drawn one after another, then a word written in
      const g = fit(box.width * 0.9, box.height)
      const d = Math.round(Math.min(g.height * 0.6, g.width / 3.6))
      const stroke = { fill: 'transparent', stroke: INK, strokeWidth: 4 }
      const kids: CanvasElement[] = [
        shape(
          `${key}-circle`,
          { x: 0, y: 0, width: d, height: d },
          { shapeId: 'circle', ...stroke },
        ),
        shape(
          `${key}-triangle`,
          { x: Math.round(d * 1.3), y: 0, width: d, height: d },
          {
            shapeId: 'triangle',
            ...stroke,
          },
        ),
        shape(
          `${key}-star`,
          { x: Math.round(d * 2.6), y: 0, width: d, height: d },
          {
            shapeId: 'star-5',
            ...stroke,
          },
        ),
        createLine({
          id: `${key}-rule`,
          x: 0,
          y: d + 12,
          width: Math.round(d * 3.6),
          height: 8,
          stroke: colourAt(n),
          strokeWidth: 4,
        }),
        text(
          `${key}-word`,
          { x: 0, y: d + 26, width: Math.round(d * 3.6), height: 30 },
          'Inscribed',
          {
            fontSize: 24,
            fontWeight: 400,
            italic: true,
          },
        ),
      ]
      return { helpers: [], target: groupOf(key, g, kids) }
    }
    case 'cells': {
      // a honeycomb of cells that pop from the centre outwards
      const g = fit(box.width * 0.9, box.height)
      const cols = 7
      const rows = 4
      const d = Math.floor(Math.min(g.width / (cols + 0.5), g.height / rows))
      const kids = Array.from({ length: cols * rows }, (_, i) => {
        const r = Math.floor(i / cols)
        const c = i % cols
        return shape(
          `${key}-${i}`,
          { x: Math.round(c * d + (r % 2 ? d / 2 : 0)), y: r * d, width: d - 4, height: d - 4 },
          { shapeId: 'hexagon', fill: colourAt(n + ((r + c) % 3)) },
        )
      })
      return { helpers: [], target: groupOf(key, g, kids) }
    }
    case 'bricks': {
      // three courses of bricks, laid bottom first
      const g = fit(box.width * 0.8, box.height * 0.9)
      const h = Math.floor(g.height / 3)
      const w = Math.floor(g.width / 4)
      const kids: CanvasElement[] = []
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 4 - (r % 2); c++)
          kids.push(
            shape(
              `${key}-${r}-${c}`,
              { x: c * w + (r % 2 ? Math.round(w / 2) : 0), y: r * h, width: w - 4, height: h - 4 },
              { shapeId: 'rect', fill: colourAt(n + r) },
            ),
          )
      return { helpers: [], target: groupOf(key, g, kids) }
    }
    case 'axes':
      return {
        helpers: [],
        target: text(key, fit(box.width, 110), 'Variable', {
          fontSize: Math.min(64, Math.round(box.height / 2.4)),
          fontFamily: 'Instrument Sans',
          color: INK,
        }),
      }
    case 'gradient':
      return {
        helpers: [],
        target: shape(key, fit(box.width * 0.86, box.height), {
          shapeId: 'rect',
          fill: {
            type: 'linear',
            angle: 135,
            stops: [
              { color: '#6d5dfc', offset: 0 },
              { color: '#22c3e6', offset: 0.5 },
              { color: '#ff7ab6', offset: 1 },
            ],
          },
        }),
      }
    case 'shader':
      return {
        helpers: [],
        target: shape(key, fit(box.width * 0.86, box.height), { shapeId: 'rect', fill: '#0b1626' }),
      }
    case 'button': {
      // a pill and its label, pressed as one
      const b = fit(Math.min(box.width * 0.7, 240), 64)
      const inside = { x: 0, y: 0, width: b.width, height: b.height }
      return {
        helpers: [],
        target: groupOf(key, b, [
          shape(`${key}-pill`, inside, { shapeId: 'pill', fill: colourAt(n) }),
          text(`${key}-text`, { ...inside, y: 14, height: 36 }, 'Press me', {
            fontSize: 24,
            color: '#ffffff',
          }),
        ]),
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
