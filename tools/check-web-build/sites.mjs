// SPDX-License-Identifier: Apache-2.0
// Static site, host limit, header, Worker, converter, picture and font file checks, split out
// of tools/check-web-build.mjs.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { resolve, relative } from 'node:path'
import { fontSite } from '../../packages/fonts/src/sites.mjs'
import { pictureSite } from '../../packages/templates/scripts/picture-sites.mjs'
import { HOST_FILE_BYTES, HOST_FILES, WORKER_FILES } from './graph.mjs'

/**
 * Errors for a deployed site (`files`: every path and size) over the host's limits: at most
 * `limit` files (an asset site's 20,000 unless given) and 25 MiB a file.
 */
export function hostLimitErrors(site, files, limit = HOST_FILES) {
  const errors = []
  if (files.length > limit)
    errors.push(
      `${site} has ${files.length.toLocaleString('en')} files, over ${limit.toLocaleString('en')}.`,
    )
  for (const file of files)
    if (file.size > HOST_FILE_BYTES) errors.push(`${site}/${file.path} is over 25 MiB.`)
  return errors
}

/** a site at this share of its file limit gets a warning: time to open the next site */
export const NEAR_LIMIT = 0.9

/**
 * Warnings for the sites at 90 % of their file limit or more (`counts`: files per site, as
 * the check prints them; `workers`: the names counted against a Worker's 99,000, every
 * other site against an asset site's 20,000), so the next site (`img<N+1>`, `font<N+1>`) is
 * opened before a deploy fails (docs/spec/architecture.md, Build and hosting).
 * @param {Record<string, number>} counts
 * @param {string[]} workers
 */
export function nearLimitWarnings(counts, workers = []) {
  return Object.entries(counts).flatMap(([site, count]) => {
    const limit = workers.includes(site) ? WORKER_FILES : HOST_FILES
    return count >= NEAR_LIMIT * limit && count <= limit
      ? [
          `${site} has ${count.toLocaleString('en')} files, ${Math.floor((count / limit) * 100)} % of ${limit.toLocaleString('en')}: open the next site for new files.`,
        ]
      : []
  })
}

/**
 * The host's limits for a `_headers` file (`source`; Cloudflare static assets, as Pages):
 * at most 100 rules (a line that starts with `/`) and 2,000 characters a line.
 */
export function headerFileErrors(source, site = 'dist') {
  const lines = source.split(/\r?\n/)
  const errors = []
  const rules = lines.filter((line) => line.startsWith('/')).length
  if (rules > 100) errors.push(`${site}/_headers has ${rules} rules, over 100.`)
  lines.forEach((line, i) => {
    if (line.length > 2_000)
      errors.push(
        `${site}/_headers line ${i + 1} has ${line.length.toLocaleString('en')} characters, over 2,000.`,
      )
  })
  return errors
}

/**
 * A static-assets Worker's folder (`site`: `dist`, `dist-styles`, `dist-help`, `dist-docs`; `files`:
 * every path and size; `headers`: its `_headers`): at most 99,000 files and 25 MiB a file, its
 * `ownSites` folders counted as the sites they deploy to (`siteLimitErrors`), the header
 * file's limits, and no file at an address another Worker's route answers
 * (`misrouted(paths)`, apps/web/config/site-workers.ts).
 */
export function workerSiteErrors(
  site,
  files,
  headers,
  ownSites = [],
  misrouted = /** @type {(paths: string[]) => string[]} */ (() => []),
) {
  const misplaced = misrouted(files.map(({ path }) => path))
  return [
    ...siteLimitErrors(files, ownSites, site),
    ...headerFileErrors(headers, site),
    ...(misplaced.length
      ? [
          `${site} holds ${misplaced.length} files at addresses another Worker's routes answer, e.g. ${misplaced.slice(0, 3).join(', ')}.`,
        ]
      : []),
  ]
}

/** The most a packed converter piece may hold (apps/web/config/convert-files.ts). */
export const CONVERTER_PIECE_BYTES = 20 * 1024 * 1024

/**
 * Errors for the converter in `files` (every path and size of `dist`), whose module
 * lists are `parts` (`convert/<module>/parts.json` path to its contents): each piece a
 * list names must be there and hold at most 20 MiB (docs/spec/architecture.md, Deploying
 * the converter).
 */
