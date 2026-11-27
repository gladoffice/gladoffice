// SPDX-License-Identifier: Apache-2.0
// The article layout (docs/spec/editors/website-app.md, Standard pages): the one description
// both the editor's generated article pages and the Astro export's prose CSS read, so the
// two cannot drift. Pure: no browser global.
import { clamp } from '../utils/geometry'
import type { RoleButtonStyle, RolePictureStyle, RoleStyles, RoleTextStyle } from './role-styles'

export type ArticlePart =
  | 'category'
  | 'title'
  | 'meta'
  | 'lead'
  | 'heading'
  | 'body'
  | 'list'
  | 'quote'
  | 'caption'
  | 'tag'
  | 'nav'

export interface ArticleLayout {
  /** The body column in px, about 70 characters wide. */
  measure: number
  /** Horizontal band padding in px. */
  side: number
  bandPadding: { t: number; b: number }
  /** Vertical space between blocks and before headings, in px. */
  gap: number
  headingGap: number
  parts: Record<ArticlePart, RoleTextStyle>
  picture?: RolePictureStyle
  button?: RoleButtonStyle
}

const defaultBody: RoleTextStyle = {
  fontFamily: 'system-ui',
  fontSize: 16,
  fontWeight: 400,
  lineHeight: 1.5,
  letterSpacing: 0,
  color: '#222222',
  italic: false,
}

export function articleLayout(styles: RoleStyles, width: number): ArticleLayout {
  const { text, picture, button } = styles
  const { l, r, t, b } = styles.section.padding
  const body = text.body ?? defaultBody
  const title = text.title ?? text.heading ?? { ...defaultBody, fontSize: 32, fontWeight: 700 }
  const heading = text.heading ?? {
    ...title,
    fontSize: title.fontSize * 0.6,
    ...(title.tablet !== undefined ? { tablet: title.tablet * 0.6 } : {}),
    ...(title.phone !== undefined ? { phone: title.phone * 0.6 } : {}),
  }
  const side = Math.max(24, l, r)
  const gap = body.fontSize * body.lineHeight
  return {
    measure: Math.min(clamp(35 * body.fontSize, 680, 760), Math.max(0, width - 2 * side)),
    side,
    bandPadding: { t: Math.max(48, t), b: Math.max(48, b) },
    gap,
    headingGap: 2 * gap,
    parts: {
      category: text.eyebrow ?? text.label ?? body,
      title,
      meta: text.date ?? text.label ?? text.caption ?? body,
      lead: text.lead ?? text.subtitle ?? body,
      heading,
      body,
      list: text.list ?? body,
      quote: text.quote ?? text.lead ?? body,
      caption: text.caption ?? text.label ?? body,
      tag: text.tag ?? text.label ?? body,
      nav: text.nav ?? text.cta ?? body,
    },
    picture,
    button,
  }
}
