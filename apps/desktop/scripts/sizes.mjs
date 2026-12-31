// SPDX-License-Identifier: Apache-2.0
// The desktop packages' sizes against their budgets (docs/spec/desktop-electron.md, Sizes and
// memory), measured in electron-builder's output folder before its unpacked app is removed.
// Exits 1 when one is over.
//
//   node scripts/sizes.mjs <electron-builder output dir>
import { existsSync, lstatSync, readdirSync } from 'node:fs'
import { listPackage, statFile } from '@electron/asar'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUNDLES } from '../electron/layout.ts'

const MiB = 1024 * 1024
const MB = 1000 * 1000
/** What the app adds to Electron's resources folder; the rest of the unpacked app is Electron. */
const OWN = ['app.asar', 'app.asar.unpacked', 'onnxruntime', 'tesseract', 'licenses']
const ENGINE = /^gladoffice-engine(\.exe)?$/
// .deb and AppImage: the step-8 build's sizes plus about 5 %, for Electron's own Chromium and
// ONNX Runtime (owner decision, 2026-12-11). The Windows installer: 381.9 MiB measured with the
// office converter plus about 5 % (decision 2026-12-22). The .rpm holds the .deb's files, packed
// with xz too
const PACKAGES = [
  [/\.(deb|rpm)$/, 425 * MiB],
  [/-setup\.exe$/, 401 * MiB],
  [/\.AppImage$/, 490 * MiB],
]

/** A file's or a folder's bytes, links not followed. */
function bytesOf(path) {
  const stat = lstatSync(path)
  if (!stat.isDirectory()) return stat.size
  return readdirSync(path).reduce((sum, name) => sum + bytesOf(join(path, name)), 0)
}

/** The unpacked apps electron-builder leaves: [name, app folder, resources folder]. */
function unpackedApps(dir) {
  return readdirSync(dir)
    .filter((name) => /-unpacked$|^mac/.test(name) && lstatSync(join(dir, name)).isDirectory())
    .flatMap((name) => {
      const bundle = join(dir, name, 'gladoffice.app')
      if (existsSync(bundle)) return [[name, bundle, join(bundle, 'Contents/Resources')]]
      return existsSync(join(dir, name, 'resources'))
        ? [[name, join(dir, name), join(dir, name, 'resources')]]
        : []
    })
}

/** One row per measure: { what, bytes, budget, ok }. */
export function measure(dir) {
  const rows = []
  const row = (what, bytes, budget) => rows.push({ what, bytes, budget, ok: bytes <= budget })
  for (const [name, app, resources] of unpackedApps(dir)) {
    const names = readdirSync(resources)
    const own = names.filter((entry) => OWN.includes(entry) || ENGINE.test(entry))
    const ownBytes = own.reduce((sum, entry) => sum + bytesOf(join(resources, entry)), 0)
    // the step-8 build's 269.2 MiB plus about 5 %, the unpacked form of the package budgets
    // (owner decision, 2026-12-11). Windows: 326.2 MiB measured plus about 5 %, as Electron's
    // own files are larger there (325.4 MiB in its 45.7.0 zip with our languages: a larger
    // binary, dxcompiler.dll, larger locale files; decision 2026-12-22)
    const runtime = name.startsWith('win') ? 342 : 285
    row(`Electron runtime (${name})`, bytesOf(app) - ownBytes, runtime * MiB)
    const native = join(resources, 'app.asar.unpacked/native')
    const addon = existsSync(native) ? bytesOf(native) : 0
    const engine = names.filter((entry) => ENGINE.test(entry))
    row(
      `Addon + gladoffice-engine (${name})`,
      addon + engine.reduce((sum, entry) => sum + bytesOf(join(resources, entry)), 0),
      30 * MB,
    )
  }
  for (const name of readdirSync(dir).sort()) {
    const budget = PACKAGES.find(([pattern]) => pattern.test(name))?.[1]
    if (budget) row(name, bytesOf(join(dir, name)), budget)
  }
  return rows
}

/** out/'s only files in the asar: electron/build.mjs's bundles. */
const BUNDLE_PATHS = new Set(BUNDLES.map((bundle) => `/out/${bundle}`))

/**
 * Files of each unpacked app's asar that should not be there: in out/, anything but the
 * bundles (a development run's addon and engine, 530 MB, once were); anywhere, a file over
 * `limit` (the largest the web build ships is about 21 MB).
 */
export function strayFiles(dir, limit = 60 * MB) {
  return unpackedApps(dir).flatMap(([, , resources]) => {
    const packed = join(resources, 'app.asar')
    if (!existsSync(packed)) return []
    // @electron/asar lists paths with the host's separator
    return listPackage(packed, { isPack: false }).flatMap((listed) => {
      const entry = statFile(packed, listed.slice(1), false)
      const path = listed.replaceAll('\\', '/')
      if (!('size' in entry)) return []
      if (path.startsWith('/out/') && !BUNDLE_PATHS.has(path))
        return [`${path}: not one of the bundles`]
      return entry.size > limit
        ? [`${path}: ${entry.size.toLocaleString('en')} B, over ${limit.toLocaleString('en')} B`]
        : []
    })
  })
}

const show = (bytes) => `${(bytes / MiB).toFixed(1)} MiB (${bytes.toLocaleString('en')} B)`

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir] = process.argv.slice(2)
  if (!dir) {
    console.error('Usage: node scripts/sizes.mjs <electron-builder output dir>')
    process.exit(2)
  }
  const rows = measure(dir)
  for (const { what, bytes, budget, ok } of rows)
    console.log(`${ok ? 'ok  ' : 'OVER'} ${what}: ${show(bytes)}; budget ${show(budget)}`)
  const stray = strayFiles(dir)
  for (const line of stray) console.log(`STRAY app.asar${line}`)
  if (!rows.length || rows.some(({ ok }) => !ok) || stray.length) process.exitCode = 1
}
