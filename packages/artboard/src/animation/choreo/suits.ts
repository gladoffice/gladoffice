// SPDX-License-Identifier: Apache-2.0
// What each effect suits (docs/spec/motion.md, 7.11 and 7.12): text, figures, outlines,
// masks, showpieces and festive sprites.
import type { CanvasElement } from '../../types'
import { specId, type EffectSpec } from '../families'
import { fnv1a } from '../random'
import FONTS from '@gladoffice/fonts/hosted/manifest.json' with { type: 'json' }
import { CJK } from './timing'

/** pick among equals by the template's id (7.7) */
export const pick = <T>(xs: readonly T[], key: string): T => xs[fnv1a(key) % xs.length]!

export const GENERIC = new Set(['focus-in', 'blur-in', 'rise', 'scale-in', 'iris', 'fade'])
/** text effects that play segment by segment (7.11: never on right-to-left text) */
export const SEGMENTED = new Set([
  'text-rise',
  'text-blur',
  'text-pop',
  'chalk-write',
  'decode',
  'typewriter',
  'flip-board',
  'odometer',
  'wordart-bounce',
  'letters-converge',
  'brush-write',
])
/** effects that play only on text */
export const TEXT_ONLY = new Set([
  ...SEGMENTED,
  'track-in',
  'neon-on',
  'neon-strike',
  'caption-slam',
  'count-up',
])
/** effects that count a number */
export const FIGURES = new Set(['count-up', 'odometer', 'flip-board'])

// ── 7.12: what the gallery effects, batch 3 and batch 4 suit
/**
 * An effect on a group's children (9.13) suits only a group that has its parts: three
 * children for a radial stagger, two parts (not lines or text) for an explode, a line and
 * a text for callouts; `undefined` for other effects
 */
export function groupFits(id: string, el: CanvasElement): boolean | undefined {
  if (id !== 'radial-stagger' && id !== 'explode' && id !== 'callout-draw') return undefined
  if (el.type !== 'group') return false
  const kids = el.children.filter((c) => !c.hidden)
  if (id === 'radial-stagger') return kids.length >= 3
  if (id === 'explode')
    return kids.filter((c) => c.type !== 'line' && c.type !== 'text').length >= 2
  return kids.some((c) => c.type === 'line') && kids.some((c) => c.type === 'text')
}
/** an element named as a needle, a pointer or a hand sweeps (7.12) */
const NEEDLE = /needle|pointer|\bhand\b|dial|gauge|指针/i
export const needleLike = (el: CanvasElement) => el.type !== 'text' && NEEDLE.test(el.name ?? '')
/** pictures whose subject speaks of fire, or of a lamp (7.12) */
export const FIRE =
  /\b(fire|flames?|candles?|torch(es)?|campfire|bonfire|hearth|forge|embers?)\b|火|烛/i
export const LAMP = /\b(lamps?|lanterns?|candles?|bulbs?|chandeliers?|neon)\b|灯/i
/** the showpiece loops, in the order a document tries them (7.12) */
export const SHOWPIECES = ['shader-bg', 'infinite-zoom', 'turntable-3d', 'mesh-drift'] as const
const HOSTED_FONTS = (
  FONTS as unknown as {
    families: Record<string, { weights: number[]; axes?: Record<string, [number, number]> }>
  }
).families
/**
 * The axes a variable text moves through (7.12): `from` for axis-morph (the family's
 * narrowest width with its lightest weight) and the lens's (its widest and heaviest);
 * null when the text's family is not hosted with a width axis
 */
export function textAxes(el: CanvasElement): { from: string; lens: string } | null {
  if (el.type !== 'text') return null
  const f = HOSTED_FONTS[el.fontFamily]
  if (!f?.axes?.wdth) return null
  return {
    from: `wdth ${f.axes.wdth[0]}, wght ${Math.min(...f.weights)}`,
    lens: `wght ${Math.max(...f.weights)}, wdth ${f.axes.wdth[1]}`,
  }
}
const HEX = /^#[0-9a-f]{6}$/
/** a shader background's colours (7.12): the shape's own fill, then the template's palette */
export function shaderColors(el: CanvasElement, palette: readonly string[] = []): string {
  const own =
    el.type !== 'shape'
      ? []
      : typeof el.fill === 'string'
        ? [el.fill]
        : el.fill.stops.map((x) => x.color)
  const out: string[] = []
  for (const c of [...own, ...palette]) {
    const x = c.toLowerCase()
    if (HEX.test(x) && !out.includes(x)) out.push(x)
  }
  return HEX.test((own[0] ?? '').toLowerCase()) ? out.slice(0, 4).join(',') : ''
}
/** effects that draw an outline: lines, shapes and SVG pictures only */
export const PATH_ONLY = new Set(['draw-on', 'route-draw'])
/** effects drawn through a generated mask (9.9), and how many may play at once */
export const MASKED = new Set(['ink-roll', 'brush-reveal', 'hatch-in', 'scribble-in', 'ink-bleed'])
export const MASK_LIMIT = 2
/** plain entrances the cap counts (7.11) */
export const PLAIN = new Set(['rise', 'fade'])
export const RTL_TEXT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/
export const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length

/** a pool entry fitted to its text (7.11): long text splits by line, not word or letter */
export function shapeSpec(spec: EffectSpec, p: { el: CanvasElement }): EffectSpec {
  // axis-morph starts from the text's own family's axes (7.12)
  const axes = specId(spec) === 'axis-morph' ? textAxes(p.el) : null
  if (axes)
    return {
      ...(typeof spec === 'string' ? {} : spec),
      effect: 'axis-morph',
      params: { ...(typeof spec === 'string' ? {} : spec.params), from: axes.from },
    }
  if (typeof spec === 'string' || !spec.split || p.el.type !== 'text') return spec
  const text = p.el.text.trim()
  const n = wordsIn(text)
  const cjk = (text.match(CJK) ?? []).length > text.length / 3
  if (spec.split === 'grapheme' && (text.length > 24 || cjk)) return { ...spec, split: 'word' }
  if (spec.split === 'word' && (n > 14 || (cjk && text.length > 28)))
    return { ...spec, split: 'line' }
  return spec
}

/** a festive or seasonal template's falling sprites (7.11), from its tags and name */
type Festive = 'snow' | 'petals' | 'leaves' | 'confetti' | 'bubbles' | 'stars'
const FESTIVE: [Festive, RegExp][] = [
  ['snow', /\b(winter|snow\w*|christmas|xmas|ski|frost\w*)\b|圣诞|冬|雪/i],
  [
    'confetti',
    /\b(birthday|party|celebrat\w*|carnival|graduation|new year|anniversary|congratulations|fiesta)\b|生日|派对|庆祝|新年|毕业/i,
  ],
  [
    'petals',
    /\b(spring|blossom\w*|sakura|cherry|wedding|valentine\w*|mother'?s day|hanami)\b|春|樱|婚礼|情人节/i,
  ],
  ['leaves', /\b(autumn|fall season|harvest|thanksgiving|maple|chuseok)\b|秋|丰收|中秋/i],
  ['bubbles', /\b(underwater|aquarium|bubble\w*|soda|ocean)\b|海底|水族/i],
  [
    'stars',
    /\b(night|stars?|starry|diwali|eid|ramadan|qixi|galaxy|lantern festival|midnight)\b|夜|星|七夕|元宵/i,
  ],
]
export function festiveOf(t: { name?: string; tags?: readonly string[] }): Festive | null {
  const text = [t.name ?? '', ...(t.tags ?? [])].join(' | ')
  return FESTIVE.find(([, re]) => re.test(text))?.[0] ?? null
}
