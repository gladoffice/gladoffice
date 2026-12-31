// SPDX-License-Identifier: Apache-2.0
// A template's look by role (docs/spec/template-semantics.md, Semantic websites, Role styles):
// read once from the document, used by the generated standard pages and by the Astro export's
// prose CSS, so the two never drift. Pure: no browser global.
import type {
  ArtboardDocument,
  CanvasElement,
  GroupElement,
  ImageElement,
  Insets,
  Page,
  Shadow,
  ShapeElement,
  TextElement,
} from '../types'
import type { ElementRole } from '../roles'
import { groundOf } from '../components/responsive/frame'
import { roundedRectRadius } from '../data/adjust'
import { contrastRatio, parseColor } from '../utils/color'

/** a role's text style as the template draws it most often */
export interface RoleTextStyle {
  fontFamily: string
  fontSize: number
  fontWeight: number
  /** a multiple of the font size */
  lineHeight: number
  /** px */
  letterSpacing: number
  color: string
  italic: boolean
  textTransform?: TextElement['textTransform']
  /** the font size at a breakpoint, when the template changes it there */
  tablet?: number
  phone?: number
}

/** a button: the ground of a frame holding a `cta` text */
export interface RoleButtonStyle {
  fill: string
  /** px; 9999 for a pill */
  radius: number
  paddingX: number
  paddingY: number
  borderColor?: string
  borderWidth?: number
}

/** a `picture`'s frame */
export interface RolePictureStyle {
  /** px; 9999 for a circle */
  radius: number
  borderColor?: string
  borderWidth?: number
  shadow?: Shadow
}

export interface RoleStyles {
  /** text styles by text role (only the roles the template has) */
  text: Partial<Record<ElementRole, RoleTextStyle>>
  /** absent: the template has no framed call to action */
  button?: RoleButtonStyle
  /** absent: the template has no picture */
  picture?: RolePictureStyle
  /**
   * the generated pages' background: the first inner page's colour when it is an opaque
   * colour, else white (a gradient, a picture or a transparent fly-through page)
   */
  background: string
  /** a band's inner padding and gap (its auto layout), most common; 0 when none */
  section: { padding: Insets; gap: number }
}

/** every element of `els`, depth first */
function* walk(els: readonly CanvasElement[]): Generator<CanvasElement> {
  for (const el of els) {
    yield el
    if (el.type === 'group') yield* walk(el.children)
  }
}

/** the most common value of `values` by `key` (the first seen wins a tie); undefined when empty */
function mostCommon<T>(values: T[], key: (v: T) => string = (v) => JSON.stringify(v)) {
  const counts = new Map<string, { v: T; n: number }>()
  for (const v of values) {
    const k = key(v)
    const c = counts.get(k)
    if (c) c.n++
    else counts.set(k, { v, n: 1 })
  }
  let best: { v: T; n: number } | undefined
  for (const c of counts.values()) if (!best || c.n > best.n) best = c
  return best?.v
}

function textStyle(t: TextElement): RoleTextStyle {
  const style: RoleTextStyle = {
    fontFamily: t.fontFamily,
    fontSize: t.fontSize,
    fontWeight: t.fontWeight,
    lineHeight: t.lineHeight,
    letterSpacing: t.letterSpacing,
    color: t.color,
    italic: t.italic,
  }
  if (t.textTransform && t.textTransform !== 'none') style.textTransform = t.textTransform
  const tablet = t.responsive?.tablet?.fontSize
  const phone = t.responsive?.phone?.fontSize
  if (tablet !== undefined) style.tablet = tablet
  if (phone !== undefined) style.phone = phone
  return style
}

function shapeRadius(s: ShapeElement | ImageElement): number {
  if (s.type === 'image') return s.radius === 'circle' ? 9999 : s.radius
  if (s.shapeId === 'pill' || s.shapeId === 'circle') return 9999
  if (s.shapeId === 'rounded-rect') return Math.round(roundedRectRadius(s.width, s.height, s))
  return 0
}

/** about how wide a text of one line is, its letter spacing with it */
export const textWidth = (t: Pick<TextElement, 'text' | 'fontSize' | 'letterSpacing'>): number =>
  Math.ceil(Array.from(t.text).length * t.fontSize * (0.6 + t.letterSpacing))

