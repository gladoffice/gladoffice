// SPDX-License-Identifier: Apache-2.0
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = resolve(root, process.argv[2] ?? 'dist')
const report = JSON.parse(readFileSync(resolve(dist, 'gladoffice-build.json'), 'utf8'))
const errors = []
if (report.initialJavaScriptBrotli > 150 * 1024)
  errors.push(`Initial JS is ${report.initialJavaScriptBrotli} bytes Brotli, over 150 KiB.`)
const banned =
  /(?:^|[/\\])(?:ee|electron|electron-updater|electron-vite)(?:[/\\]|$)|[/\\]src[/\\](?:main|preload)[/\\]|__vite-browser-external|node:/
for (const [chunk, modules] of Object.entries(report.modules)) {
  for (const id of modules)
    if (banned.test(id)) errors.push(`${chunk} contains forbidden module ${id}`)
}
for (const initial of report.initialJavaScript) {
  for (const id of report.modules[initial.file] ?? []) {
    if (
      /apps\/(?:docs|sheets|slides|pdf|code)\/src\/|packages\/docs-core\/src\/|node_modules\/(?:react|react-dom|pdfjs-dist|@codemirror)\//.test(
        id,
      )
    )
      errors.push(`Editor dependency entered the initial shell: ${id}`)
  }
}
for (const kind of ['docs', 'sheets', 'slides', 'pdf', 'design', 'code']) {
  if (!report.editors[kind]?.some((file) => file.endsWith('.js')))
    errors.push(`No lazy bundle recorded for ${kind}`)
}
// The design island imports its editor lazily; offline use needs it prefetched too.
if (
  !report.editors.design?.some((file) =>
    (report.modules[file] ?? []).some((id) => id.includes('packages/artboard/src/mount.ts')),
  )
)
  errors.push('The design editor itself is not in the design prefetch list')
for (const file of ['index.html', 'editor.html', 'sw.js', 'editor-preload.json', '_headers'])
  if (!existsSync(resolve(dist, file))) errors.push(`Missing static output ${file}`)
// Every speculative or precached path must exist: a dangling preload entry is a
// wasted 404, and one in the shell precache makes cache.addAll() reject install.
const preload = JSON.parse(readFileSync(resolve(dist, 'editor-preload.json'), 'utf8'))
for (const [kind, files] of Object.entries(preload.editors))
  for (const file of files)
    if (!existsSync(resolve(dist, file))) errors.push(`Preload for ${kind} names missing ${file}`)
const worker = readFileSync(resolve(dist, 'sw.js'), 'utf8')
const shellList = /const SHELL = (\[[^\]]*\])/.exec(worker)
if (!shellList) errors.push('Service worker shell precache list not found')
else
  for (const file of JSON.parse(shellList[1]))
    if (!existsSync(resolve(dist, file))) errors.push(`Shell precache names missing ${file}`)
for (const requirement of [
  'request.method',
  'url.origin',
  'url.search',
  "headers.has('authorization')",
  'ALLOWED.has',
])
  if (!worker.includes(requirement))
    errors.push(`Service worker cache allowlist guard missing: ${requirement}`)
if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else
  console.log(
    `Browser graph clean; ${(report.initialJavaScriptBrotli / 1024).toFixed(1)} KiB Brotli initial JavaScript; every editor lazy; static output complete.`,
  )
