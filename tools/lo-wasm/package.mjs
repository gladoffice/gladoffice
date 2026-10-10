// SPDX-License-Identifier: Apache-2.0
// Packages built LibreOffice modules for the web build (docs/HANDOVER.md §4.13): each
// module's wasm in parts under Cloudflare Pages' 25 MiB file limit (named by content, so
// they cache forever), its trimmed data file, the converter page and one convert script per
// target format, LibreOffice's licence files with where its source is (MPL-2.0: the commit
// built and our patches), and convert/manifest.json listing the modules.
//
// usage: node package.mjs <out>/convert source=<LibreOffice checkout> writer=<instdir>[:<trimmed
// dir>] impress=… calc=…
// The web build copies <out>/convert into dist when GLADOFFICE_CONVERT_DIR points at it.
// Each module lands in convert/<module>.<content hash>/; the manifest names those folders.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

const PART = 24 * 1024 * 1024
const FORMATS = {
  writer: { docx: 'MS Word 2007 XML', doc: 'MS Word 97', odt: 'writer8', rtf: 'Rich Text Format' },
  impress: { pptx: 'Impress MS PowerPoint 2007 XML', ppt: 'MS PowerPoint 97', odp: 'impress8' },
  calc: { xlsx: 'Calc MS Excel 2007 XML', xls: 'MS Excel 97', ods: 'calc8' },
}
const here = new URL('./runtime/', import.meta.url).pathname
const patches = new URL('./patches/', import.meta.url).pathname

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

const manifest = { modules: {} }
for (const spec of specs) {
  const [name, paths] = spec.split('=')
  const [instdir, trimmed] = paths.split(':')
  if (!FORMATS[name]) throw new Error(`unknown module ${name}`)
  const program = join(instdir, 'program')
  // the directory carries a hash of everything in it: a page never mixes two versions
  const staging = join(out, `.${name}`)
  mkdirSync(staging, { recursive: true })
  const dir = staging

  // the wasm in parts, each named by its content
  const wasm = readFileSync(join(program, 'soffice.wasm'))
  const parts = []
  for (let at = 0, i = 0; at < wasm.length; at += PART, i++) {
    const part = wasm.subarray(at, at + PART)
    const hash = createHash('sha256').update(part).digest('hex').slice(0, 12)
    const file = `soffice.${i}.${hash}.wasm`
    writeFileSync(join(dir, file), part)
    parts.push(file)
  }
  writeFileSync(join(dir, 'parts.json'), `${JSON.stringify({ wasm: parts, bytes: wasm.length })}\n`)

  // glue, data (trimmed when given), the converter page and its scripts
  copyFileSync(join(program, 'soffice.js'), join(dir, 'soffice.js'))
  const data = trimmed && existsSync(join(trimmed, 'soffice.data')) ? trimmed : program
  for (const file of ['soffice.data', 'soffice.data.js.metadata'])
    copyFileSync(join(data, file), join(dir, file))
  if (statSize(join(dir, 'soffice.data')) > 25 * 1024 * 1024)
    throw new Error(`${name}: soffice.data is over 25 MiB; trim it (trim-data.mjs)`)
  for (const file of ['runner.html', 'runner.js']) copyFileSync(join(here, file), join(dir, file))
  const template = readFileSync(join(here, 'convert.template.js'), 'utf8')
  for (const [ext, filter] of Object.entries(FORMATS[name]))
    writeFileSync(
      join(dir, `convert-${ext}.js`),
      template.replaceAll('__EXT__', ext).replaceAll('__FILTER__', filter),
    )
  // LibreOffice's licence travels with it (MPL-2.0 and the third-party notices)
  for (const file of ['LICENSE', 'LICENSE.html', 'NOTICE', 'CREDITS.fodt'])
    if (existsSync(join(instdir, file))) copyFileSync(join(instdir, file), join(dir, file))
  writeFileSync(join(dir, 'SOURCE.txt'), source)
  mkdirSync(join(dir, 'patches'))
  for (const file of readdirSync(patches))
    copyFileSync(join(patches, file), join(dir, 'patches', file))

  const version = createHash('sha256')
  for (const file of readdirSync(staging, { recursive: true }).sort()) {
    const path = join(staging, file)
    version.update(file)
    if (!statSync(path).isDirectory()) version.update(readFileSync(path))
  }
  const final = `${name}.${version.digest('hex').slice(0, 12)}`
  renameSync(staging, join(out, final))
  manifest.modules[name] = `convert/${final}/`
  console.log(`${final}: ${parts.length} wasm parts, ${(wasm.length / 1048576).toFixed(1)} MiB`)
}
writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

function statSize(path) {
  return statSync(path).size
}
