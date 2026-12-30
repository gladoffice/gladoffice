// SPDX-License-Identifier: Apache-2.0
/**
 * Builds the extension (docs/spec/browser-bridge.md, Extension), with Bun's bundler:
 *
 *   bun scripts/build.ts [--out <dir>] [--dev-origin <origin>]…     (default dist/)
 *
 * into `<out>`: `chrome/` and `firefox/` (the store builds, unpacked),
 * `gladoffice-bridge-chrome-<version>.zip` and `gladoffice-bridge-firefox-<version>.zip`
 * (what goes to the stores), and `dev-chrome/` and `dev-firefox/` (development builds,
 * which also admit the pages of the dev server, the test preview and each `--dev-origin`;
 * never uploaded). Every script is bundled into one plain file: no remote code, no eval,
 * no minification.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { DEV_PAGE_ORIGINS, PAGE_ORIGINS, isDevPageOrigin } from '@gladoffice/bridge-protocol'
import { manifest, ICON_SIZES, type Target } from '../src/manifest'

declare const Bun: {
  build(options: {
    entrypoints: string[]
    target: 'browser'
    format: 'iife'
    minify: boolean
    define: Record<string, string>
  }): Promise<{ success: boolean; logs: unknown[]; outputs: { text(): Promise<string> }[] }>
}

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(app, '../..')
const { version } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')) as {
  version: string
}

/** Chrome's locale folders for the app's languages (docs/spec/i18n.md). */
export const LOCALES = [
  'en',
  'zh_CN',
  'zh_TW',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'pt_BR',
  'pt_PT',
  'it',
  'nl',
  'pl',
  'cs',
  'ru',
  'ar',
  'he',
  'hi',
  'th',
  'vi',
  'id',
  'ms',
]

/** `_locales`: the translated folders, zh_TW generated from zh_CN, pt_PT from pt_BR. */
async function locales(): Promise<Map<string, string>> {
  const dir = join(app, '_locales')
  const out = new Map<string, string>()
  for (const name of readdirSync(dir).sort())
    out.set(name, readFileSync(join(dir, name, 'messages.json'), 'utf8'))
  // Traditional Chinese is never translated: it is generated from Simplified Chinese
  const zhTw = join(root, 'tools/zh-tw.mjs')
  const { convertJson } = (await import(zhTw)) as {
    convertJson(source: string, path: string): string
  }
  out.set('zh_TW', convertJson(out.get('zh_CN')!, 'apps/extension/_locales/zh_CN/messages.json'))
  out.set('pt_PT', out.get('pt_BR')!)
  const keys = Object.keys(JSON.parse(out.get('en')!) as object).join()
  for (const locale of LOCALES) {
    const text = out.get(locale)
    if (!text) throw new Error(`_locales/${locale} is missing`)
    if (Object.keys(JSON.parse(text) as object).join() !== keys)
      throw new Error(`_locales/${locale} does not have the English keys`)
  }
  if (out.size !== LOCALES.length) throw new Error('_locales has an unexpected folder')
  return out
}

const devOrigins = process.argv.flatMap((arg, i) =>
  process.argv[i - 1] === '--dev-origin' ? [arg] : [],
)
for (const origin of devOrigins)
  if (!isDevPageOrigin(origin))
    throw new Error(`--dev-origin ${origin}: only http://localhost or 127.0.0.1 with a port`)

async function bundle(entry: string, dev: boolean): Promise<string> {
  const origins = dev ? [...PAGE_ORIGINS, ...DEV_PAGE_ORIGINS, ...devOrigins] : PAGE_ORIGINS
  const result = await Bun.build({
    entrypoints: [join(app, 'src', entry)],
    target: 'browser',
    format: 'iife',
    minify: false,
    define: { DEV: String(dev), ALLOWED_PAGE_ORIGINS: JSON.stringify(origins) },
  })
  if (!result.success || result.outputs.length !== 1)
    throw new Error(`bundling ${entry} failed: ${JSON.stringify(result.logs)}`)
  return `// SPDX-License-Identifier: Apache-2.0\n${await result.outputs[0]!.text()}`
}

/** Every file of one build, path → contents. */
async function files(target: Target, dev: boolean, messages: Map<string, string>) {
  const out = new Map<string, string | Uint8Array>()
  out.set('manifest.json', `${JSON.stringify(manifest(target, { version, dev }), null, 2)}\n`)
  out.set('background.js', await bundle('main-background.ts', dev))
  out.set('content.js', await bundle('main-content.ts', dev))
  out.set('popup.js', await bundle('popup.ts', dev))
  out.set('options.js', await bundle('options.ts', dev))
  for (const name of ['popup.html', 'popup.css', 'options.html', 'options.css'])
    out.set(name, readFileSync(join(app, 'src', name), 'utf8'))
  for (const size of ICON_SIZES)
    out.set(`icons/icon-${size}.png`, readFileSync(join(app, `icons/icon-${size}.png`)))
  for (const [locale, text] of messages) out.set(`_locales/${locale}/messages.json`, text)
  return out
}

function writeTree(dir: string, tree: Map<string, string | Uint8Array>) {
  rmSync(dir, { recursive: true, force: true })
  for (const [path, data] of tree) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), data)
  }
}

/** A zip with sorted entries and a fixed date, so the same sources give the same bytes. */
function zip(tree: Map<string, string | Uint8Array>): Uint8Array {
  const entries: Zippable = {}
  for (const path of [...tree.keys()].sort()) {
    const data = tree.get(path)!
    entries[path] = [
      typeof data === 'string' ? strToU8(data) : data,
      { mtime: Date.UTC(1980, 0, 2) },
    ]
  }
  return zipSync(entries, { level: 9 })
}

export async function build(out: string) {
  // Bun names each bundled module relative to the working directory: one directory,
  // so that a reviewer gets the same bytes however the script is started
  process.chdir(app)
  const messages = await locales()
  mkdirSync(out, { recursive: true })
  for (const target of ['chrome', 'firefox'] as const) {
    const store = await files(target, false, messages)
    writeTree(join(out, target), store)
    writeFileSync(join(out, `gladoffice-bridge-${target}-${version}.zip`), zip(store))
    writeTree(join(out, `dev-${target}`), await files(target, true, messages))
  }
}

const at = process.argv.indexOf('--out')
const out = resolve(at > 0 ? process.argv[at + 1]! : join(app, 'dist'))
await build(out)
console.log(`extension ${version} built in ${out}`)
