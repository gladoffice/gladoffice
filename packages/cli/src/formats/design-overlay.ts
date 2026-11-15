// SPDX-License-Identifier: Apache-2.0
/**
 * The CLI's `design check --overlay` picture (docs/spec/agent-editors.md, Design critic,
 * Overlay): the CLI cannot draw a design, so the page is a schematic (its background,
 * pictures grey, shapes in their fill, text as bars in its colour) with the rulers and the
 * findings boxed and numbered, as the app draws them on the real page.
 */
import { PNG } from 'pngjs'
import {
  fillRect,
  markIssues,
  rulerBands,
  strokeRect,
  withRulers,
  type Rgb,
  type RgbaImage,
} from '@gladoffice/platform/rulers'
import { estimateLayouter, textBars, type CriticIssue } from '@gladoffice/artboard/agent/critic'
import type { ArtboardDocument, CanvasElement, Fill } from '@gladoffice/artboard/types'
import { pageHeight } from '@gladoffice/artboard/utils/pages'

/** the picture's long side, as a bridge caller's compact pictures */
const LONG_SIDE = 1280
const PICTURE: Rgb = [208, 213, 221]
const PICTURE_EDGE: Rgb = [152, 162, 179]

function rgb(color: string | undefined): { c: Rgb; a: number } | undefined {
  if (!color) return undefined
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color.trim())
  if (m) {
    const n = parseInt(m[1]!, 16)
    return { c: [(n >> 16) & 255, (n >> 8) & 255, n & 255], a: m[2] ? parseInt(m[2], 16) / 255 : 1 }
  }
  const s = /^#([0-9a-f]{3})$/i.exec(color.trim())
  if (s) return rgb(`#${[...s[1]!].map((ch) => ch + ch).join('')}`)
  const f = /^rgba?\(([^)]+)\)$/i.exec(color.trim())
  if (f) {
    const p = f[1]!
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number)
    if (p.length >= 3) return { c: [p[0]!, p[1]!, p[2]!], a: p[3] ?? 1 }
  }
  return undefined
}

function fill(f: Fill | undefined): { c: Rgb; a: number } | undefined {
  if (!f) return undefined
  if (typeof f === 'string') return rgb(f)
  const stops = f.stops.map((s) => rgb(s.color)).filter((s) => !!s)
  if (!stops.length) return undefined
  return {
    c: [0, 1, 2].map(
      (i) => stops.reduce((sum, s) => sum + s.c[i]!, 0) / stops.length,
    ) as unknown as Rgb,
    a: stops.reduce((sum, s) => sum + s.a, 0) / stops.length,
  }
}

/** The schematic overlay of one page as PNG bytes. */
export function overlayPng(doc: ArtboardDocument, index: number, issues: CriticIssue[]): Buffer {
  const page = doc.pages[index]!
  const W = doc.width
  const H = pageHeight(doc, page)
  const bands = rulerBands(W, H)
  const ratio = Math.min(1, (LONG_SIDE - Math.max(bands.left, bands.top)) / Math.max(W, H))
  const img: RgbaImage = {
    width: Math.max(1, Math.round(W * ratio)),
    height: Math.max(1, Math.round(H * ratio)),
    data: new Uint8ClampedArray(
      Math.max(1, Math.round(W * ratio)) * Math.max(1, Math.round(H * ratio)) * 4,
    ),
  }
  fillRect(img, 0, 0, img.width, img.height, [255, 255, 255])
  const bg = fill(page.background)
  if (bg) fillRect(img, 0, 0, img.width, img.height, bg.c, bg.a)
  if (page.backgroundImage?.src)
    fillRect(
      img,
      0,
      0,
      img.width,
      img.height,
      PICTURE,
      1 - (page.backgroundImage.transparency ?? 0),
    )
  const box = (x: number, y: number, w: number, h: number) =>
    [x * ratio, y * ratio, w * ratio, h * ratio] as const
  const walk = (els: CanvasElement[], dx: number, dy: number, opacity: number) => {
    for (const el of els) {
      if (el.hidden) continue
      const x = el.x + dx
      const y = el.y + dy
      const o = opacity * (el.opacity ?? 1)
      if (el.type === 'group') walk(el.children, x, y, o)
      else if (el.type === 'image' || (el.type === 'shape' && el.fillImage?.src)) {
        fillRect(img, ...box(x, y, el.width, el.height), PICTURE, o)
        strokeRect(img, ...box(x, y, el.width, el.height), PICTURE_EDGE, 1)
      } else if (el.type === 'shape') {
        const f = fill(el.fill)
        if (f) fillRect(img, ...box(x, y, el.width, el.height), f.c, f.a * o)
        const s = rgb(el.stroke)
        if (s && el.strokeWidth > 0)
          strokeRect(
            img,
            ...box(x, y, el.width, el.height),
            s.c,
            Math.max(1, el.strokeWidth * ratio),
          )
      } else if (el.type === 'line') {
        const s = rgb(el.stroke)
        if (s)
          fillRect(img, ...box(x, y + el.height / 2, el.width, Math.max(1, el.strokeWidth)), s.c, o)
      } else if (el.type === 'text') {
        for (const bar of textBars(el, { x, y }, estimateLayouter)) {
          const c = rgb(bar.color)
          if (c) fillRect(img, ...box(...bar.box), c.c, Math.min(1, c.a * o * 0.85))
        }
      } else strokeRect(img, ...box(x, y, el.width, el.height), PICTURE_EDGE, 1)
    }
  }
  walk(page.elements, 0, 0, 1)
  const ruled = withRulers(img, { pageWidth: W, pageHeight: H })
  markIssues(
    ruled,
    issues
      .filter((i) => i.page === index)
      .map((i) => ({ n: i.n, box: i.box, severity: i.severity })),
  )
  const png = new PNG({ width: ruled.width, height: ruled.height })
  png.data = Buffer.from(ruled.data.buffer, ruled.data.byteOffset, ruled.data.byteLength)
  return PNG.sync.write(png)
}
