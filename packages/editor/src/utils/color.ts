import type { ArtboardDocument, CanvasElement, Fill } from '../types'
import { isGradient } from './fills'

/** Collect distinct colors used across the document (for "document colors") */
export function documentColors(doc: ArtboardDocument): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const push = (c?: string) => {
    if (!c || c === 'transparent') return
    const key = c.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(c)
    }
  }
  const pushFill = (f?: Fill) => {
    if (!f) return
    if (isGradient(f)) f.stops.forEach((s) => push(s.color))
    else push(f)
  }
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      switch (el.type) {
        case 'text':
          push(el.color)
          push(el.backgroundColor)
          push(el.strokeColor)
          break
        case 'shape':
          pushFill(el.fill)
          push(el.stroke)
          break
        case 'line':
          push(el.stroke)
          break
        case 'image':
          push(el.borderColor)
          break
        case 'group':
          walk(el.children)
          break
      }
    }
  }
  for (const page of doc.pages) {
    pushFill(page.background)
    walk(page.elements)
  }
  return out.slice(0, 24)
}

/** Relative luminance — used to pick readable handle/label colors */
export function isLightColor(hex: string): boolean {
  const m = hex.replace('#', '')
  if (m.length < 6) return true
  const r = parseInt(m.slice(0, 2), 16)
  const g = parseInt(m.slice(2, 4), 16)
  const b = parseInt(m.slice(4, 6), 16)
  return 0.299 * r + 0.587 * g + 0.114 * b > 160
}

export const DEFAULT_SWATCHES = [
  '#000000',
  '#545454',
  '#737373',
  '#a6a6a6',
  '#d9d9d9',
  '#ffffff',
  '#ff3131',
  '#ff5757',
  '#ff66c4',
  '#cb6ce6',
  '#8c52ff',
  '#5e17eb',
  '#0097b2',
  '#0cc0df',
  '#5ce1e6',
  '#38b6ff',
  '#5271ff',
  '#004aad',
  '#00bf63',
  '#7ed957',
  '#c1ff72',
  '#ffde59',
  '#ffbd59',
  '#ff914d',
]
