// SPDX-License-Identifier: Apache-2.0
import { isGraphLayout, mermaidText, type Diagram } from '@gladoffice/diagram-core'
import { effectsOf } from '../animation/effects'
import { isNumberInput, isResult } from '../calc/model'
import { autofitOf } from '../components/canvas/textResize'
import { syncDiagramText } from '../smartart/element'
import { isDiagram } from '../smartart/find'
import { isSlot, slotSummary } from '../media/slot'
import { soundSummary } from '../sound/sounds'
import type {
  AutoLayout,
  LayoutChild,
  Responsive,
  BackgroundImage,
  CanvasElement,
  ElementAnimation,
  Fill,
  FormControlElement,
  MapSpec,
  Shadow,
  TextCalc,
  TextParagraph,
} from '../types'
import { NEUTRAL_FILTERS } from '../types'
import { cellBoxes } from '../utils/table'
import { lineEnds } from './stroke-fields'
import { CODE_SRC } from '../code/glad'
import { codeText } from '../code/model'

/**
 * One element as `design read` shows it (design-ops.ts, describeDesign): its box, its
 * own fields by type, pictures and sounds summarized (never their bytes).
 */
export interface ElementSummary {
  id: string
  type: CanvasElement['type']
  originalType?: string
  name?: string
  /** its template role (title, subtitle, body, …) */
  role?: string
  section?: CanvasElement['section']
  alt?: string
  x: number
  y: number
  width: number
  height: number
  rotation?: number
  opacity?: number
  locked?: boolean
  hidden?: boolean
  text?: string
  paragraphs?: TextParagraph[]
  font?: string
  color?: string
  fill?: Fill
  stroke?: string
  /** a straight connector's ends (page px), as addElement takes them */
  ends?: { x1: number; y1: number; x2: number; y2: number }
  shape?: string
  /** what the toolbar set, under the names updateElement and setWordArt take */
  autofit?: string
  warp?: unknown
  adjust?: Record<string, number>
  fillPattern?: unknown
  strokeCap?: string
  strokeJoin?: string
  strokeCompound?: string
  src?: string
  /** a picture's filters that change it */
  filters?: Record<string, number>
  /** a pixel-art picture, drawn with nearest-neighbour pixels */
  pixelated?: boolean
  /** a Living Photo, its painted masks named only */
  living?: Record<string, unknown>
  link?: unknown
  animations?: (Omit<ElementAnimation, 'sound'> & { sound?: ReturnType<typeof soundSummary> })[]
  shadow?: Shadow
  glow?: unknown
  softEdge?: number
  reflection?: unknown
  pictureFill?: string
  table?: {
    rows: number
    cols: number
    style?: string
    columnWidths: number[]
    rowHeights: number[]
    cells: string[][]
  }
  /** an equation's LaTeX, a QR code's text */
  equation?: string
  qr?: string
  chart?: unknown
  /** a map's spec (docs/spec/map-element.md, 5) */
  map?: MapSpec
  /** a 3D model's orbit camera */
  camera?: unknown
  /** a 3D clip's turn, degrees a second (docs/spec/video.md, 12) */
  turn?: number
  /** a code element's runtime, params and poster time (docs/spec/code-layer.md, 8) */
  runtime?: string
  params?: Record<string, unknown>
  posterTime?: number
  script?: string
  /** a light field's layers: their kinds and forms ("strands ribbon", "dust sphere", "glow") */
  layers?: string[]
  speed?: number
  /** a number input (docs/spec/ai.md, Interactive elements): its name, label and value */
  input?: { name: string; label: string; value: string; step: number; min?: number; max?: number }
  /** a form control (website-app.md, Form controls): its kind and settings (a number input also input) */
  form?: {
    control: FormControlElement['control']
    label: string
    name: string
    value?: string
    placeholder?: string
    checked?: boolean
    options?: string[]
  }
  /** a calculated result's formula and format; its `text` is the value over the defaults */
  calc?: TextCalc
  /** websites and apps (auto-layout.md): a group's auto layout, a child's sizing, the breakpoints */
  autoLayout?: AutoLayout
  /** `mermaid`: a mind map or a flowchart as Mermaid text */
  diagram?: Diagram & { mermaid?: string }
  layout?: LayoutChild
  responsive?: Responsive
  children?: ElementSummary[]
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}

