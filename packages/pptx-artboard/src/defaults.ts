// SPDX-License-Identifier: Apache-2.0
// Set as Default Shape in PowerPoint files: the theme's `objectDefaults/spDef`
// (docs/spec/editors.md, Context menus). Solid fills and the outline's colour and width.
import type { ShapeDefaults } from '@gladoffice/artboard/model'
import type { OpenedPptx } from '@gladoffice/pptx-engine'
import { EMU_PER_PX, emu, hexColor } from './units'

/** the theme part of the deck's (first) slide master */
function themePath(opened: OpenedPptx): string {
  const slide = opened.deck.slides[0]?.path
  return (slide && opened.archive.resolveSlideChain(slide).themePath) || 'ppt/theme/theme1.xml'
}

/** a colour element (srgbClr, or a theme colour of this theme) as `#RRGGBB` */
function color(xml: string, theme: string): string | undefined {
  const rgb = /<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(xml)?.[1]
  if (rgb) return `#${rgb.toUpperCase()}`
  const scheme = /<a:schemeClr val="(\w+)"/.exec(xml)?.[1]
  if (!scheme) return undefined
  const name = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }[scheme] ?? scheme
  const m = new RegExp(
    `<a:${name}>\\s*<a:(?:srgbClr val|sysClr\\b[^>]*\\blastClr)="([0-9A-Fa-f]{6})"`,
  ).exec(theme)
  return m ? `#${m[1]!.toUpperCase()}` : undefined
}

const SP_DEF = /<a:spDef\b[^>]*\/>|<a:spDef\b[^>]*>[\s\S]*?<\/a:spDef>/
/** spDef's own shape properties: an `<a:spPr/>` is none, and lnDef's and txDef's never count. */
const SP_PR = /<a:spPr\b[^>]*\/>|<a:spPr\b[^>]*>([\s\S]*?)<\/a:spPr>/

/** The deck's default shape look, when its theme sets one. */
export function readDefaultShape(opened: OpenedPptx): ShapeDefaults | undefined {
  const theme = opened.archive.readText(themePath(opened)) ?? ''
  const spDef = SP_DEF.exec(theme)?.[0] ?? ''
  const spPr = SP_PR.exec(spDef)?.[1]
  if (!spPr) return undefined
  const look: ShapeDefaults = {}
  const ln = /<a:ln\b([^>]*)(?:\/>|>([\s\S]*?)<\/a:ln>)/.exec(spPr)
  const fillXml = spPr.replace(/<a:ln\b[^>]*(?:\/>|>[\s\S]*?<\/a:ln>)/, '')
  const fill = /<a:solidFill>([\s\S]*?)<\/a:solidFill>/.exec(fillXml)?.[1]
  if (fill && color(fill, theme)) look.fill = color(fill, theme)
  else if (/<a:noFill\/>/.test(fillXml)) look.fill = 'transparent'
  if (ln) {
    const inner = ln[2] ?? ''
    const stroke = /<a:solidFill>([\s\S]*?)<\/a:solidFill>/.exec(inner)?.[1]
    const w = /\bw="(\d+)"/.exec(ln[1]!)?.[1]
    if (/<a:noFill\/>/.test(inner)) look.strokeWidth = 0
    else {
      if (stroke && color(stroke, theme)) look.stroke = color(stroke, theme)
      if (w) look.strokeWidth = Math.round((Number(w) / EMU_PER_PX) * 100) / 100
    }
  }
  return Object.keys(look).length ? look : undefined
}

/** Write the default shape look into the theme (its other object defaults stay). */
export function writeDefaultShape(opened: OpenedPptx, look: ShapeDefaults | undefined): void {
  const path = themePath(opened)
  const theme = opened.archive.readText(path)
  if (!theme) return
  const solid = (css: string | undefined) => {
    const hex = css ? hexColor(css) : null
    return hex ? `<a:solidFill><a:srgbClr val="${hex.slice(1, 7)}"/></a:solidFill>` : ''
  }
  const fill = typeof look?.fill === 'string' ? look.fill : undefined
  const width = look?.strokeWidth
  const line =
    width === 0
      ? '<a:ln><a:noFill/></a:ln>'
      : width !== undefined || look?.stroke
        ? `<a:ln${width ? ` w="${emu(width)}"` : ''}>${solid(look?.stroke)}</a:ln>`
        : ''
  const spPr = look
    ? `<a:spPr>${fill === 'transparent' ? '<a:noFill/>' : solid(fill)}${line}</a:spPr>`
    : '<a:spPr/>'
  let next: string
  const open = /<a:objectDefaults>([\s\S]*?)<\/a:objectDefaults>/.exec(theme)
  const old = open && SP_DEF.exec(open[1]!)?.[0]
  // an existing spDef keeps its bodyPr, lstStyle, style and extLst: only spPr changes
  const spDef =
    old && SP_PR.test(old)
      ? old.replace(SP_PR, () => spPr)
      : look
        ? `<a:spDef>${spPr}<a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/></a:spDef>`
        : ''
  if (open && old) next = theme.replace(open[0], () => open[0].replace(old, () => spDef))
  else if (open)
    next = theme.replace(open[0], () => `<a:objectDefaults>${spDef}${open[1]!}</a:objectDefaults>`)
  else if (/<a:objectDefaults\/>/.test(theme))
    next = theme.replace('<a:objectDefaults/>', `<a:objectDefaults>${spDef}</a:objectDefaults>`)
  else
    next = theme.replace(
      '</a:themeElements>',
      `</a:themeElements><a:objectDefaults>${spDef}</a:objectDefaults>`,
    )
  opened.archive.entries.set(path, new TextEncoder().encode(next))
}
