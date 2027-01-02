// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { TextEffect, TextGlow } from '@gladoffice/docx-engine'
import { hexAlphaCss, hexColor } from './text-color'

const TEXT_EFFECTS: ReadonlySet<string> = new Set(['outline', 'emboss', 'imprint', 'shadow'])

export function parseTextEffectAttr(raw: unknown): TextEffect | undefined {
  return typeof raw === 'string' && TEXT_EFFECTS.has(raw) ? (raw as TextEffect) : undefined
}

/** Word draws embossed/engraved glyphs in the paper colour: only the offset shadow shows */
export function paperColorEffect(effect: TextEffect | undefined): boolean {
  return effect === 'emboss' || effect === 'imprint'
}

export function textEffectDecls(effect: TextEffect): string[] {
  switch (effect) {
    case 'outline':
      return ['-webkit-text-stroke:0.5px currentColor', '-webkit-text-fill-color:transparent']
    case 'emboss':
      return ['color:var(--docs-paper)', 'text-shadow:1px 1px 0 var(--docs-paper-ink-mid)']
    case 'imprint':
      return ['color:var(--docs-paper)', 'text-shadow:-1px -1px 0 var(--docs-paper-ink-mid)']
    case 'shadow':
      return ['text-shadow:1px 1px 0 var(--docs-paper-ink-soft)']
  }
}

/** two blur layers: one Gaussian alone fades far below Word's dense halo */
export function glowDecl(glow: TextGlow): string {
  const c = hexAlphaCss(glow.color, glow.alpha)
  return `text-shadow:0 0 ${glow.radiusPt / 2}pt ${c},0 0 ${glow.radiusPt}pt ${c}`
}

export function doubleStrikeDecl(): string {
  return 'text-decoration:line-through double'
}

export function parseGlowAttr(raw: string): TextGlow | undefined {
  try {
    const g = JSON.parse(raw) as Partial<TextGlow>
    // the values reach inline styles: hex colour, finite numbers only
    const color = hexColor(g.color)
    if (!color || typeof g.radiusPt !== 'number' || !Number.isFinite(g.radiusPt)) return undefined
    const alpha = typeof g.alpha === 'number' && Number.isFinite(g.alpha) ? g.alpha : undefined
    return { color, radiusPt: g.radiusPt, ...(alpha !== undefined ? { alpha } : {}) }
  } catch {
    return undefined
  }
}

/** w:em. Word draws Chinese marks (dot, underDot) below the text, comma and circle (kenten) above. */
export function emphasisDecls(em: string): string[] {
  const shape = em === 'circle' ? 'open circle' : em === 'comma' ? 'filled sesame' : 'filled dot'
  const side = em === 'comma' || em === 'circle' ? 'over' : 'under'
  return [`text-emphasis:${shape}`, `text-emphasis-position:${side} right`]
}

export function positionDecl(halfPoints: number): string {
  return `vertical-align:${halfPoints / 2}pt`
}

/** w:w on a whitespace-free run: {s: scale factor, gapEm: estimated width change in em} */
export interface CharScaleX {
  s: number
  gapEm: number
}

export function charScaleXAttr(text: string, scalePct: number, perCharEm: number): string {
  const chars = [...text].length
  return JSON.stringify({
    s: scalePct / 100,
    gapEm: Math.round(perCharEm * chars * 1000) / 1000,
  })
}

/** glyphs compress like Word; the negative margin hands the saved width back to the line.
 *  text-indent:0 — the block would inherit a hanging indent and shrink-to-fit
 *  to zero width, piling every glyph onto one spot */
export function charScaleXDecls(json: string): string[] {
  let v: Partial<CharScaleX>
  try {
    v = JSON.parse(json) as Partial<CharScaleX>
  } catch {
    return []
  }
  if (typeof v.s !== 'number' || typeof v.gapEm !== 'number' || !(v.s > 0)) return []
  return [
    'display:inline-block',
    `transform:scaleX(${v.s})`,
    'transform-origin:0 50%',
    `margin-right:${v.gapEm}em`,
    'text-indent:0',
  ]
}

/** text-align for a paragraph w:jc; distribute spreads every line, the last one included */
export function textAlignDecl(align: string): string {
  if (align === 'distribute')
    return 'text-align:justify;text-align-last:justify;text-justify:distribute'
  // a stored value reaches the inline style only as a CSS keyword
  return TEXT_ALIGN.has(align) ? `text-align:${align}` : ''
}

const TEXT_ALIGN = new Set(['left', 'center', 'right', 'justify', 'start', 'end'])
