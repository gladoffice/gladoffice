// SPDX-License-Identifier: Apache-2.0
/**
 * A style picture's file name from its row of `stimuli/manifest.json` (docs/spec/architecture.md,
 * Pictures site → img2; packages/templates/IMAGES.md, Style pictures). The one place the name is
 * built: the picker data, the style site, the style bundles, the import tool and the validator
 * use it. Plain JavaScript, so Node scripts import it as it is.
 */

/** the showcase themes, in the order a style shows them */
const THEMES = ['still', 'scene', 'person']

/**
 * `<style>--<theme>.webp` on picture site 0, `img<N>-<style>--<theme>.webp` on site N (the row's
 * `site`, N ≥ 1).
 * @param {{ id: string, site?: number }} row
 * @returns {string}
 */
export function stylePictureFile(row) {
  return `${row.site ? `img${row.site}-` : ''}${row.id}.webp`
}

/**
 * Each style's accepted showcase pictures, still, scene, person, with their file names.
 * @param {readonly { id: string, style: string, theme: string, status?: string, site?: number }[]} rows
 * @returns {Map<string, { theme: string, name: string }[]>}
 */
export function stylePicturesByStyle(rows) {
  const out = new Map()
  for (const row of rows) {
    if (row.status !== 'accepted' || !THEMES.includes(row.theme)) continue
    const list = out.get(row.style) ?? []
    list.push({ theme: row.theme, name: stylePictureFile(row) })
    out.set(row.style, list)
  }
  for (const list of out.values())
    list.sort((a, b) => THEMES.indexOf(a.theme) - THEMES.indexOf(b.theme))
  return out
}
