// SPDX-License-Identifier: Apache-2.0
// Layer styles in PSD (docs/spec/image-editor.md, Layer styles → Files): our drop shadow,
// stroke, outer glow and colour overlay as Photoshop's layer effects (ag-psd's `effects`:
// the first dropShadow, stroke, outerGlow and solidFill) and back. Other effects are not read.
import type { Color, LayerEffectsInfo, UnitsValue } from 'ag-psd'
import type { LayerStyle } from '../pixels'

export const px = (value: number): UnitsValue => ({ units: 'Pixels', value })
const num = (v: UnitsValue | undefined, fallback: number) =>
  v && Number.isFinite(v.value) ? v.value : fallback
const pct = (v: number | undefined, fallback: number) => Math.round((v ?? fallback / 100) * 100)

export function toColor(hex: string): Color {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  }
}
export function fromColor(c: Color | undefined, fallback: string): string {
  if (!c) return fallback
  const v = c as Partial<Record<'r' | 'g' | 'b' | 'fr' | 'fg' | 'fb', number>>
  const ch = (a: 'r' | 'g' | 'b') => {
    const n = v[a] ?? (v[`f${a}`] !== undefined ? v[`f${a}`]! * 255 : undefined)
    return n === undefined ? undefined : Math.max(0, Math.min(255, Math.round(n)))
  }
  const [r, g, b] = [ch('r'), ch('g'), ch('b')]
  if (r === undefined || g === undefined || b === undefined) return fallback
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`
}
const on = (e: { enabled?: boolean } | undefined) => !!e && e.enabled !== false

/** a PSD layer's effects as our style (the four we draw); undefined when it has none of them */
export function styleFromPsd(effects: LayerEffectsInfo | undefined): LayerStyle | undefined {
  if (!effects || effects.disabled) return undefined
  const style: LayerStyle = {}
  const shadow = effects.dropShadow?.find(on)
  if (shadow)
    style.dropShadow = {
      color: fromColor(shadow.color, '#000000'),
      opacity: pct(shadow.opacity, 75),
      angle: shadow.angle ?? 120,
      distance: num(shadow.distance, 5),
      size: num(shadow.size, 5),
    }
  const stroke = effects.stroke?.find(on)
  if (stroke)
    style.stroke = {
      color: fromColor(stroke.color, '#000000'),
      size: Math.max(1, num(stroke.size, 3)),
      position: stroke.position ?? 'outside',
      opacity: pct(stroke.opacity, 100),
    }
  if (on(effects.outerGlow)) {
    const glow = effects.outerGlow!
    style.outerGlow = {
      color: fromColor(glow.color, '#ffffbe'),
      opacity: pct(glow.opacity, 75),
      size: Math.max(1, num(glow.size, 10)),
    }
  }
  const fill = effects.solidFill?.find(on)
  if (fill)
    style.colorOverlay = {
      color: fromColor(fill.color, '#ff0000'),
      opacity: pct(fill.opacity, 100),
    }
  return Object.keys(style).length ? style : undefined
}

/** whether a layer has a shown effect our style leaves out: one we do not draw, a second one of a kind */
export function effectsLost(effects: LayerEffectsInfo | undefined, pixelLayer: boolean): boolean {
  if (!effects) return false
  const ours =
    effects.disabled || !pixelLayer ? [] : ['dropShadow', 'stroke', 'outerGlow', 'solidFill']
  return (
    !!effects.stroke?.some((s) => on(s) && s.fillType && s.fillType !== 'color') ||
    Object.entries(effects).some(([kind, value]) => {
      const shown = [value].flat().filter((e) => typeof e === 'object' && on(e))
      return shown.length > (ours.includes(kind) ? 1 : 0)
    })
  )
}

/** our style as Photoshop's layer effects */
export function styleToPsd(style: LayerStyle): LayerEffectsInfo {
  const effects: LayerEffectsInfo = {}
  const s = style.dropShadow
  if (s)
    effects.dropShadow = [
      {
        enabled: true,
        present: true,
        showInDialog: true,
        color: toColor(s.color),
        opacity: s.opacity / 100,
        angle: s.angle,
        distance: px(s.distance),
        size: px(s.size),
        blendMode: 'multiply',
        useGlobalLight: false,
      },
    ]
  const st = style.stroke
  if (st)
    effects.stroke = [
      {
        enabled: true,
        present: true,
        showInDialog: true,
        color: toColor(st.color),
        size: px(st.size),
        position: st.position,
        opacity: st.opacity / 100,
        fillType: 'color',
        blendMode: 'normal',
      },
    ]
  const g = style.outerGlow
  if (g)
    effects.outerGlow = {
      enabled: true,
      present: true,
      showInDialog: true,
      color: toColor(g.color),
      opacity: g.opacity / 100,
      size: px(g.size),
      blendMode: 'normal',
    }
  const o = style.colorOverlay
  if (o)
    effects.solidFill = [
      {
        enabled: true,
        present: true,
        showInDialog: true,
        color: toColor(o.color),
        opacity: o.opacity / 100,
        blendMode: 'normal',
      },
    ]
  return effects
}
