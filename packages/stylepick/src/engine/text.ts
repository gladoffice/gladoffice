// SPDX-License-Identifier: Apache-2.0
/** Text and table write maps (docs/spec/stylepick.md 5.8.4). */
import {
  firstColour,
  type CanvasElement,
  type Page,
  type TableElement,
  type TextElement,
  type TextParagraph,
} from '@gladoffice/artboard/model'
import type { ColourRole, Face, Script } from '../items/types'
import type { ResolvedStyle } from './types'
import type { RoleRule } from './roles'
import { mix, type ColourValues } from '../items/colour'
import { contrast, CONTRAST, ensureContrast } from '../core/color'
import { isLarge } from './dark'
import {
  backdropElement,
  backdropOf,
  onAccentOf,
  paint,
  parseColour,
  alphaHex,
  rolesOf,
  shareOutside,
  textSet,
  type Roles,
} from './scheme'

export interface WriteCtx {
  roles: Roles
  style: ResolvedStyle
  page: Page
  /** the user set this property by hand (`custom`) */
  skip: (el: CanvasElement, prop: string) => boolean
  /** line widths are px at a 1000 px wide page: max(1, page width / 1000) */
  lineScale: number
  /** the colour option the document had (rule 1 of 5.8.3) */
  previous?: ColourValues
  /** the document's px as WCAG reads a text size (`wcagScale`, 5.10); absent: 1 */
  textScale?: number
}

const SCRIPT_LETTERS: [Script | 'latin' | 'cjk', RegExp][] = [
  ['ko', /\p{Script=Hangul}/gu],
  ['cjk', /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu],
  ['arabic', /\p{Script=Arabic}/gu],
  ['hebrew', /\p{Script=Hebrew}/gu],
  ['devanagari', /\p{Script=Devanagari}/gu],
  ['thai', /\p{Script=Thai}/gu],
  ['cyrillic', /\p{Script=Cyrillic}/gu],
  ['greek', /\p{Script=Greek}/gu],
  ['latin', /\p{Script=Latin}/gu],
]

const CJK_LETTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/**
 * The dominant script by letter count; Latin, none or a tie → Latin; Han with any kana → ja.
 * Latin never outvotes a CJK letter: CJK faces carry Latin, Latin faces no CJK, so a mostly-Latin
 * box would draw its kana in a fallback (terminal columns drift).
 */
export function scriptOf(text: string): Script | 'latin' {
  let best: string = 'latin'
  let most = 0
  let tie = false
  const cjk = CJK_LETTER.test(text)
  for (const [script, re] of SCRIPT_LETTERS) {
    if (script === 'latin' && cjk) continue
    const n = text.match(re)?.length ?? 0
    if (n > most) [best, most, tie] = [script, n, false]
    else if (n === most && n > 0) tie = true
  }
  if (tie || most === 0) return 'latin'
  if (best === 'cjk')
    return /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? 'ja' : 'zh-Hans'
  return best as Script | 'latin'
}

/**
 * The face of a slot for a script. `accent` has no script variants (the script's heading, weight
 * kept); in Latin without an accent face it is the heading face with its weight, so the weight
 * never depends on an earlier style.
 */
function faceOf(
  style: ResolvedStyle,
  slot: 'heading' | 'body' | 'accent',
  script: Script | 'latin',
): { face: Face; weighted: boolean } {
  const fonts = style.values.fonts
  if (slot === 'accent') {
    if (script === 'latin') return { face: fonts.accent ?? fonts.heading, weighted: true }
    // other scripts: the script's heading face, its weight never written (no accent variants)
    return { face: faceOf(style, 'heading', script).face, weighted: false }
  }
  return { face: script === 'latin' ? fonts[slot] : fonts.scripts[script][slot], weighted: true }
}

/** A run's own font: the accent face, else the base family. */
/**
 * A run's own font: the accent face (Latin), else the script's other slot, so it always differs
 * from the base and the editor's run normalising never folds the emphasis away.
 */
function runFamily(style: ResolvedStyle, script: Script | 'latin', base: string): string {
  const fonts = style.values.fonts
  if (script === 'latin' && fonts.accent) return fonts.accent.family
  const faces = script === 'latin' ? fonts : fonts.scripts[script]
  return faces.heading.family !== base ? faces.heading.family : faces.body.family
}

/** The colour a role writes over `replaced`, as a hex with the old alpha when below 1. */
function colourOver(hex: string, replaced: string | undefined): string {
  if (replaced === 'transparent' || replaced === 'none') return replaced
  const alpha = replaced ? (parseColour(replaced)?.alpha ?? 1) : 1
  return alpha < 1 ? hex + alphaHex(alpha) : hex
}

/** Rewrite the overrides runs already carry: colour and font, never added or dropped. */
function writeRuns(
  paragraphs: TextParagraph[] | undefined,
  colour: ((old: string) => string) | null,
  family: string,
): boolean {
  let changed = false
  for (const p of paragraphs ?? [])
    for (const run of p.runs) {
      if (run.color !== undefined && colour) run.color = colour(run.color)
      if (run.fontFamily !== undefined) {
        changed ||= run.fontFamily !== family
        run.fontFamily = family
      }
    }
  return changed
}

/** A text with this share of its box off the photo it is on reads on the ground as well. */
const OUTSIDE = 0.25

/**
 * The colour `el` lies on as written: its backdrop's fill (5.8.2), a translucent one over the
 * page's colour, else the page's colour; null when that is no plain colour. Only roles and
 * geometry are read (the round trip, 5.8.12).
 */
