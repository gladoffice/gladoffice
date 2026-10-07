// SPDX-License-Identifier: Apache-2.0
import type { FontMetricsProvider, FontMetrics, RunStyle } from '@gladoffice/pptx-render'
import { displayFontFamily } from '../renderer/konva-adapter'
import { documentFallbackFamily, loadValueFonts } from '../../../sheets/src/web/lazy-fonts'
import type { OpenedPptx } from '@gladoffice/pptx-engine'

const BUNDLED_FAMILIES: Readonly<Record<string, string>> = {
  calibri: 'Carlito',
  aptos: 'Aptos GO',
  'aptos display': 'Aptos Display GO',
  'aptos narrow': 'Carlito',
  cambria: 'Caladea',
  arial: 'Liberation Sans',
  'times new roman': 'Liberation Serif',
  'courier new': 'Liberation Mono',
  consolas: 'Consolas GO',
}
const bundledFamily = (family: string): string => BUNDLED_FAMILIES[family.toLowerCase()] ?? family

/** Browser Canvas uses the browser's native shaping engine, including RTL,
 * ligatures, combining marks, and CJK fallback. Measure and paint use one face. */
export class BrowserFontMetrics implements FontMetricsProvider {
  private readonly canvas = document.createElement('canvas')
  private readonly ctx = this.canvas.getContext('2d')!
  displayFamily(style: RunStyle, text = ''): string {
    const scriptFamily = documentFallbackFamily(text)
    if (scriptFamily) return scriptFamily
    return bundledFamily(style.fontFamily)
  }
  private prepare(style: RunStyle, text = ''): void {
    this.ctx.font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${style.fontSizePx}px ${displayFontFamily(this.displayFamily(style, text))}`
    this.ctx.fontKerning = style.kerning === false ? 'none' : 'normal'
  }
  measure(text: string, style: RunStyle): number {
    this.prepare(style, text)
    return this.ctx.measureText(text).width
  }
  metrics(style: RunStyle): FontMetrics {
    this.prepare(style)
    const m = this.ctx.measureText('Hg国')
    const ascent = m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || style.fontSizePx * 0.8
    const descent = m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || style.fontSizePx * 0.2
    return { ascent, descent, lineHeight: ascent + descent }
  }
}

/** Demand-only font loads: no download until a deck/editor actually needs it. */
export async function loadDeckFonts(opened: OpenedPptx): Promise<void> {
  const faces = new Map<string, string>()
  const collect = (value: unknown): void => {
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value)) {
      value.forEach(collect)
      return
    }
    const obj = value as Record<string, unknown>
    if (typeof obj.fontFamily === 'string') {
      const family = bundledFamily(obj.fontFamily)
      const font = `${obj.italic ? 'italic ' : ''}${obj.bold ? 'bold ' : ''}16px ${JSON.stringify(family)}`
      const text = typeof obj.text === 'string' ? obj.text.slice(0, 512) : 'BESbswy'
      faces.set(font, (faces.get(font) ?? '') + text)
    }
    for (const [key, v] of Object.entries(obj)) if (key !== 'anchor') collect(v)
  }
  collect(opened.deck.slides)
  await loadValueFonts(opened.deck.slides)
  if (faces.size === 0) faces.set('16px Carlito', 'BESbswy')
  await Promise.all(
    [...faces].map(([font, text]) => document.fonts.load(font, text).catch(() => [])),
  )
}
