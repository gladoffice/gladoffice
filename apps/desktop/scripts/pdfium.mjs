// SPDX-License-Identifier: Apache-2.0
// The PDFium library the desktop app ships for page rendering (docs/spec/native-compute.md,
// PDF rendering): bblanchon/pdfium-binaries' release for the build's target, pinned and
// checked, at build time only. pdfium-render 0.9.7's newest API is chromium/8179; the two
// move together.
//   node pdfium.mjs stage <target triple> <folder>
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const BUILD = '8179'
const RELEASE = `https://github.com/bblanchon/pdfium-binaries/releases/download/chromium%2F${BUILD}/`

// SHA-256 as GitHub's release lists it for each asset (2026-12-10)
const RELEASES = {
  'x86_64-unknown-linux-gnu': [
    'pdfium-linux-x64',
    'b4766a6bf2856efbcc6c3cc7d6ae9022bdc6bb36ddc1acdd92d1f1873f773f4b',
  ],
  'aarch64-unknown-linux-gnu': [
    'pdfium-linux-arm64',
    '18bb6d568257b28d14f6c3b8bfb48caf73d4615b319ca4d43b424c2a03431d9f',
  ],
  'aarch64-apple-darwin': [
    'pdfium-mac-arm64',
    '44b7c6f55dd33454d0909728bd0adf6c86a8e141b36f07a6b6f50e228e1dfb46',
  ],
  'x86_64-apple-darwin': [
    'pdfium-mac-x64',
    'b29bbfe37efcad5b443fa3556c0485ec96fc1992d5b19d84df49d48fbed1d0d2',
  ],
  'x86_64-pc-windows-msvc': [
    'pdfium-win-x64',
    '836a77c9053f624839c66010cddea7b675628a36b8831d2330178bb169d241b6',
  ],
  'aarch64-pc-windows-msvc': [
    'pdfium-win-arm64',
    '9c659bf0cd9bdefcbf7ec0e4b1675c2961e0fdfd4ce097b411efd9742832fe06',
  ],
}

/** archive path → staged name; the library's name is the one src/native/pdf_render.rs opens */
export function library(target) {
  if (target.includes('windows')) return ['bin/pdfium.dll', 'pdfium.dll']
  if (target.includes('apple')) return ['lib/libpdfium.dylib', 'libpdfium.dylib']
  return ['lib/libpdfium.so', 'libpdfium.so']
}

/** the archive to fetch for a target: its URL and SHA-256 */
export function plan(target) {
  const pin = RELEASES[target]
  if (!pin) throw new Error(`no PDFium build for ${target}`)
  return { url: `${RELEASE}${pin[0]}.tgz`, sha256: pin[1] }
}

export function checkHash(bytes, sha256, file) {
  const got = createHash('sha256').update(bytes).digest('hex')
  if (got !== sha256) throw new Error(`${file}: SHA-256 ${got}, expected ${sha256}`)
}

const download = async (url) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

/** Fetches the target's archive, checks it against its pin and stages it into `folder`. */
export async function stage(target, folder, fetchBytes = download) {
  const { url, sha256 } = plan(target)
  const bytes = await fetchBytes(url)
  checkHash(bytes, sha256, url.split('/').pop())
  return stageArchive(target, bytes, folder)
}

/**
 * Stages into `folder` (replaced) the library, the packaging's LICENSE and every licence of
 * PDFium and the code built into it (`licenses/`, as `LICENSE-<name>`); answers the names.
 */
export function stageArchive(target, bytes, folder) {
  const work = mkdtempSync(join(tmpdir(), 'gladoffice-pdfium-'))
  try {
    writeFileSync(join(work, 'archive.tgz'), bytes)
    const [from, to] = library(target)
    const run = spawnSync('tar', ['-xzf', 'archive.tgz', from, 'LICENSE', 'licenses'], {
      cwd: work,
      stdio: 'inherit',
    })
    if (run.status !== 0) throw new Error('could not unpack the archive')
    const staged = [
      [to, readFileSync(join(work, from))],
      ['LICENSE', readFileSync(join(work, 'LICENSE'))],
      ...readdirSync(join(work, 'licenses'))
        .sort()
        .map((name) => [`LICENSE-${name}`, readFileSync(join(work, 'licenses', name))]),
    ]
    rmSync(folder, { recursive: true, force: true })
    mkdirSync(folder, { recursive: true })
    for (const [name, data] of staged) writeFileSync(join(folder, name), data)
    return staged.map(([name]) => name)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...args] = process.argv.slice(2)
  // Tauri names the target in its hooks; the folder defaults to the bundle configs' source
  const target = args[0] ?? process.env.TAURI_ENV_TARGET_TRIPLE
  const folder = args[1] ?? new URL('../src-tauri/target/pdfium', import.meta.url).pathname
  if (command === 'stage' && target) {
    stage(target, folder)
      .then((files) => console.log(`staged PDFium in ${folder}:\n${files.join('\n')}`))
      .catch((error) => {
        console.error(error.message)
        process.exitCode = 1
      })
  } else {
    console.error('usage: pdfium.mjs stage [<target triple> [<folder>]]')
    process.exitCode = 2
  }
}