function buttonOf(frame: GroupElement): RoleButtonStyle | undefined {
  const ground = groundOf(frame)
  const label = frame.children.find((c): c is TextElement => c.type === 'text' && c.role === 'cta')
  if (!ground || !label) return undefined
  const fill =
    ground.type === 'shape' && typeof ground.fill === 'string' ? ground.fill : 'transparent'
  const pad = frame.autoLayout?.padding
  // a label as wide as its button, centred in it, has its padding beside the words
  const centred = label.align === 'center' && label.width >= frame.width - 1
  const left = centred ? Math.max(0, (frame.width - textWidth(label)) / 2) : label.x
  const style: RoleButtonStyle = {
    fill,
    radius: shapeRadius(ground),
    paddingX: Math.round(pad?.l || left),
    paddingY: Math.round(pad ? pad.t : label.y),
  }
  const stroke = ground.type === 'shape' ? ground.stroke : undefined
  if (stroke && ground.type === 'shape' && ground.strokeWidth > 0) {
    style.borderColor = stroke
    style.borderWidth = ground.strokeWidth
  }
  return style
}

/**
 * The template's styles by role, read from its first inner page and, for a role that page
 * lacks, from the other pages in order (home last); the most common value wins. Each text
 * role reads on the page background (WCAG AA): styles drawn on a band of another colour are
 * passed over, and where none reads, the template's text colour that reads best is taken.
 */
export function roleStyles(doc: Pick<ArtboardDocument, 'pages'>): RoleStyles {
  const [home, ...inner] = doc.pages
  const pages = [...inner, home].filter((p): p is Page => !!p)
  const fill = (inner[0] ?? home)?.background
  const opaque = typeof fill === 'string' ? parseColor(fill) : null
  const background = typeof fill === 'string' && opaque && opaque.a === 1 ? fill : '#ffffff'
  const ground = background
  /** each role's styles, page by page in `pages` order */
  const texts = new Map<ElementRole, RoleTextStyle[][]>()
  const inks = new Set<string>(['#000000', '#ffffff'])
  const buttons: RoleButtonStyle[] = []
  const pictures: RolePictureStyle[] = []
  const sections: { padding: Insets; gap: number }[] = []
  pages.forEach((page, n) => {
    for (const el of walk(page.elements)) {
      if (el.type === 'text') inks.add(el.color)
      if (el.type === 'text' && el.role) {
        const byPage = texts.get(el.role) ?? []
        ;(byPage[n] ??= []).push(textStyle(el))
        texts.set(el.role, byPage)
      }
      if (el.type === 'group') {
        const b = buttonOf(el)
        if (b) buttons.push(b)
        if (el.role === 'section' && el.autoLayout)
          sections.push({ padding: el.autoLayout.padding, gap: el.autoLayout.gap })
      }
      if (el.type === 'image' && el.role === 'picture') {
        const p: RolePictureStyle = { radius: shapeRadius(el) }
        if (el.borderColor && el.borderWidth) {
          p.borderColor = el.borderColor
          p.borderWidth = el.borderWidth
        }
        if (el.shadow) p.shadow = el.shadow
        pictures.push(p)
      }
    }
  })
  const legible = (s: RoleTextStyle) => contrastRatio(s.color, ground) >= neededContrast(s)
  const text: RoleStyles['text'] = {}
  for (const [role, byPage] of texts) {
    const found = byPage.filter(Boolean)
    // the first page whose styles read on the ground (a text in a dark band does not), else
    // the first page's, its colour the template's ink that reads best
    const fit = found.map((list) => list.filter(legible)).find((list) => list.length)
    const style = { ...mostCommon(fit ?? found[0]!)! }
    if (!legible(style))
      style.color = [...inks].reduce((a, b) =>
        contrastRatio(b, ground) > contrastRatio(a, ground) ? b : a,
      )
    text[role] = style
  }
  const out: RoleStyles = {
    text,
    background,
    section: mostCommon(sections) ?? { padding: { l: 0, t: 0, r: 0, b: 0 }, gap: 0 },
  }
  const button = mostCommon(buttons)
  const picture = mostCommon(pictures)
  if (button) out.button = button
  if (picture) out.picture = picture
  return out
}

/** WCAG AA: 3:1 for large text (24 px, or 18.66 px bold), else 4.5:1 */
export const neededContrast = (s: Pick<RoleTextStyle, 'fontSize' | 'fontWeight'>) =>
  s.fontSize >= 24 || (s.fontSize >= 18.66 && s.fontWeight >= 700) ? 3 : 4.5
