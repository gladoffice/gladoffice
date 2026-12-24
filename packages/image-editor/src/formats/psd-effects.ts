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

type Effect = { enabled?: boolean; angle?: number; color?: Color; fillType?: string }
const DRAWN = ['dropShadow', 'stroke', 'outerGlow', 'solidFill'] as const

/** whether a layer has a shown effect our style leaves out: one we do not draw, a second one of a kind */
export function effectsUndrawn(effects: LayerEffectsInfo, pixelLayer: boolean): boolean {
  if (effects.disabled) return false
  const ours: readonly string[] = pixelLayer ? DRAWN : []
  return (
    !!effects.stroke?.some((s) => on(s) && s.fillType && s.fillType !== 'color') ||
    Object.entries(effects).some(([kind, value]) => {
      const shown = [value].flat().filter((e) => typeof e === 'object' && on(e))
      return shown.length > (ours.includes(kind) ? 1 : 0)
    })
  )
}

/** whether a shown effect paints with a pattern, which ag-psd does not hand on */
export const effectsPatterned = (effects: LayerEffectsInfo): boolean =>
  Object.values(effects)
    .flat()
    .some((e) => on(e) && (e.pattern || e.useTexture || e.fillType === 'pattern'))

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * `raw`, a part of the opened PSD, with only what was changed since: `was` is what we would
 * write for it as it was read, `now` what we would write today
 */
export function overlaid(raw: object, was: object, now: object): Record<string, unknown> {
  const [out, before, after] = [raw, was, now].map((v) => ({ ...v }) as Record<string, unknown>)
  for (const key of Object.keys({ ...was, ...now }))
    if (!(key in after!)) delete out![key]
    else if (!same(before![key], after![key])) out![key] = after![key]
  return out!
}

/** a layer's style in the effects it was opened with: those we do not draw stay as they are */
export function effectsToPsd(style: LayerStyle = {}, raw: LayerEffectsInfo = {}): LayerEffectsInfo {
  const now = styleToPsd(style)
  // effects that were all switched off give way to the first new one
  if (raw.disabled) return Object.keys(now).length ? now : raw
  const was = styleToPsd(styleFromPsd(raw) ?? {})
  const out: Record<string, unknown> = { ...raw }
  for (const kind of DRAWN) {
    const [old] = [was[kind] ?? []].flat() as Effect[]
    const [next] = [now[kind] ?? []].flat() as Effect[]
    if (same(old, next)) continue
    const list = [raw[kind] ?? []].flat() as Effect[]
    const at = old ? list.findIndex(on) : 0
    // a new angle leaves the global light, a new colour a gradient stroke
    const made = next && {
      ...(old ? overlaid(list[at]!, old, next) : next),
      ...(old && old.angle !== next.angle ? { useGlobalLight: false } : {}),
      ...(next.fillType && !same(old?.color, next.color) ? { fillType: 'color' } : {}),
    }
    if (made) list.splice(at, old ? 1 : 0, made)
    // one taken off takes every shown one of its kind along: they would show in its place
    const left = made ? list : list.filter((e) => !on(e))
    out[kind] = kind === 'outerGlow' ? made : left
  }
  return out
}

/** our style as Photoshop's layer effects */
function styleToPsd(style: LayerStyle): LayerEffectsInfo {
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
