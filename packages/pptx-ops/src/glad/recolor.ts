// SPDX-License-Identifier: Apache-2.0
// recolorDeck: a whole .pptx onto a palette, its theme and the colours written on the shapes
// (docs/spec/agent-editors.md, Recolour a deck).
import { Buffer } from 'buffer'
import { contrastRatio } from '@gladoffice/platform/contrast'
import {
  extendedPalette,
  keepApart,
  paletteMapping,
  wholePaletteMapping,
} from '@gladoffice/platform/palette-map'
import {
  commitSaved,
  reparseDeck,
  type Fill,
  type SlideElement,
  type Transform,
} from '@gladoffice/pptx-engine'
import { GuidedError, lookup, register, type Op, type OpContext } from '../ops/registry'

const THEME = /^ppt\/theme\/theme\d+\.xml$/
const OWN = /^ppt\/(?:slides|slideLayouts|slideMasters|charts|diagrams)\/[^/]+\.xml$/
// a picture's own colours (its duotone, the colour it makes transparent) match first and stay
const SRGB =
  /<a:blip\b(?![^>]*\/>)[\s\S]*?<\/a:blip>|(<a:srgbClr\b[^>]*?\bval=")([0-9a-f]{6})(?=")/gi
const SCHEME = /<a:clrScheme\b[^>]*>[\s\S]*?<\/a:clrScheme>/
const SLOT = /<a:(dk1|lt1|dk2|lt2|accent[1-6]|hlink|folHlink)>([\s\S]*?)<\/a:\1>/g
const SERIES = /(<c:ser>[\s\S]*?<\/c:ser>)/
const ACCENT = /<a:schemeClr\b[^>]*?\bval="(accent[1-6])"/g

const MIN_TEXT_CONTRAST = 3

const hexOf = (value: string) => `#${value.toLowerCase()}`
const colorsIn = (xml: string) =>
  [...xml.matchAll(SRGB)].flatMap((m) => (m[2] ? [hexOf(m[2])] : []))
const moved = (xml: string, map: ReadonlyMap<string, string>) =>
  xml.replace(SRGB, (all, head?: string, value?: string) => {
    const to = value && map.get(hexOf(value))
    return to ? head + to.slice(1).toUpperCase() : all
  })

/** the theme's slots as "#rrggbb"; a system colour by the value it was last seen with */
function slotsOf(theme: string): Map<string, string> {
  const slots = new Map<string, string>()
  for (const [, slot, body] of (SCHEME.exec(theme)?.[0] ?? '').matchAll(SLOT)) {
    const value = /\b(?:lastClr|val)="([0-9a-f]{6})"/i.exec(body!)?.[1]
    if (value) slots.set(slot!, hexOf(value))
  }
  return slots
}

function paletteOf(op: Op): string[] {
  const palette = op.palette
  if (
    !Array.isArray(palette) ||
    palette.length < 2 ||
    palette.length > 8 ||
    !palette.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))
  )
    throw new GuidedError('op "recolorDeck" needs "palette": 2 to 8 colors as "#RRGGBB".')
  if (op.mode !== undefined && op.mode !== 'whole' && op.mode !== 'accents')
    throw new GuidedError('op "recolorDeck": "mode" is "whole" or "accents".')
  return palette.map((c: string) => c.toLowerCase())
}

