// SPDX-License-Identifier: Apache-2.0
/**
 * The shared chrome drawn once (docs/spec/help-site.md, Build and hosting › Page weight):
 * the main site's page script as one cached file under `/help/_assets/` instead of inline in
 * every page, and the logo's wordmark as one path that the top bar and the footer refer to.
 * Pure; used by the layout (through lib/site.ts) and by scripts/build-help.mjs, which writes
 * the file.
 */
import { createHash } from 'node:crypto'

/** the site's hashed files, Astro's own among them (astro.help.config.mjs `build.assets`) */
export const ASSETS_PATH = '/help/_assets/'

/** a shared file's address: content-hashed, so `/help/_assets/*` stays immutable */
export const cachedFilePath = (name, text, ext) =>
  `${ASSETS_PATH}${name}.${createHash('sha256').update(text).digest('hex').slice(0, 10)}.${ext}`

/** a shared script's address */
export const cachedScriptPath = (name, script) => cachedFilePath(name, script, 'js')

/** the main site's page script's address */
export const chromeScriptPath = (script) => cachedScriptPath('site', script)

/** the conversion maps' own part (lib/convert-map.client.js), on every page with a map */
export const MAP_SCRIPT = 'src/help/lib/convert-map.client.js'
/** the conversion maps' shared choosing, the Batch convert page's too (conversions.md, 10.8) */
export const MAP_CORE = '@gladoffice/ui/convert-map-core'

/**
 * The conversion maps' one script: the shared core with its `export`s dropped, then the
 * site's own part, in one function scope.
 */
export const mapScript = (core, own) => `;(() => {\n${core.replace(/^export /gm, '')}\n${own}})()\n`

const WORD = /<path class="gladoffice-logo-word" transform="([^"]+)" d="([^"]+)"\/>/g
const WORD_ID = 'gl-logo-word'

/**
 * The bar's and the footer's markup with each logo wordmark as a `<use>` of one path, and the
 * hidden `<svg>` that holds that path (empty when the markup has no wordmark). The `<use>`
 * takes the path's class and transform, so the logo's CSS colours it as before.
 */
export function shareLogo(...parts) {
  let d
  const out = parts.map((html) =>
    html.replace(WORD, (_, transform, path) => {
      if (d !== undefined && d !== path) return _
      d = path
      return `<use class="gladoffice-logo-word" transform="${transform}" href="#${WORD_ID}"/>`
    }),
  )
  const defs =
    d === undefined
      ? ''
      : `<svg width="0" height="0" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><path id="${WORD_ID}" d="${d}"/></svg>`
  return { parts: out, defs }
}
