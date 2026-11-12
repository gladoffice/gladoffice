// SPDX-License-Identifier: Apache-2.0
// Packages built LibreOffice modules for the web build (docs/HANDOVER.md §3.6): each
// module's wasm in parts under Cloudflare Pages' 25 MiB file limit (named by content, so
// they cache forever), its trimmed data file, the converter page and its convert script,
// LibreOffice's licence files with where its source is (MPL-2.0: the commit
// built and our patches), and convert/manifest.json listing the modules.
//
// usage: node package.mjs <out>/convert source=<LibreOffice checkout> writer=<instdir>[:<trimmed
// dir>] impress=… calc=…
// The web build copies <out>/convert into dist when GLADOFFICE_CONVERT_DIR points at it.
// Each module lands in convert/<module>.<content hash>/; the manifest names those folders
// and keeps the modules this run does not package. Re-running is safe.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PART = 24 * 1024 * 1024
const MODULES = ['writer', 'impress', 'calc']
// the open-only formats (docs/spec/viewers.md, More formats) and the import filter each
// needs in its module's wasm; manifest.json lists a format in `reads` only when it is there
const OPEN_ONLY = {
  pages: ['writer', 'PagesImportFilter'],
  numbers: ['calc', 'NumbersImportFilter'],
  key: ['impress', 'KeynoteImportFilter'],
  vsdx: ['impress', 'VisioImportFilter'],
  vsd: ['impress', 'VisioImportFilter'],
  pub: ['impress', 'MSPUBImportFilter'],
}
const here = fileURLToPath(new URL('./runtime/', import.meta.url))
const patches = fileURLToPath(new URL('./patches/', import.meta.url))

const [out, ...args] = process.argv.slice(2)
const checkout = args.find((a) => a.startsWith('source='))?.slice('source='.length)
const specs = args.filter((a) => !a.startsWith('source='))
if (!out || !specs.length || !checkout) {
  console.error(
    'usage: node package.mjs <out>/convert source=<checkout> writer=<instdir>[:<trimmed>] …',
  )
  process.exit(1)
}
const commit = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim()
const source = `LibreOffice, built for WebAssembly by GladOffice, is licensed under the Mozilla Public
License 2.0 (LICENSE, NOTICE and CREDITS.fodt in this folder name its parts and theirs).

Source code: LibreOffice core at commit ${commit}
  https://git.libreoffice.org/core/+/${commit}
with the patches in this folder (patches/*.patch) applied, built by tools/lo-wasm in the
GladOffice repository (--disable-gui --with-wasm-module=<module>).
`

// modules packaged earlier stay listed
const manifestPath = join(out, 'manifest.json')
const manifest = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8'))
  : { modules: {} }
manifest.modules ??= {}
// every argument is checked before anything in <out> changes
const modules = specs.map((spec) => {
  const [name, paths = ''] = spec.split('=')
  const [instdir, trimmed] = paths.split(':')
  if (!MODULES.includes(name)) throw new Error(`unknown module ${name}`)
  if (!existsSync(join(instdir, 'program', 'soffice.wasm')))
    throw new Error(`${name}: no program/soffice.wasm in ${instdir}`)
  if (!readFileSync(join(instdir, 'program', 'soffice.js'), 'utf8').includes('gladoffice_convert'))
    throw new Error(`${name}: rebuild with tools/lo-wasm/relink.sh before packaging`)
  return { name, instdir, trimmed }
})
for (const { name, instdir, trimmed } of modules) {
  // the directory carries a hash of everything in it: a page never mixes two versions
  const staging = join(out, `.${name}`)
  // a run that stopped half-way leaves its staging folder: start it afresh
  rmSync(staging, { recursive: true, force: true })
  mkdirSync(staging, { recursive: true })
  try {
    packageModule(name, instdir, trimmed, staging)
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

/** Fills `staging`, then moves it into place and lists it before an older build goes. */
function packageModule(name, instdir, trimmed, staging) {
  const program = join(instdir, 'program')
  // the wasm in parts, each named by its content
  const wasm = readFileSync(join(program, 'soffice.wasm'))
  const parts = []
  for (let at = 0, i = 0; at < wasm.length; at += PART, i++) {
    const part = wasm.subarray(at, at + PART)
    const hash = createHash('sha256').update(part).digest('hex').slice(0, 12)
    const file = `soffice.${i}.${hash}.wasm`
    writeFileSync(join(staging, file), part)
    parts.push(file)
  }
  writeFileSync(
    join(staging, 'parts.json'),
    `${JSON.stringify({ wasm: parts, bytes: wasm.length })}\n`,
  )

  // glue, data (trimmed when given), the converter page and its scripts
  copyFileSync(join(program, 'soffice.js'), join(staging, 'soffice.js'))
  const data = trimmed && existsSync(join(trimmed, 'soffice.data')) ? trimmed : program
  for (const file of ['soffice.data', 'soffice.data.js.metadata'])
    copyFileSync(join(data, file), join(staging, file))
  if (statSync(join(staging, 'soffice.data')).size > 25 * 1024 * 1024)
    throw new Error(`${name}: soffice.data is over 25 MiB; trim it (trim-data.mjs)`)
  for (const file of ['runner.html', 'runner.js', 'convert.js'])
    copyFileSync(join(here, file), join(staging, file))
  // LibreOffice's licence travels with it (MPL-2.0 and the third-party notices)
  for (const file of ['LICENSE', 'LICENSE.html', 'NOTICE', 'CREDITS.fodt'])
    if (existsSync(join(instdir, file))) copyFileSync(join(instdir, file), join(staging, file))
  writeFileSync(join(staging, 'SOURCE.txt'), source)
  mkdirSync(join(staging, 'patches'), { recursive: true })
  for (const file of readdirSync(patches))
    copyFileSync(join(patches, file), join(staging, 'patches', file))

  const version = createHash('sha256')
  for (const file of readdirSync(staging, { recursive: true }).sort()) {
    const path = join(staging, file)
    version.update(file)
    if (!statSync(path).isDirectory()) version.update(readFileSync(path))
  }
  const final = `${name}.${version.digest('hex').slice(0, 12)}`
  // the same hash is the same content: an earlier run's folder can stay
  if (!existsSync(join(out, final))) renameSync(staging, join(out, final))
  // the manifest names the new folder before the old one goes, so it never points at
  // a missing folder, whichever module fails later
  manifest.modules[name] = `convert/${final}/`
  manifest.reads = reads()
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  // an older build of this module is no longer listed: it would only add to the site
  for (const old of readdirSync(out))
    if (old.startsWith(`${name}.`) && old !== final)
      rmSync(join(out, old), { recursive: true, force: true })
  console.log(`${final}: ${parts.length} wasm parts, ${(wasm.length / 1048576).toFixed(1)} MiB`)
}

/** The open-only formats whose import filter the listed modules' wasm holds. */
function reads() {
  const found = {}
  return Object.entries(OPEN_ONLY)
    .filter(([, [module, filter]]) => {
      const listed = manifest.modules[module]
      if (!listed) return false
      const folder = join(out, '..', listed)
      const { wasm } = JSON.parse(readFileSync(join(folder, 'parts.json'), 'utf8'))
      return (found[`${module} ${filter}`] ??= wasm.some((part) =>
        readFileSync(join(folder, part)).includes(filter),
      ))
    })
    .map(([format]) => format)
}