function groundOf(el: TextElement, page: Page): string | null {
  const base = parseColour(firstColour(page.background))?.hex ?? null
  const under = backdropElement(el, page)
  if (!under) return base
  if (under.type !== 'shape') return null
  const fill = parseColour(firstColour(under.fill))
  const share = fill ? fill.alpha * (under.opacity ?? 1) : 0
  if (share >= 1) return fill!.hex
  return base && (fill ? mix(base, fill.hex, share) : base)
}

/**
 * A role's colour as `el`'s ink: moved in lightness, hue kept, until it reads on what the text
 * lies on at AA (3:1 for large text); muted and the accents are promised only 3:1 on the
 * ground, being fill colours too (5.8.1).
 */
function readable(el: TextElement, hex: string, ctx: WriteCtx): string {
  const ground = groundOf(el, ctx.page)
  const need = isLarge(el, ctx.textScale) ? CONTRAST.large : CONTRAST.body
  return ground ? ensureContrast(hex, ground, need) : hex
}

/** Writes a text by its rule; true when a family or the weight changed (refit). */
export function writeText(el: TextElement, rule: RoleRule, ctx: WriteCtx): boolean {
  const { roles, style, skip } = ctx
  const script = scriptOf(el.text)
  const { face, weighted } = faceOf(style, rule.font ?? 'body', script)
  let changed = false
  if (!skip(el, 'fontFamily')) {
    changed ||= el.fontFamily !== face.family
    el.fontFamily = face.family
  }
  if (weighted && rule.weight === 'item' && !skip(el, 'fontWeight')) {
    changed ||= el.fontWeight !== face.weight
    el.fontWeight = face.weight
  }
  const backdrop = backdropOf(el, ctx.page)
  let base: ColourRole | 'on-accent' | null = null
  if (backdrop === 'accent') base = 'on-accent'
  else if (backdrop === null)
    base = rule.colour === 'on-accent' ? 'primary' : (rule.colour ?? 'text')
  else if (!skip(el, 'color')) {
    // on a photo: light text stays light and dark stays dark, in the new style's text colours
    const colour = style.values.colour
    let hex = rolesOf(colour, textSet(el.color, colour, ctx.previous)).text
    // a text reaching well past the photo onto the ground has to read there too (5.8.2)
    const photo = backdropElement(el, ctx.page)!
    const need = isLarge(el, ctx.textScale) ? CONTRAST.large : CONTRAST.body
    if (shareOutside(el, photo, ctx.page) >= OUTSIDE && contrast(hex, roles.ground) < need)
      hex = roles.text
    el.color = colourOver(hex, el.color)
  }
  if (base) {
    const hex =
      base === 'on-accent' ? onAccentOf(el, ctx.page, roles) : readable(el, roles[base], ctx)
    if (!skip(el, 'color')) el.color = colourOver(hex, el.color)
    if (el.bulletColor !== undefined && !skip(el, 'bulletColor'))
      el.bulletColor = paint(roles, 'primary', el.bulletColor)
  }
  if (!skip(el, 'runs')) {
    // a coloured run stands out from its base: primary, or accent on a primary base; on an
    // accent it stays readable in the base's on-accent colour
    const runHex =
      base === null
        ? null
        : base === 'on-accent'
          ? onAccentOf(el, ctx.page, roles)
          : readable(el, roles[base === 'primary' ? 'accent' : 'primary'], ctx)
    const colour = runHex ? (old: string) => colourOver(runHex, old) : null
    changed = writeRuns(el.paragraphs, colour, runFamily(style, script, face.family)) || changed
  }
  return changed
}

/** A role-less shadow or outline copy takes its original's faces; its colours stay. */
export function writeCopy(copy: TextElement, original: TextElement, ctx: WriteCtx): boolean {
  let changed = false
  if (!ctx.skip(copy, 'fontFamily')) {
    changed ||= copy.fontFamily !== original.fontFamily
    copy.fontFamily = original.fontFamily
  }
  if (!ctx.skip(copy, 'fontWeight')) {
    changed ||= copy.fontWeight !== original.fontWeight
    copy.fontWeight = original.fontWeight
  }
  if (!ctx.skip(copy, 'runs'))
    changed =
      writeRuns(
        copy.paragraphs,
        null,
        runFamily(ctx.style, scriptOf(copy.text), copy.fontFamily),
      ) || changed
  return changed
}

/** Body face, text colour, line borders, surface cells; looks and region toggles untouched. */
export function writeTable(el: TableElement, ctx: WriteCtx): boolean {
  const { roles, style, skip } = ctx
  const cells = el.rows.flatMap((r) => r.cells)
  const script = scriptOf(cells.map((c) => c.text).join('\n'))
  const { face } = faceOf(style, 'body', script)
  let changed = false
  if (!skip(el, 'fontFamily')) {
    changed = el.fontFamily !== face.family
    el.fontFamily = face.family
  }
  const backdrop = backdropOf(el, ctx.page)
  if (backdrop === 'picture') return changed
  const text = backdrop === 'accent' ? onAccentOf(el, ctx.page, roles) : roles.text
  if (!skip(el, 'color')) el.color = colourOver(text, el.color)
  if (!skip(el, 'borderColor')) el.borderColor = paint(roles, 'line', el.borderColor)
  if (skip(el, 'rows')) return changed
  const runHex = backdrop === 'accent' ? text : roles.primary
  for (const cell of cells) {
    if (typeof cell.fill === 'string') cell.fill = paint(roles, 'surface', cell.fill)
    for (const b of Object.values(cell.borders ?? {}))
      if (b) b.color = paint(roles, 'line', b.color)
    if (!skip(el, 'runs'))
      changed =
        writeRuns(
          cell.paragraphs,
          (old) => colourOver(runHex, old),
          runFamily(style, script, face.family),
        ) || changed
  }
  return changed
}