/** An image source an agent can read: data URLs are summarized, not echoed. */
function srcSummary(src: string): string {
  if (!src) return '(placeholder)'
  const data = /^data:([^;,]+)[^,]*,/.exec(src)
  if (data)
    return `${data[1]} data URL (${Math.round(((src.length - data[0].length) * 0.75) / 1024)} KB)`
  return src
}

export const pictureSummary = (p: BackgroundImage) =>
  `${srcSummary(p.src)}, ${p.mode}${p.transparency ? `, ${Math.round(p.transparency * 100)}% transparent` : ''}`

/** a table cell's text as design read shows it (bounded) */
const cellSummary = (text: string) => (text.length > 200 ? `${text.slice(0, 200)}…` : text)

export function summarize(el: CanvasElement): ElementSummary {
  const out: ElementSummary = {
    id: el.id,
    type: el.type,
    ...(el.name ? { name: el.name } : {}),
    ...(el.role ? { role: el.role } : {}),
    ...(el.section ? { section: el.section } : {}),
    x: round(el.x),
    y: round(el.y),
    width: round(el.width),
    height: round(el.height),
    ...(el.rotation ? { rotation: round(el.rotation) } : {}),
    ...(el.opacity !== 1 ? { opacity: el.opacity } : {}),
    ...(el.locked ? { locked: true } : {}),
    ...(el.hidden ? { hidden: true } : {}),
    ...(el.link ? { link: el.link } : {}),
    ...(el.type === 'group' && el.autoLayout ? { autoLayout: el.autoLayout } : {}),
    // SmartArt: its layout and outline, the node ids editSmartArt takes (pictures by size)
    ...(isDiagram(el)
      ? {
          diagram: {
            layout: el.diagram.layout,
            ...(el.diagram.rtl === undefined ? {} : { rtl: el.diagram.rtl }),
            nodes: syncDiagramText(el).nodes.map((n) =>
              n.picture ? { ...n, picture: srcSummary(n.picture) } : n,
            ),
            ...(isGraphLayout(el.diagram.layout)
              ? { mermaid: mermaidText(syncDiagramText(el)) }
              : {}),
          },
        }
      : {}),
    ...(el.layout ? { layout: el.layout } : {}),
    ...(el.responsive ? { responsive: el.responsive } : {}),
    // a sound shows as its id, an imported one by its name (never its bytes)
    ...(effectsOf(el).length
      ? {
          animations: effectsOf(el).map((a) =>
            a.sound ? { ...a, sound: soundSummary(a.sound) } : a,
          ),
        }
      : {}),
  }
  const fx = el as Partial<Record<'shadow' | 'glow' | 'softEdge' | 'reflection', never>>
  for (const key of ['shadow', 'glow', 'softEdge', 'reflection'] as const)
    if (fx[key] !== undefined) out[key] = fx[key]
  switch (el.type) {
    case 'unknown':
      out.originalType = el.originalType
      break
    case 'text':
      out.text = el.text
      if (el.paragraphs) out.paragraphs = el.paragraphs
      out.font = `${el.fontFamily} ${el.fontSize}px ${el.fontWeight}${el.italic ? ' italic' : ''}`
      out.color = el.color
      if (autofitOf(el) !== 'resize') out.autofit = autofitOf(el)
      if (el.warp) out.warp = el.warp
      if (isResult(el)) out.calc = el.calc
      break
    case 'form': {
      const { control, label, fieldName: name, value, placeholder, checked, options } = el
      out.form = {
        control,
        label,
        name,
        ...(control !== 'button' ? { value } : {}),
        ...(placeholder ? { placeholder } : {}),
        ...(control === 'checkbox' || control === 'radio' ? { checked } : {}),
        ...(control === 'select' ? { options } : {}),
      }
      // a number input's calculator settings, as formulas read them
      if (isNumberInput(el)) {
        const { step, min, max } = el
        out.input = {
          name,
          label,
          value,
          step,
          ...(min !== undefined ? { min } : {}),
          ...(max !== undefined ? { max } : {}),
        }
      }
      break
    }
    case 'shape':
      out.shape = el.shapeId
      out.fill = el.fill
      if (el.fillImage) out.pictureFill = pictureSummary(el.fillImage)
      if (el.strokeWidth > 0 && el.stroke) out.stroke = el.stroke
      for (const k of [
        'adjust',
        'fillPattern',
        'strokeCap',
        'strokeJoin',
        'strokeCompound',
      ] as const)
        if (el[k] !== undefined) Object.assign(out, { [k]: el[k] })
      break
    case 'line':
      out.stroke = el.stroke
      if (el.connector?.kind === 'straight') out.ends = lineEnds(el)
      break
    case 'image': {
      if (el.alt !== undefined) out.alt = el.alt
      out.src = isSlot(el) ? slotSummary(el, srcSummary(el.src)) : srcSummary(el.src)
      // only the filters that change the picture
      const filters = Object.entries(el.filters ?? {}).filter(
        ([key, value]) => value !== NEUTRAL_FILTERS[key as keyof typeof NEUTRAL_FILTERS],
      )
      if (filters.length) out.filters = Object.fromEntries(filters)
      if (el.pixelated) out.pixelated = true
      if (el.living) {
        const { masks, ...living } = el.living
        out.living = { ...living, ...(masks ? { masks: srcSummary(masks) } : {}) }
      }
      // what setEquation and setQrCode change (picture-ops.ts)
      if (el.equation !== undefined) out.equation = el.equation
      if (el.generated?.kind === 'qr') out.qr = el.generated.text
      break
    }
    case 'model3d':
      out.src = srcSummary(el.src)
      out.camera = el.camera
      if (el.turn) out.turn = el.turn
      break
    case 'code':
      // the script's text too, so an agent can change code it did not write (code-layer.md, 8)
      out.src = srcSummary(el.src)
      out.runtime = el.runtime
      if (el.params) out.params = el.params
      if (el.posterTime) out.posterTime = el.posterTime
      if (CODE_SRC.test(el.src)) {
        const text = codeText(el.src)
        out.script = text.length > 16_000 ? `${text.slice(0, 16_000)}…` : text
      }
      break
    case 'lightfield':
      if (el.field.speed !== undefined && el.field.speed !== 1) out.speed = el.field.speed
      // its layers' kinds and forms, short (video.md, 14): the numbers are read with the op
      out.layers = el.field.layers.map((l) =>
        l.kind === 'glow'
          ? 'glow'
          : `${l.kind} ${l.kind === 'dust' ? (l.shape ?? 'sphere') : (l.form ?? 'ribbon')}`,
      )
      break
    case 'group':
      if (el.alt !== undefined) out.alt = el.alt
      // a map's spec: what its ops change (docs/spec/map-element.md, 5)
      if (el.map) out.map = el.map
      out.children = el.children.map(summarize)
      break
    case 'table': {
      const cells = el.rows.map(() => el.columns.map(() => ''))
      for (const box of cellBoxes(el)) cells[box.row]![box.col] = cellSummary(box.cell.text)
      out.table = {
        rows: el.rows.length,
        cols: el.columns.length,
        ...(el.look ? { style: el.look.style } : {}),
        columnWidths: el.columns.map(round),
        rowHeights: el.rows.map((r) => round(r.height)),
        cells,
      }
      break
    }
    case 'chart': {
      if (el.alt !== undefined) out.alt = el.alt
      const { type, categories, series, title, legend } = el.chart
      out.chart = {
        type,
        categories,
        series,
        ...(title ? { title } : {}),
        legend,
      }
      break
    }
  }
  return out
}