export function converterErrors(files, parts, deploy = false) {
  const sizes = new Map(files.map((file) => [file.path, file.size]))
  const errors = []
  if (deploy && !Object.keys(parts).length)
    errors.push('The build has no office converter: set GLADOFFICE_CONVERT_DIR and rebuild')
  for (const [list, { wasm = [], data = [] }] of Object.entries(parts)) {
    const folder = list.slice(0, list.lastIndexOf('/') + 1)
    if (!wasm.length || !data.length) errors.push(`dist/${list} lists no wasm or data pieces`)
    for (const piece of [...wasm, ...data]) {
      const size = sizes.get(folder + piece)
      if (size === undefined) errors.push(`dist/${list} names a missing piece ${piece}`)
      else if (size > CONVERTER_PIECE_BYTES) errors.push(`dist/${folder}${piece} is over 20 MiB`)
    }
  }
  return errors
}

/**
 * The site a file of `dist` deploys to, as `siteLimitErrors` names it (`ownSites` deepest
 * first). Pictures (`templates/img/`) split over their picture sites by name, as the
 * deploy splits them (docs/spec/architecture.md, Pictures site): `img<N>-` names and their
 * thumbnails on site N.
 */
export function siteOfFile(path, deepestFirst, base = 'dist') {
  const folder = deepestFirst.find((own) => path.startsWith(own))
  if (!folder) return { site: base, folder: '' }
  const site = `${base}/${folder.replace(/\/$/, '')}`
  if (folder !== 'templates/img/') return { site, folder }
  return { site: `${site} (img${pictureSite(path.slice(path.lastIndexOf('/') + 1))})`, folder }
}

/**
 * The host's limits for a Worker's folder `base` (`dist`, `dist-styles`; `files`: every path
 * and size). `ownSites` are its folders that a deploy serves from a site of their own
 * (`templates/`, `templates/img/`, `fonts/` in a build without that site; the style site's
 * `styles/thumb/` and `styles/preview/`): each is counted as that site (pictures as their
 * picture sites), a file for the deepest folder it is in, and the folder without them as the
 * Worker, against 99,000 files.
 */
export function siteLimitErrors(files, ownSites, base = 'dist') {
  const deepestFirst = [...ownSites].sort((a, b) => b.length - a.length)
  /** @type {Map<string, { path: string, size: number }[]>} */
  const sites = new Map([[base, []]])
  for (const file of files) {
    const { site, folder } = siteOfFile(file.path, deepestFirst, base)
    if (!sites.has(site)) sites.set(site, [])
    ;/** @type {{ path: string, size: number }[]} */ (sites.get(site)).push({
      ...file,
      path: file.path.slice(folder.length),
    })
  }
  return [...sites].flatMap(([site, list]) =>
    hostLimitErrors(site, list, site === base ? WORKER_FILES : HOST_FILES),
  )
}

/**
 * The style site's folders that a deploy serves from sites of their own: a style site built
 * without `GLADOFFICE_STYLES_THUMBS_URL` or `GLADOFFICE_STYLES_PREVIEWS_URL` keeps its
 * thumbnails and previews there, and the check counts each as the site it stands for
 * (`dist-styles-thumb`, `dist-styles-preview`; docs/spec/styles-site.md, File count).
 */
export const styleSiteOwnFolders = ['styles/thumb/', 'styles/preview/']

/**
 * The template pictures a build must hold (`report`, its `gladoffice-build.json`;
 * `exists(site, path)` for `dist` or a site built beside it): in `dist/templates/img/` or
 * `dist-tmpl/img/`, or the picture sites' folders. A build marked `sparse: true`, made in a
 * worktree without the pictures (GLADOFFICE_SPARSE_BUILD=1; docs/spec/architecture.md,
 * Sparse worktrees), skips these checks and names them in `skipped`; it is never deployed.
 */
