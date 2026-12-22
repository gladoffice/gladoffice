// SPDX-License-Identifier: Apache-2.0
// The Tesseract library the desktop app ships (docs/spec/native-compute.md, OCR): Leptonica
// and Tesseract built from pinned source tarballs into one shared library, at build time only.
//   node tesseract.mjs build <target triple> <folder>
// Needs CMake and the platform's C++ compiler (MSVC on Windows, Xcode's clang on macOS).
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const LEPTONICA = {
  version: '1.85.0',
  url: 'https://github.com/DanBloomberg/leptonica/releases/download/1.85.0/leptonica-1.85.0.tar.gz',
  sha256: '3745ae3bf271a6801a2292eead83ac926e3a9bc1bf622e9cd4dd0f3786e17205',
  folder: 'leptonica-1.85.0',
  license: 'leptonica-license.txt',
}
export const TESSERACT = {
  version: '5.5.1',
  url: 'https://github.com/tesseract-ocr/tesseract/archive/refs/tags/5.5.1.tar.gz',
  sha256: 'a7a3f2a7420cb6a6a94d80c24163e183cf1d2f1bed2df3bbc397c81808a57237',
  folder: 'tesseract-5.5.1',
  license: 'LICENSE',
}

// CMake 4 refuses projects that ask for a CMake older than 3.5, as both still do
const COMMON = [
  '-DCMAKE_BUILD_TYPE=Release',
  '-DCMAKE_POLICY_VERSION_MINIMUM=3.5',
  '-DSW_BUILD=OFF',
]

/** CMake options for each library: only what OCR of decoded pixels needs. */
export function cmakeOptions(target, prefix) {
  const platform = []
  if (target.includes('apple')) {
    platform.push(
      `-DCMAKE_OSX_ARCHITECTURES=${target.startsWith('aarch64') ? 'arm64' : 'x86_64'}`,
      '-DCMAKE_OSX_DEPLOYMENT_TARGET=11.0',
    )
  }
  if (target.includes('windows')) {
    // the C++ runtime linked in, so the app needs no Visual C++ redistributable for it
    platform.push(
      '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded',
      '-DCMAKE_POLICY_DEFAULT_CMP0091=NEW',
    )
    if (target.startsWith('aarch64')) platform.push('-A', 'ARM64')
  }
  const at = [`-DCMAKE_INSTALL_PREFIX=${prefix}`, `-DCMAKE_PREFIX_PATH=${prefix}`]
  return {
    leptonica: [
      ...COMMON,
      ...platform,
      ...at,
      // linked into Tesseract's library: one file to ship
      '-DBUILD_SHARED_LIBS=OFF',
      '-DCMAKE_POSITION_INDEPENDENT_CODE=ON',
      '-DBUILD_PROG=OFF',
      // the app hands over decoded pixels: no image codec is ever used
      ...['ZLIB', 'PNG', 'GIF', 'JPEG', 'TIFF', 'WEBP', 'OPENJPEG'].map((c) => `-DENABLE_${c}=OFF`),
    ],
    tesseract: [
      ...COMMON,
      ...platform,
      ...at,
      '-DBUILD_SHARED_LIBS=ON',
      '-DBUILD_TRAINING_TOOLS=OFF',
      '-DBUILD_TESTS=OFF',
      // the page pool runs one engine per page: OpenMP threads inside would oversubscribe
      '-DOPENMP_BUILD=OFF',
      '-DGRAPHICS_DISABLED=ON',
      '-DENABLE_OPENCL=OFF',
      '-DDISABLE_CURL=ON',
      '-DDISABLE_ARCHIVE=ON',
      '-DDISABLE_TIFF=ON',
      '-DINSTALL_CONFIGS=OFF',
    ],
  }
}

/** The staged name, the one src/native/ocr.rs opens. */
export function libraryName(target) {
  if (target.includes('linux')) return 'libtesseract.so.5'
  if (target.includes('apple')) return 'libtesseract.5.dylib'
  if (target.includes('windows')) return 'tesseract.dll'
  throw new Error(`no Tesseract build for ${target}`)
}

/** The built library in the install prefix (its file name differs by platform). */
export function builtLibrary(target, prefix) {
  const [dir, pattern] = target.includes('windows')
    ? ['bin', /^tesseract\d*\.dll$/]
    : target.includes('apple')
      ? ['lib', /^libtesseract\.5\.\d+\.\d+\.dylib$/]
      : ['lib', /^libtesseract\.so\.5\.\d+\.\d+$/]
  const found = readdirSync(join(prefix, dir)).filter((name) => pattern.test(name))
  if (found.length !== 1)
    throw new Error(`expected one Tesseract library in ${dir}, found ${found}`)
  return join(prefix, dir, found[0])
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

// Tesseract stores each text line as an image in memory; with no PNG codec Leptonica warns
// and uses BMP, once per line. Warnings off, errors kept (CFLAGS, so CMake keeps its own flags).
const ENV = { ...process.env, CFLAGS: `${process.env.CFLAGS ?? ''} -DMINIMUM_SEVERITY=5`.trim() }

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env: ENV })
  if (result.status !== 0) throw new Error(`${command} ${args.slice(0, 3).join(' ')}… failed`)
}

/** Downloads, checks, builds and stages the library with both licences into `folder`. */
export async function build(target, folder, { fetchBytes = download, work } = {}) {
  const dir = work ?? join(tmpdir(), `gladoffice-tesseract-${target}`)
  const prefix = join(dir, 'prefix')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(prefix, { recursive: true })
  const options = cmakeOptions(target, prefix)
  const jobs = String(Math.max(2, (await import('node:os')).availableParallelism() - 1))
  // both before the first build: it blocks this process for minutes, so a kept connection the
  // server closes meanwhile would fail the next download
  const sources = await Promise.all(
    Object.entries({ leptonica: LEPTONICA, tesseract: TESSERACT }).map(async ([name, source]) => ({
      name,
      source,
      bytes: await fetchBytes(source.url),
    })),
  )
  for (const { name, source, bytes } of sources) {
    checkHash(bytes, source.sha256, source.url.split('/').pop())
    writeFileSync(join(dir, `${name}.tar.gz`), bytes)
    run('tar', ['-xzf', `${name}.tar.gz`], dir)
    const src = join(dir, source.folder)
    const out = join(dir, `${name}-build`)
    run('cmake', ['-S', src, '-B', out, ...options[name]], dir)
    run(
      'cmake',
      ['--build', out, '--config', 'Release', '--parallel', jobs, '--target', 'install'],
      dir,
    )
  }
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  copyFileSync(builtLibrary(target, prefix), join(folder, libraryName(target)))
  copyFileSync(join(dir, TESSERACT.folder, TESSERACT.license), join(folder, 'tesseract-LICENSE'))
  copyFileSync(join(dir, LEPTONICA.folder, LEPTONICA.license), join(folder, 'leptonica-LICENSE'))
  if (!existsSync(join(folder, libraryName(target)))) throw new Error('nothing staged')
  if (!work) rmSync(dir, { recursive: true, force: true })
  return readdirSync(folder).sort()
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, target, folder] = process.argv.slice(2)
  if (command !== 'build' || !target || !folder) {
    console.error('usage: node tesseract.mjs build <target triple> <folder>')
    process.exit(2)
  }
  const local = process.env.GLADOFFICE_TESSERACT_SOURCES
  // a folder already holding the two pinned tarballs (still checked) builds offline
  const fetchBytes = local
    ? async (url) => readFileSync(join(local, url.split('/').pop()))
    : undefined
  console.log((await build(target, folder, { fetchBytes })).join('\n'))
}