/** Every colour of the package moved by one map; returns how many colours that were. */
function recolorParts(ctx: OpContext, palette: string[], mode: unknown): number {
  const { archive } = ctx.opened
  const parts = [...archive.entries.keys()].flatMap((path) => {
    const xml = THEME.test(path) || OWN.test(path) ? archive.readText(path) : null
    return xml ? [{ path, xml }] : []
  })
  const themes = parts.filter((p) => THEME.test(p.path)).map((p) => slotsOf(p.xml))
  const used = new Set([
    ...themes.flatMap((slots) => [...slots.values()]),
    ...parts.filter((p) => OWN.test(p.path)).flatMap((p) => colorsIn(p.xml)),
  ])
  const map = (mode === 'accents' ? paletteMapping : wholePaletteMapping)([...used], palette)
  const to = (color: string) => map.get(color) ?? color
  const groundOf = (slots: ReadonlyMap<string, string>) => to(slots.get('lt1') ?? '#ffffff')
  // six accents on a palette of three would give charts and diagrams parts of one colour
  for (const slots of themes) {
    const accents = [...slots].flatMap(([slot, c]) => (slot.startsWith('accent') ? [c] : []))
    for (const [from, color] of keepApart(accents, to, [groundOf(slots)], palette))
      map.set(from, color)
  }
  const slots = themes[0] ?? new Map<string, string>()
  const ground = groundOf(slots)
  for (const { path, xml } of parts) {
    let next: string
    if (THEME.test(path))
      next = xml.replace(SCHEME, (scheme) =>
        scheme.replace(SLOT, (all, slot: string) => {
          const from = slotsOf(xml).get(slot)
          return from && map.has(from)
            ? `<a:${slot}><a:srgbClr val="${to(from).slice(1).toUpperCase()}"/></a:${slot}>`
            : all
        }),
      )
    else {
      // a chart's series at the odd places
      const pieces = xml.split(SERIES)
      const series = pieces.filter((_, i) => i % 2)
      const themed = series.flatMap((ser) =>
        [...ser.matchAll(ACCENT)].flatMap((m) => to(slots.get(m[1]!) ?? '') || []),
      )
      const apart = keepApart(series.flatMap(colorsIn), to, [ground, ...themed], palette)
      next = pieces.map((piece, i) => moved(piece, i % 2 ? apart : map)).join('')
    }
    if (next !== xml) archive.entries.set(path, Buffer.from(next, 'utf8'))
  }
  return map.size
}

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb

/** the fill as one opaque colour; undefined: none, so what is behind shows; null: not to be told */
function plain(fill: Fill | undefined): string | null | undefined {
  if (!fill || fill.type === 'none') return undefined
  return fill.type === 'solid' && /^#[0-9a-f]{6}(ff)?$/i.test(fill.color) ? fill.color : null
}

/** Texts hard to read on what is behind them take the palette's colour that reads best. */
function readableTexts(ctx: OpContext, candidates: string[]): number {
  let changed = 0
  ctx.opened.deck.slides.forEach((slide, index) => {
    const visit = (elements: SlideElement[], behind: string | null, top?: string) => {
      const drawn: { at: Transform['offset']; color: string | null }[] = []
      for (const el of elements) {
        const { x, y, cx, cy } = el.transform.offset
        const [mx, my] = [x + cx / 2, y + cy / 2]
        const under = drawn
          .filter(({ at }) => mx >= at.x && mx <= at.x + at.cx && my >= at.y && my <= at.y + at.cy)
          .at(-1)
        const ground = under ? under.color : behind
        if (el.type === 'group') visit(el.children, ground, top ?? el.id)
        if (el.type !== 'text' && el.type !== 'shape') {
          if (el.type === 'picture') drawn.push({ at: el.transform.offset, color: null })
          continue
        }
        const own = plain(el.fill)
        if (own !== undefined) drawn.push({ at: el.transform.offset, color: own })
        const on = own === undefined ? ground : own
        if (!on) continue
        const runs = (el.text?.paragraphs ?? []).flatMap((p) => p.runs)
        const ratio = (color: string) => contrastRatio(rgb(color), rgb(on))
        const hard = runs.some(
          (r) => r.text.trim() && r.color?.startsWith('#') && ratio(r.color) < MIN_TEXT_CONTRAST,
        )
        if (!hard) continue
        const color = [...candidates].sort((a, b) => ratio(b) - ratio(a))[0]!
        const op = {
          op: 'setFont',
          target: { slide: index, el: el.id },
          font: { color },
          ...(top ? { group: top } : {}),
        }
        lookup('setFont').apply(op, ctx)
        changed++
      }
    }
    visit(slide.elements, plain(slide.background) ?? null)
  })
  return changed
}

register({
  name: 'recolorDeck',
  validate: (op) => void paletteOf(op),
  apply(op, ctx) {
    const palette = paletteOf(op)
    if (ctx.touchedParts.size)
      throw new GuidedError(
        'op "recolorDeck": a layout or master was edited earlier in this batch; run this op in its own batch.',
      )
    commitSaved(ctx.opened)
    const colors = recolorParts(ctx, palette, op.mode)
    ctx.opened.deck.slides = reparseDeck(ctx.opened).deck.slides
    ctx.parts.clear()
    const texts = readableTexts(ctx, extendedPalette(palette))
    return { op, after: { colors, texts } }
  },
})