export function templatePictureErrors(report, exists) {
  const sparse = report.sparse === true
  const errors = []
  const skipped = []
  const pictureSites = (report.pictureSites ?? []).map((_, n) => (n ? `dist-img${n}` : 'dist-img'))
  if (pictureSites.length) {
    if (sparse)
      skipped.push(`the picture sites ${pictureSites.map((name) => `${name}/`).join(', ')}`)
    else
      for (const name of pictureSites)
        if (!exists(name, '_headers')) errors.push(`Missing picture site ${name}/_headers`)
  } else {
    const [site, path] = report.templateSite ? ['dist-tmpl', 'img'] : ['dist', 'templates/img']
    if (sparse) skipped.push(`the template pictures in ${site}/${path}/`)
    else if (!exists(site, path)) errors.push(`Missing the pictures in ${site}/${path}/`)
  }
  return { errors, skipped }
}

/**
 * Pictures in `site` (`files`: its paths) when picture sites serve them
 * (docs/spec/architecture.md, Pictures site): anything in its `folder` (`img/` of the
 * template site, `templates/img/` of the main site).
 */
export function picturesInSiteErrors(site, files, folder) {
  return files
    .filter(({ path }) => path.startsWith(folder))
    .map(({ path }) => `${site}/${path}: pictures belong on the picture site`)
}

/**
 * Hosted font files in a main site that has a font site: its `fonts/` folder, or a file
 * named after a hosted one (`hosted`: their names), with or without the bundler's hash.
 */
export function fontsInSiteErrors(files, hosted) {
  const errors = []
  for (const { path } of files) {
    const name = path.split('/').pop()
    const unhashed = name.replace(/^([a-f0-9]{16})-[\w-]+(\.woff2)$/, '$1$2')
    if (path.startsWith('fonts/')) errors.push(`dist/${path}: fonts belong on the font site`)
    else if (hosted.has(unhashed)) errors.push(`dist/${path} is a hosted font file`)
  }
  return errors
}

/**
 * Raster pictures a site serves (`files`: its paths) that are not WebP (owner decision,
 * 2026-11-10; docs/spec/architecture.md, Pictures are WebP). Icons and line art are SVG; the
 * exceptions are the app icons, which installers and browsers want as PNG or ICO, the
 * share pictures that link previews read, as JPEG or PNG, and the pixel pictures.
 */
export const RASTER_EXCEPTIONS = [
  // app icons: favicon, apple-touch-icon and the web app manifest's icons
  /^(?:favicon\.ico|apple-touch-icon\.png|icon-(?:192|512|maskable-512)\.png)$/,
  // share pictures (og:image, twitter:image): the app's and each style page's
  /^og-image\.png$/,
  /^(?:styles\/preview\/)?share\/[^/]+\.jpg$/,
  // the picture library's pixel pictures, PNG and APNG at their grid size, in the app's copy
  // and on a picture site (packages/templates/IMAGES.md, 11c; owner decision, 2026-12-04)
  /^(?:templates\/img\/)?img\d+-pixel-[a-z0-9-]+\.png$/,
]
const RASTER = /\.(?:png|jpe?g|gif|bmp|tiff?|avif|heic|ico)$/i

export function rasterFormatErrors(site, files) {
  return files
    .filter(({ path }) => RASTER.test(path) && !RASTER_EXCEPTIONS.some((ok) => ok.test(path)))
    .map(({ path }) => `${site}/${path} is a raster picture that is not WebP`)
}

/**
 * `@font-face` rules of the built stylesheets (`{ path, text }`, paths under dist) that
 * draw from a TrueType or OpenType file: browsers get WOFF2 (docs/spec/quality.md, Budgets).
 */
