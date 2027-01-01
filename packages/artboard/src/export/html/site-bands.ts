// SPDX-License-Identifier: Apache-2.0
/**
 * The header and footer of a project's generated pages (docs/spec/editors/website-app.md, Export ›
 * Astro project › Standard pages): the home page's header and footer bands, each exported as
 * a page of its own through the same HTML export (no second renderer), then written as a
 * part the generated pages show around their article. Also the article's colours in the
 * site's other colour scheme, from the same article layout.
 */
import type { ArtboardDocument, CanvasElement, Page } from '../../types'
import { relayoutPage } from '../../layout/resolve'
import { estimateTextHeight } from '../../layout/cut'
import { isRtlDocument } from '../../layout/direction'
import { pageInScheme, shownSet } from '../../utils/scheme'
import { roleStyles } from '../../site/role-styles'
import { articleLayout } from '../../site/article-layout'
import { isPlainColor } from '../../text/runs'
import { forEachElement } from '../../utils/pages'

/** the band pages' ids (a page id has no colon but a generated one) */
export const BAND_PAGES = { header: 'astro-site-header', footer: 'astro-site-footer' } as const

const home = (doc: Pick<ArtboardDocument, 'pages'>) =>
  doc.pages.find((p) => p.role === 'home') ?? doc.pages[0]

/** a copy of `el` with no nav link marked as the page shown (the band is on other pages) */
function unmarked(el: CanvasElement): CanvasElement {
  const copy = structuredClone(el)
  forEachElement({ elements: [copy] } as unknown as Page, (e) => {
    if (e.type === 'text' && e.navState) delete e.navState.active
  })
  return copy
}

/**
 * `doc` with its home page's header band (`section: 'nav'`) and last footer band as pages of
 * their own, laid out as the home page lays them out; a home page without auto layout gives
 * none (its bands sit where the page places them)
 */
export function withBands(doc: ArtboardDocument): ArtboardDocument {
  const page = home(doc)
  if (!page?.autoLayout) return doc
  const nav = page.elements.find((el) => el.section === 'nav' && !el.hidden)
  const footer = page.elements.filter((el) => el.section === 'footer' && !el.hidden).at(-1)
  const band = (el: CanvasElement, id: string, name: string): Page =>
    relayoutPage(
      {
        id,
        name,
        background: page.background,
        autoLayout: { ...page.autoLayout!, padding: { t: 0, r: 0, b: 0, l: 0 } },
        elements: [unmarked(el)],
      },
      doc.width,
      (text, width, size) =>
        Math.abs(width - text.width) < 0.5 && size === text.fontSize
          ? text.height
          : estimateTextHeight(text, width, size),
      { kind: 'site', designHeight: doc.height, rtl: isRtlDocument(doc) },
    )
  const extra = [
    ...(nav ? [band(nav, BAND_PAGES.header, 'site-header')] : []),
    ...(footer ? [band(footer, BAND_PAGES.footer, 'site-footer')] : []),
  ]
  return extra.length ? { ...doc, pages: [...doc.pages, ...extra] } : doc
}

/** a CSS rule list's colour and background declarations only (`sel{…}` per line) */
function coloursOnly(css: string): [string, string][] {
  const out: [string, string][] = []
  for (const [, sel, body] of css.matchAll(/^([^@{}\n][^{}\n]*)\{([^{}]*)\}$/gm)) {
    const kept = body!.split(';').filter((d) => /^(color|background):/.test(d.trim()))
    if (kept.length) out.push([sel!, kept.join(';')])
  }
  return out
}

/**
 * The article's colours in the site's other colour scheme (when the site has two): the same
 * article layout of the pages as that scheme draws them, under the export's own scheme
 * selectors (the visitor's system setting, or the toggle's `data-theme`)
 */
export function otherSchemeCss(
  doc: ArtboardDocument,
  css: (styles: ReturnType<typeof articleLayout>, background?: string) => string,
): string {
  const scheme = doc.colorScheme
  if (!scheme) return ''
  const other = shownSet(scheme) === 'light' ? 'dark' : 'light'
  const pages = doc.pages.map((p) => pageInScheme(p, scheme, other))
  const styles = roleStyles({ pages })
  const rules = coloursOnly(
    css(
      articleLayout(styles, doc.width),
      isPlainColor(styles.background) ? styles.background : undefined,
    ),
  )
  const within = (root: string) =>
    rules
      .map(
        ([sel, decls]) =>
          `${sel
            .split(',')
            .map((s) => `${root} ${s.trim()}`)
            .join(',')}{${decls}}`,
      )
      .join('')
  const theme = `:root[data-theme="${other}"]`
  const system =
    other === 'dark'
      ? `@media (prefers-color-scheme:dark){${within(':root:not([data-theme="light"])')}}`
      : `@media not (prefers-color-scheme:dark){${within(':root:not([data-theme="dark"])')}}`
  return `${system}\n${within(theme)}\n`
}
