// SPDX-License-Identifier: Apache-2.0
/**
 * Which font site serves a hosted family (docs/spec/architecture.md, Fonts site), as picture
 * sites do for pictures: a family whose slug starts with `font<N>-` (N ≥ 1) is on site N,
 * `font<N>.gladoffice.com`; every other family is on site 0, `font0`. The slug carries the
 * number, so adding a site never moves a family and needs no table.
 * @param {string} slug a family's folder, as in `hosted/manifest.json`
 * @returns {number}
 */
export function fontSite(slug) {
  const match = /^font([1-9]\d*)-/.exec(slug)
  return match ? Number(match[1]) : 0
}

/**
 * The font site new families go to (2026-11-19: `font0` is at 86 % and keeps its families;
 * the next large family goes to `font1`). Raise it when this site nears 20,000 files.
 */
export const NEW_FONT_SITE = 1

/**
 * `slug` as a new family's slug: on `NEW_FONT_SITE` (`font1-<slug>`) unless it already names
 * that site or a later one.
 * @param {string} slug
 * @param {number} [site]
 * @returns {string}
 */
export function newFontSlug(slug, site = NEW_FONT_SITE) {
  if (fontSite(slug) >= site) return slug
  return `font${site}-${slug.replace(/^font[1-9]\d*-/, '')}`
}

/**
 * The base URL of the family `slug` among the font sites `bases`, in order (site N at N). One
 * base serves every family (a build's own `fonts/` folder, or one folder holding them all).
 * Throws when its site is not listed.
 * @param {readonly string[]} bases
 * @param {string} slug
 * @returns {string}
 */
export function fontSiteBase(bases, slug) {
  const base = bases.length === 1 ? bases[0] : bases[fontSite(slug)]
  if (base === undefined)
    throw new Error(
      `Font ${slug} belongs on font site ${fontSite(slug)}, which GLADOFFICE_FONTS_URL does not list.`,
    )
  return base
}

/**
 * `text` with every `<token><slug>/` replaced by the family's font site and folder: stylesheets
 * and prompts written with a placeholder for the font site (`{FONTS}`) get each family's own.
 * @param {string} text
 * @param {string} token
 * @param {readonly string[]} bases
 * @returns {string}
 */
export function withFontSites(text, token, bases) {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(
    new RegExp(`${escaped}([a-z0-9-]+/)`, 'g'),
    (_, folder) => `${fontSiteBase(bases, folder.slice(0, -1))}${folder}`,
  )
}
