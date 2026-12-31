// SPDX-License-Identifier: Apache-2.0
/**
 * Today's style at build time (docs/spec/styles-site.md, Today's style, Delivery): the inline
 * head script and the files under /styles/t/, from the site data. Pure: the style site's pages
 * (lib/data.ts) and the Help site's data script (scripts/help-data.ts) build the same
 * head from the same data, so both name the same theme sheets.
 */
import { createHash } from 'node:crypto'
import { minifyScript } from '@gladoffice/web/config/inline-script'
import { calendarData, movableDays, themeSheet, todayHead } from './today.mjs'
import { SITE_LANGS, type SiteData, type Style } from './types'
import { site } from './urls'

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 10)

export function buildToday(
  data: Pick<SiteData, 'today' | 'fonts'>,
  o: {
    /** the styles that have a page here */
    pageStyles: readonly Pick<Style, 'id' | 'names'>[]
    /** a template's thumbnail address, `__ID__` for the id (the calendar's data) */
    thumbUrl: string
    /** Home's movable days: the build's year and the next */
    years: [number, number]
  },
): { head: string; files: Map<string, string> } {
  const { themes, occasions, movable } = data.today
  const fontSlug = (family: string) => data.fonts[family]?.slug
  const fontStack = (family: string) =>
    data.fonts[family]?.stack ?? `${JSON.stringify(family)}, system-ui, sans-serif`
  const styleOf = (id: string | undefined) => o.pageStyles.find((st) => st.id === id)
  const files = new Map<string, string>()
  const sheets = new Map<string, string>()
  for (const occasion of occasions) {
    const t = themes[occasion.theme]!
    const fonts = [...new Set([t.display.family, t.body.family].map(fontSlug).filter(Boolean))]
    sheets.set(
      occasion.id,
      themeSheet({
        id: occasion.id,
        theme: t,
        display: fontStack(t.display.family),
        body: fontStack(t.body.family),
        fonts: fonts.map((slug) => site(`f/${slug}.css`)),
        template: occasion.template,
        names: occasion.names,
        ...(styleOf(occasion.style) && {
          style: occasion.style!,
          styleNames: styleOf(occasion.style)!.names,
        }),
      }),
    )
  }
  const folder = hashOf([...sheets].map(([id, css]) => `${id}\n${css}`).join('\n'))
  for (const [id, css] of sheets) files.set(`${folder}/${id}.css`, css)
  // The first fixed-date occasion supplies that day's default theme.
  for (const occasion of occasions) {
    if (!occasion.date) continue
    const path = `${folder}/${occasion.date.replace('-', '')}.css`
    if (!files.has(path)) files.set(path, sheets.get(occasion.id)!)
  }
  const head = minifyScript(
    todayHead({
      b: site(`t/${folder}/`),
      m: movableDays(
        movable,
        occasions.filter((x) => !x.date).map((x) => x.id),
        o.years,
      ),
    }),
  )
  const dates = calendarData(movable)
  for (const lang of SITE_LANGS) {
    const body = `${JSON.stringify({
      ...dates,
      o: occasions.map((x) => [x.id, x.names[lang], x.date ? x.date.replace('-', '') : '']),
      tb: o.thumbUrl,
      c: data.today.tables,
    })}\n`
    files.set(`calendar-${lang}-${hashOf(body)}.json`, body)
  }
  return { head, files }
}
