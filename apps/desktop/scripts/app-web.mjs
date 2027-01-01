// SPDX-License-Identifier: Apache-2.0
// The web build the desktop and mobile apps carry (docs/spec/desktop.md, What the app
// carries; docs/spec/mobile.md, Templates, pictures and fonts): the templates, their
// pictures and the fonts load from our own sites, as on gladoffice.com, instead of being
// packed into the app. The desktop app also carries the office converter, which the build
// takes from GLADOFFICE_CONVERT_DIR. The desktop's packaging runs this with `--desktop`; the
// mobile app's `tauri.conf.json` (apps/mobile/src-tauri) runs it without, as its
// beforeBuildCommand.
//
//   node scripts/app-web.mjs            build dist/ for the mobile app
//   node scripts/app-web.mjs --desktop  build dist/ for the desktop app (with the converter)
//   node scripts/app-web.mjs --config   print the mobile app's Tauri config with the CSP for
//                                       the sites the environment names (local runs)
import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The deployed sites (docs/spec/architecture.md, Templates, Pictures site, Fonts site). */
export const OWN_SITES = Object.freeze({
  templates: 'https://tmpl0.gladoffice.com/',
  images:
    'https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/,https://img3.gladoffice.com/',
  fonts: 'https://font0.gladoffice.com/,https://font1.gladoffice.com/',
  // the web app's own site: the models the apps do not carry, Colorize's and Smart Denoise's,
  // load from its `cutout/<hash>/` (owner decision D4, 2026-12-10; docs/spec/desktop.md)
  models: 'https://gladoffice.com/',
})

/**
 * The apps' CSP before the sites are added (docs/spec/desktop-network.md): the page talks
 * to its own files and the app's IPC; `siteCsp` adds the sites.
 */
export const BASE_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' blob:; img-src 'self' data: blob:; font-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self' ipc: http://ipc.localhost blob:; frame-src 'self' blob: https: gladoffice-content: http://gladoffice-content.localhost; object-src 'none'; base-uri 'none'; form-action 'none'"

const VARIABLES = {
  templates: 'GLADOFFICE_TEMPLATES_URL',
  images: 'GLADOFFICE_IMAGES_URL',
  fonts: 'GLADOFFICE_FONTS_URL',
  models: 'GLADOFFICE_MODELS_URL',
}

/** Our own sites, or the ones the environment names (a local run); an empty variable means none. */
export function appSites(env) {
  const pick = (key) => env[VARIABLES[key]] ?? OWN_SITES[key]
  const list = (key) =>
    pick(key)
      .split(',')
      .map((url) => url.trim())
      .filter(Boolean)
  return {
    templates: pick('templates'),
    images: list('images'),
    fonts: list('fonts'),
    models: pick('models'),
  }
}

/**
 * The build's environment: the given one, with our own sites where it names none. The
 * desktop app must say where the converter package is: an empty GLADOFFICE_CONVERT_DIR
 * builds without it (a quick local build), an unset one is an error, so a release never
 * ships without the converter by accident.
 */
export function appBuildEnv(env, { desktop = false } = {}) {
  // the apps ship their build: never one without the template pictures (docs/spec/architecture.md, Sparse worktrees)
  if (env.GLADOFFICE_SPARSE_BUILD)
    throw new Error(
      'The apps are never built sparse: unset GLADOFFICE_SPARSE_BUILD and build in a full checkout.',
    )
  const result = { ...env }
  for (const [key, name] of Object.entries(VARIABLES)) result[name] ??= OWN_SITES[key]
  if (desktop) {
    const convert = env.GLADOFFICE_CONVERT_DIR
    if (convert === undefined)
      throw new Error(
        'The desktop app carries the office converter: set GLADOFFICE_CONVERT_DIR to the converter package ' +
          '(docs/spec/desktop.md), or to an empty value to build without it.',
      )
    if (convert && !existsSync(join(convert, 'manifest.json')))
      throw new Error(`GLADOFFICE_CONVERT_DIR has no manifest.json: ${convert}`)
  }
  return result
}

const origin = (url) => new URL(url).origin

/**
 * The CSP with the sites added: the picture sites (or, without one, the template site) to
 * `img-src`, the font sites to `font-src`, all of them and the models' site to `connect-src`.
 */
export function siteCsp(csp, sites) {
  const pictures = (sites.images.length ? sites.images : [sites.templates]).map(origin)
  const add = {
    'img-src': pictures,
    'font-src': sites.fonts.map(origin),
    'connect-src': [
      ...new Set([
        origin(sites.templates),
        ...sites.images.map(origin),
        ...sites.fonts.map(origin),
        ...(sites.models ? [origin(sites.models)] : []),
      ]),
    ],
  }
  const parts = csp.split(';').map((part) => part.trim())
  for (const name of Object.keys(add))
    if (!parts.some((part) => part.split(/\s+/)[0] === name))
      throw new Error(`The CSP has no ${name}.`)
  return parts
    .map((part) => {
      const [name] = part.split(/\s+/)
      const sources = (add[name] ?? []).filter((source) => !part.split(/\s+/).includes(source))
      return [part, ...sources].join(' ')
    })
    .join('; ')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--config')) {
    const csp = siteCsp(BASE_CSP, appSites(process.env))
    process.stdout.write(JSON.stringify({ app: { security: { csp } } }))
  } else {
    const repo = fileURLToPath(new URL('../../../', import.meta.url))
    const desktop = process.argv.includes('--desktop')
    const result = spawnSync('bun', ['run', 'build:web'], {
      cwd: repo,
      stdio: 'inherit',
      env: appBuildEnv(process.env, { desktop }),
      shell: process.platform === 'win32',
    })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
    if (desktop && result.status === 0) {
      // imported here: offline-list.mjs imports this module
      const { OFFLINE_LIST, offlineList } = await import('./offline-list.mjs')
      const dist = join(repo, 'dist')
      const list = offlineList({ dist, sites: appSites(process.env) })
      writeFileSync(join(dist, OFFLINE_LIST), JSON.stringify(list))
    }
  }
}
