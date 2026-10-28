// SPDX-License-Identifier: Apache-2.0
/**
 * Which template a style page shows at its top (docs/spec/styles-site.md, Live preview).
 * Pure: the build and the render script call it with the same catalogue, so a website
 * template that lands in the catalogue is picked up by the next build without a change here.
 */

/** Categories whose templates the preview exports as a live website. */
export const SITE_CATEGORIES = ['website']

/** Styles that never get a website: their page always leads with this category. */
export const ONLY_CATEGORY = { 'gig-poster': 'poster' }

/** The fallback's category order when a style has no website template yet. */
const FALLBACK_ORDER = [
  'poster',
  'flyer',
  'presentation',
  'social-post',
  'invitation',
  'card',
  'banner',
  'menu',
  'brochure',
  'mobile-app',
]

/** @param {{ id: string, styles: string[] }} t @param {string} style */
const rank = (t, style) => t.styles.indexOf(style)

/**
 * @typedef {{ id: string, category: string, styles: string[] }} Meta
 * @typedef {{ kind: 'site' | 'render', id: string }} Hero
 */

/**
 * The hero of every style: a website template where one lists the style (the one that lists
 * it earliest, then the most specific, then by id; a template already shown by another style
 * only when no other is left), else the first template of the fallback categories.
 * @param {string[]} styleIds every style, in id order
 * @param {Meta[]} templates the catalogue
 * @returns {Map<string, Hero>}
 */
export function pickHeroes(styleIds, templates) {
  /** @type {Map<string, Meta[]>} */
  const byStyle = new Map()
  for (const t of templates)
    for (const s of t.styles ?? []) {
      let list = byStyle.get(s)
      if (!list) byStyle.set(s, (list = []))
      list.push(t)
    }
  const order = (style) => (a, b) =>
    rank(a, style) - rank(b, style) ||
    a.styles.length - b.styles.length ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const used = new Set()
  /** @type {Map<string, Hero>} */
  const heroes = new Map()
  for (const style of [...styleIds].sort()) {
    const list = byStyle.get(style) ?? []
    const only = ONLY_CATEGORY[style]
    const sites = only
      ? []
      : list.filter((t) => SITE_CATEGORIES.includes(t.category)).sort(order(style))
    const site = sites.find((t) => !used.has(t.id)) ?? sites[0]
    if (site) {
      used.add(site.id)
      heroes.set(style, { kind: 'site', id: site.id })
      continue
    }
    const cats = only ? [only, ...FALLBACK_ORDER] : FALLBACK_ORDER
    const others = [...list].sort(
      (a, b) =>
        (cats.includes(a.category) ? cats.indexOf(a.category) : cats.length) -
          (cats.includes(b.category) ? cats.indexOf(b.category) : cats.length) ||
        order(style)(a, b),
    )
    if (others[0]) heroes.set(style, { kind: 'render', id: others[0].id })
  }
  return heroes
}
