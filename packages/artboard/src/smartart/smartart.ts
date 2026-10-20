// SPDX-License-Identifier: Apache-2.0
// Insert › SmartArt (docs/spec/editors.md, SmartArt): PowerPoint's seven basic layouts as
// a group of editable shapes and text boxes in its default look (Office accents, white
// text, white outlines).
import type { CanvasElement, GroupElement, ShapeElement, TextElement } from '../types'
import { uid } from '../utils/id'
import { createLine, createShape, createText } from '../utils/factory'

export type SmartArtLayout =
  | 'vertical-list'
  | 'basic-process'
  | 'basic-cycle'
  | 'org-chart'
  | 'basic-pyramid'
  | 'basic-matrix'
  | 'basic-venn'

/** PowerPoint's names for the layouts (UI strings) */
export const SMARTART_LAYOUTS: { id: SmartArtLayout; label: string }[] = [
  { id: 'vertical-list', label: 'Vertical List' },
  { id: 'basic-process', label: 'Basic Process' },
  { id: 'basic-cycle', label: 'Basic Cycle' },
  { id: 'org-chart', label: 'Organization Chart' },
  { id: 'basic-pyramid', label: 'Basic Pyramid' },
  { id: 'basic-matrix', label: 'Basic Matrix' },
  { id: 'basic-venn', label: 'Basic Venn' },
]

/** the Office theme's accents (document content, the same in both UI themes) */
const ACCENT = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5']
const LIGHT = '#B4C7E7'
const WHITE = '#FFFFFF'
const INK = '#262626'

type Box = { x: number; y: number; width: number; height: number }

/** one node: its shape and, over it, its text */
function node(
  box: Box,
  label: string,
  look: Partial<ShapeElement> & { text?: string; fontSize: number },
): CanvasElement[] {
  const { text: color = WHITE, fontSize, ...shape } = look
  const s = createShape({
    ...box,
    shapeId: 'rect',
    fill: ACCENT[0]!,
    stroke: WHITE,
    strokeWidth: 2,
    ...shape,
  })
  const pad = Math.round(fontSize * 0.4)
  const t: TextElement = createText({
    x: box.x + pad,
    y: box.y,
    width: Math.max(10, box.width - pad * 2),
    height: box.height,
    text: label,
    fontSize,
    color,
    align: 'center',
    verticalAlign: 'middle',
    autoHeight: false,
  })
  return [s, t]
}

/** a polygon (fractions of its box) as a shape outline in the 0 0 100 100 viewBox */
const polygon = (points: [number, number][]) =>
  `M${points.map(([x, y]) => `${Math.round(x * 1000) / 10} ${Math.round(y * 1000) / 10}`).join('L')}Z`

/**
 * A layout as a group in a `width` × `height` box at 0, 0 (the caller places it), with
 * `label` in every node.
 */