export function trueTypeFaceErrors(sheets) {
  const errors = []
  for (const { path, text } of sheets)
    for (const [rule] of text.matchAll(/@font-face\s*\{[^}]*\}/g))
      for (const [, , url] of rule.matchAll(/url\((['"]?)([^'")]+)\1\)/g))
        if (/\.(?:ttf|otf)(?:[?#]|$)/i.test(url))
          errors.push(`dist/${path}: @font-face draws from ${url}; serve it as WOFF2`)
  return errors
}

/**
 * Each family's stylesheet and download in a fonts folder `site` (docs/spec/architecture.md,
 * Fonts site, Stylesheets and downloads), `name` in messages: `<slug>/font.css` for every family of its
 * manifest, each file's URL under `base` on the font site (and beside it a
 * `<slug>-<face>.zip` for every face of its `faces.json`, no `<slug>.zip`), or relative
 * without one. With font sites, `manifest` is font site 0's catalogue and `number` the
 * site `site` is: only the families its slug puts there (`fontSite`).
 */
export function fontStylesheetErrors(
  name,
  site,
  base,
  { manifest: catalogue = resolve(site, 'manifest.json'), number = undefined } = {},
) {
  const manifest = JSON.parse(readFileSync(catalogue, 'utf8'))
  const errors = []
  for (const [family, { slug }] of Object.entries(manifest.families)) {
    if (number !== undefined && fontSite(slug) !== number) continue
    const css = resolve(site, slug, 'font.css')
    if (!existsSync(css)) {
      errors.push(`${name}/${slug}/font.css is missing (${family})`)
      continue
    }
    const urls = [...readFileSync(css, 'utf8').matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1])
    if (!urls.length) errors.push(`${name}/${slug}/font.css has no font files`)
    for (const url of urls)
      if (base ? !url.startsWith(`${base}${slug}/`) : /^[a-z]+:|^\//i.test(url)) {
        errors.push(
          `${name}/${slug}/font.css: ${url} is not ${base ? `under ${base}` : 'relative'}`,
        )
        break
      }
    if (!base) continue
    if (existsSync(resolve(site, slug, `${slug}.zip`)))
      errors.push(`${name}/${slug}/${slug}.zip: downloads are per face`)
    const faces = JSON.parse(readFileSync(resolve(site, slug, 'faces.json'), 'utf8')).faces
    for (const key of new Set(faces.map(faceKey)))
      if (!existsSync(resolve(site, slug, `${slug}-${key}.zip`)))
        errors.push(`${name}/${slug}/${slug}-${key}.zip is missing (${family})`)
  }
  return errors
}

/** a face's name in a download, as `faceKey` (packages/fonts/src/face-rule.ts) gives it */
const faceKey = ({ weight: [lo, hi], italic }) =>
  `${lo === hi ? lo : `${lo}-${hi}`}${italic ? '-italic' : ''}`

const URL_OF_MODULE = /new URL\(\s*(["'`])([^"'`$\\]+)\1\s*,\s*import\.meta\.url\s*\)/g

/**
 * Errors for the bundled code's `new URL('<relative>', import.meta.url)` whose file is not in
 * the build: Vite leaves such an address as it is when its source is missing at build time
 * (a git-ignored `generated/` folder not built), and the app gets a 404 at run time
 * (docs/spec/architecture.md, Generated build inputs). Only `assets/`, Vite's output:
 * libraries copied as they are elsewhere keep addresses of files they may never load.
 */
/** The file `gladoffice pdf apply` downloads from the site (packages/cli/src/rare-han-pin.ts) is at its address. */
export const cliDownloadErrors = (dist, path) =>
  existsSync(resolve(dist, path))
    ? []
    : [
        `dist/${path} is missing: the command line downloads the font for rare Chinese characters there. Put the built file's name in packages/cli/src/rare-han-pin.ts, and its SHA-256 when the font changed.`,
      ]

export function unbundledUrlErrors(dist, files) {
  const errors = []
  for (const { path } of files) {
    if (!path.startsWith('assets/') || !/\.m?js$/.test(path)) continue
    for (const [, , address] of readFileSync(resolve(dist, path), 'utf8').matchAll(URL_OF_MODULE)) {
      if (/^([a-z][a-z\d+.-]*:|\/|#)/i.test(address)) continue
      if (!existsSync(resolve(dist, path, '..', address.split(/[?#]/)[0])))
        errors.push(
          `${path} loads ${address}, which is not in the build: its source was missing at build time; run \`bun run build:wasm\` (or the generator of that file) and rebuild.`,
        )
    }
  }
  return errors
}

export function siteFiles(root) {
  const walk = (directory) =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? walk(resolve(directory, entry.name)) : [resolve(directory, entry.name)],
    )
  return walk(root).map((path) => ({
    path: relative(root, path).replaceAll('\\', '/'),
    size: statSync(path).size,
  }))
}
