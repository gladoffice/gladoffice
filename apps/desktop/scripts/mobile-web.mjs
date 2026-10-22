// SPDX-License-Identifier: Apache-2.0
// The mobile app's web build (docs/spec/mobile.md, Templates, pictures and fonts): the
// templates, their pictures and the fonts load from our own sites, as on gladoffice.com,
// instead of being packed into the app. `tauri.android.conf.json` and
// `tauri.ios.conf.json` run this as their beforeBuildCommand.
//
//   node scripts/mobile-web.mjs           build dist/ for the mobile app
//   node scripts/mobile-web.mjs --config  print the Tauri config with the CSP for the
//                                         sites the environment names (local runs)
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The deployed sites (docs/spec/architecture.md, Templates, Pictures site, Fonts site). */
export const OWN_SITES = Object.freeze({
  templates: 'https://tmpl0.gladoffice.com/',
  images: 'https://img0.gladoffice.com/',
  fonts: 'https://font0.gladoffice.com/',
})

const VARIABLES = {
  templates: 'GLADOFFICE_TEMPLATES_URL',
  images: 'GLADOFFICE_IMAGES_URL',
  fonts: 'GLADOFFICE_FONTS_URL',
}

/** Our own sites, or the ones the environment names (a local run); an empty variable means none. */
export function mobileSites(env) {
  const pick = (key) => env[VARIABLES[key]] ?? OWN_SITES[key]
  return {
    templates: pick('templates'),
    images: pick('images')
      .split(',')
      .map((url) => url.trim())
      .filter(Boolean),
    fonts: pick('fonts'),
  }
}

/** The build's environment: the given one, with our own sites where it names none. */
export function mobileBuildEnv(env) {
  const result = { ...env }
  for (const [key, name] of Object.entries(VARIABLES)) result[name] ??= OWN_SITES[key]
  return result
}

const origin = (url) => new URL(url).origin

/**
 * The desktop's CSP with the sites added: the picture sites (or, without one, the template
 * site) to `img-src`, the font site to `font-src`, all of them to `connect-src`.
 */
export function mobileCsp(csp, sites) {
  const pictures = (sites.images.length ? sites.images : [sites.templates]).map(origin)
  const add = {
    'img-src': pictures,
    'font-src': [origin(sites.fonts)],
    'connect-src': [
      ...new Set([origin(sites.templates), ...sites.images.map(origin), origin(sites.fonts)]),
    ],
  }
  const parts = csp.split(';').map((part) => part.trim())
  for (const name of Object.keys(add))
    if (!parts.some((part) => part.split(/\s+/)[0] === name))
      throw new Error(`The desktop CSP has no ${name}.`)
  return parts
    .map((part) => {
      const [name] = part.split(/\s+/)
      const sources = (add[name] ?? []).filter((source) => !part.split(/\s+/).includes(source))
      return [part, ...sources].join(' ')
    })
    .join('; ')
}

function desktopCsp() {
  const config = new URL('../src-tauri/tauri.conf.json', import.meta.url)
  return JSON.parse(readFileSync(config, 'utf8')).app.security.csp
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--config')) {
    const csp = mobileCsp(desktopCsp(), mobileSites(process.env))
    process.stdout.write(JSON.stringify({ app: { security: { csp } } }))
  } else {
    const repo = fileURLToPath(new URL('../../../', import.meta.url))
    const result = spawnSync('bun', ['run', 'build:web'], {
      cwd: repo,
      stdio: 'inherit',
      env: mobileBuildEnv(process.env),
      shell: process.platform === 'win32',
    })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  }
}