export function smartArt(
  layout: SmartArtLayout,
  width: number,
  height: number,
  label: string,
): GroupElement {
  const fontSize = Math.max(12, Math.round(height / 14))
  const children: CanvasElement[] = []
  const add = (els: CanvasElement[]) => children.push(...els)
  const gap = Math.round(width / 40)

  if (layout === 'vertical-list') {
    const h = (height - gap * 2) / 3
    for (let i = 0; i < 3; i++)
      add(
        node({ x: 0, y: i * (h + gap), width, height: h }, label, {
          shapeId: 'rounded-rect',
          fontSize,
        }),
      )
  } else if (layout === 'basic-process') {
    const arrow = Math.round(width / 14)
    const w = (width - 2 * (arrow + gap * 2)) / 3
    const h = Math.min(height, w * 0.6)
    const y = (height - h) / 2
    for (let i = 0; i < 3; i++) {
      const x = i * (w + arrow + gap * 2)
      add(node({ x, y, width: w, height: h }, label, { shapeId: 'rounded-rect', fontSize }))
      if (i < 2)
        children.push(
          createShape({
            shapeId: 'arrow-right',
            x: x + w + gap,
            y: height / 2 - arrow * 0.6,
            width: arrow,
            height: arrow * 1.2,
            fill: LIGHT,
            strokeWidth: 0,
          }),
        )
    }
  } else if (layout === 'basic-cycle') {
    const n = 5
    const d = Math.min(width, height) * 0.3
    const r = (Math.min(width, height) - d) / 2
    const [cx, cy] = [width / 2, height / 2]
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
      add(
        node(
          { x: cx + r * Math.cos(a) - d / 2, y: cy + r * Math.sin(a) - d / 2, width: d, height: d },
          label,
          { shapeId: 'circle', fontSize },
        ),
      )
      // an arrow halfway to the next node, along the circle
      const m = a + Math.PI / n
      const s = d * 0.35
      children.push(
        createShape({
          shapeId: 'arrow-right',
          x: cx + r * Math.cos(m) - s / 2,
          y: cy + r * Math.sin(m) - s * 0.4,
          width: s,
          height: s * 0.8,
          rotation: Math.round(((m + Math.PI / 2) * 180) / Math.PI),
          fill: LIGHT,
          strokeWidth: 0,
        }),
      )
    }
  } else if (layout === 'org-chart') {
    const w = (width - gap * 2) / 3
    const h = Math.min(height / 3, w * 0.55)
    const top = { x: (width - w) / 2, y: 0, width: w, height: h }
    const rowY = height - h
    const midY = (h + rowY) / 2
    const line = (x: number, y: number, length: number, vertical: boolean) =>
      createLine({
        // a line runs through its box's middle; a vertical one is a turned horizontal one
        x: vertical ? x - length / 2 : x,
        y: vertical ? y + length / 2 - 1 : y - 1,
        width: length,
        height: 2,
        rotation: vertical ? 90 : 0,
        stroke: ACCENT[0]!,
        strokeWidth: 2,
      })
    children.push(line(width / 2, h, midY - h, true))
    children.push(line(w / 2, midY, width - w, false))
    for (let i = 0; i < 3; i++) children.push(line(i * (w + gap) + w / 2, midY, rowY - midY, true))
    add(node(top, label, { fontSize }))
    for (let i = 0; i < 3; i++)
      add(node({ x: i * (w + gap), y: rowY, width: w, height: h }, label, { fontSize }))
  } else if (layout === 'basic-pyramid') {
    const n = 3
    const h = height / n
    for (let i = 0; i < n; i++) {
      // the bands of one triangle: each as wide as the triangle where it sits
      const wt = (i * h * width) / height
      const wb = ((i + 1) * h * width) / height
      const inset = (1 - wt / wb) / 2
      add(
        node({ x: (width - wb) / 2, y: i * h, width: wb, height: h }, label, {
          path: polygon([
            [inset, 0],
            [1 - inset, 0],
            [1, 1],
            [0, 1],
          ]),
          fontSize,
        }),
      )
    }
  } else if (layout === 'basic-matrix') {
    const w = (width - gap) / 2
    const h = (height - gap) / 2
    for (let i = 0; i < 4; i++)
      add(
        node(
          { x: (i % 2) * (w + gap), y: Math.floor(i / 2) * (h + gap), width: w, height: h },
          label,
          {
            shapeId: 'rounded-rect',
            fill: ACCENT[i % ACCENT.length]!,
            fontSize,
          },
        ),
      )
  } else {
    // three circles overlapping, half transparent, dark text in their own parts
    const d = Math.min(width / 1.7, height / 1.6)
    const [cx, cy] = [width / 2, height / 2]
    const spots = [
      [cx - d / 2, cy - d * 0.8],
      [cx - d * 0.85, cy - d * 0.2],
      [cx - d * 0.15, cy - d * 0.2],
    ]
    spots.forEach(([x, y], i) => {
      const [s, t] = node({ x: x!, y: y!, width: d, height: d }, label, {
        shapeId: 'circle',
        fill: ACCENT[i]!,
        opacity: 0.5,
        text: INK,
        fontSize,
      }) as [ShapeElement, TextElement]
      // the text sits in the part of the circle no other covers
      t.height = d / 2
      t.y = i === 0 ? y! + d * 0.1 : y! + d * 0.45
      t.x = i === 1 ? x! + d * 0.08 : i === 2 ? x! + d * 0.32 : x! + d * 0.2
      t.width = d * 0.6
      children.push(s, t)
    })
  }

  for (const el of children) {
    el.x = Math.round(el.x)
    el.y = Math.round(el.y)
    el.width = Math.round(el.width)
    el.height = Math.round(el.height)
  }
  return {
    id: uid(),
    type: 'group',
    x: 0,
    y: 0,
    width: Math.round(width),
    height: Math.round(height),
    rotation: 0,
    opacity: 1,
    name: SMARTART_LAYOUTS.find((l) => l.id === layout)!.label,
    children,
  }
}
