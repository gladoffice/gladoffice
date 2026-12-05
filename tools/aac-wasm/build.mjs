// SPDX-License-Identifier: Apache-2.0
/**
 * Builds packages/audio-core/src/encoders/fdk_aac.wasm: the unmodified fdk-aac-free 2.0.3
 * encoder (AAC-LC only; Fedora's tree, which has no HE-AAC) with our C interface
 * (glad_aac.c), compiled by the pinned wasi-sdk, without configure or make
 * (tools/aac-wasm/README.md). The toolchain and the source are downloaded into a cache folder
 * outside the repository and checked against their pinned hashes; nothing is committed but
 * the .wasm.
 *
 *   node tools/aac-wasm/build.mjs [--cache DIR] [--jobs N]
 *
 * The cache defaults to ../tmp/aac-wasm-build next to the checkout (AGENTS.md: temporary job
 * files). One compiler at a time unless --jobs says more.
 */
import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const REPO = resolve(HERE, '../..')
const OUTPUT = join(REPO, 'packages/audio-core/src/encoders/fdk_aac.wasm')

/** wasi-sdk 34 (clang 21), Linux x86-64 */
export const WASI_SDK = {
  name: 'wasi-sdk-34.0-x86_64-linux',
  url: 'https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-34/wasi-sdk-34.0-x86_64-linux.tar.gz',
  sha256: 'b761e3a0721dbae9c09a0059e5fdb2bf917d1b4a8a7b430fb3b5aafb0984b2c4',
}

/** Fedora's fdk-aac-free 2.0.3 (Source0 of the fdk-aac-free package), from Fedora's lookaside cache */
export const FDK_AAC = {
  name: 'fdk-aac-free-2.0.3.tar.gz',
  dir: 'fdk-aac-2.0.3',
  urls: [
    'https://src.fedoraproject.org/repo/pkgs/fdk-aac-free/fdk-aac-free-2.0.3.tar.gz/sha512/d5dcb11d95acd3671fe0d92f5a4954b3f25faf0937d7f94a02bec9d7e556b321f4e3205b91fe40b3475f04ee9f879609c6419a6c699f5d854658c9a6f8b524f1/fdk-aac-free-2.0.3.tar.gz',
    'https://wtaymans.fedorapeople.org/fdk-aac-free-2.0.3.tar.gz',
  ],
  sha512:
    'd5dcb11d95acd3671fe0d92f5a4954b3f25faf0937d7f94a02bec9d7e556b321f4e3205b91fe40b3475f04ee9f879609c6419a6c699f5d854658c9a6f8b524f1',
}

/** the encoder's sources: libAACenc and what it links, nothing of the decoder or SBR */
const SOURCES = [
  'libAACenc/src/*',
  'libMpegTPEnc/src/*',
  'libSYS/src/*',
  'libPCMutils/src/*',
  ...[
    'FDK_bitbuffer',
    'FDK_core',
    'FDK_crc',
    'FDK_tools_rom',
    'FDK_trigFcts',
    'fixpoint_math',
    'mdct',
    'fft',
    'fft_rad2',
    'dct',
    'scale',
    'FDK_lpc',
    'autocorr2nd',
    'FDK_matrixCalloc',
  ].map((name) => `libFDK/src/${name}.cpp`),
]
const INCLUDES = [
  'libAACenc',
  'libMpegTPEnc',
  'libSYS',
  'libFDK',
  'libPCMutils',
  'libAACdec',
  'libSACenc',
  'libSBRenc',
].map((lib) => `${lib}/include`)

function option(name, fallback) {
  const at = process.argv.indexOf(name)
  return at > 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback
}

const digest = (algorithm, path) => createHash(algorithm).update(readFileSync(path)).digest('hex')

async function fetchChecked(urls, path, algorithm, expected) {
  if (existsSync(path) && digest(algorithm, path) === expected) return
  for (const url of urls) {
    const response = await fetch(url)
    if (!response.ok || !response.body) {
      console.warn(`${url}: ${response.status}`)
      continue
    }
    await pipeline(Readable.fromWeb(response.body), createWriteStream(path))
    if (digest(algorithm, path) === expected) return
    rmSync(path)
    console.warn(`${url}: ${algorithm} mismatch`)
  }
  throw new Error(`${path}: no download matched the pinned ${algorithm}`)
}

/**
 * The library stamps its build date and time (`__DATE__`, `__TIME__`) into its version
 * records; clang takes them from SOURCE_DATE_EPOCH instead, set to the release's own date
 * (2025-08-21, README.fedora), so every build gives the same bytes.
 */
const ENV = { ...process.env, SOURCE_DATE_EPOCH: '1755734400' }

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env: ENV })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} failed (${result.status})`)
}

/** runs the commands, at most `jobs` at a time */
async function runAll(commands, jobs) {
  const queue = [...commands]
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [command, ...args] = next
      await new Promise((done, fail) => {
        const child = spawn(command, args, { stdio: 'inherit', env: ENV })
        child.on('error', fail)
        child.on('exit', (code) => (code ? fail(new Error(`${command} failed (${code})`)) : done()))
      })
    }
  }
  await Promise.all(Array.from({ length: jobs }, worker))
}

/** the files a pattern of SOURCES names, in a stable order */
function expand(root, pattern) {
  if (!pattern.endsWith('/*')) return [pattern]
  const dir = pattern.slice(0, -2)
  return readdirSync(join(root, dir))
    .filter((name) => name.endsWith('.cpp'))
    .sort()
    .map((name) => `${dir}/${name}`)
}

async function main() {
  const cache = resolve(option('--cache', join(REPO, '..', 'tmp', 'aac-wasm-build')))
  const jobs = Math.max(1, Number(option('--jobs', '1')) || 1)
  mkdirSync(cache, { recursive: true })

  const sdkArchive = join(cache, `${WASI_SDK.name}.tar.gz`)
  await fetchChecked([WASI_SDK.url], sdkArchive, 'sha256', WASI_SDK.sha256)
  const sdk = join(cache, WASI_SDK.name)
  if (!existsSync(join(sdk, 'bin/clang'))) run('tar', ['-xzf', sdkArchive, '-C', cache])

  const sourceArchive = join(cache, FDK_AAC.name)
  await fetchChecked(FDK_AAC.urls, sourceArchive, 'sha512', FDK_AAC.sha512)
  const source = join(cache, FDK_AAC.dir)
  // a fresh tree each time: the build compiles the release exactly as published
  rmSync(source, { recursive: true, force: true })
  run('tar', ['-xzf', sourceArchive, '-C', cache])

  const objects = join(cache, 'obj')
  rmSync(objects, { recursive: true, force: true })
  mkdirSync(objects, { recursive: true })
  const target = ['--target=wasm32-wasip1', `--sysroot=${join(sdk, 'share/wasi-sysroot')}`]
  const flags = [
    '-Oz',
    '-ffunction-sections',
    '-fdata-sections',
    '-DNDEBUG',
    '-fno-exceptions',
    '-fno-rtti',
    '-Wno-everything',
    // no local folder in the binary
    `-ffile-prefix-map=${cache}=.`,
    `-ffile-prefix-map=${HERE}=.`,
  ]
  const includes = INCLUDES.map((dir) => `-I${join(source, dir)}`)
  const files = SOURCES.flatMap((pattern) => expand(source, pattern))
  const compiled = files.map((file) => join(objects, `${file.replaceAll('/', '_')}.o`))
  await runAll(
    files.map((file, i) => [
      join(sdk, 'bin/clang++'),
      ...target,
      ...flags,
      ...includes,
      '-c',
      join(source, file),
      '-o',
      compiled[i],
    ]),
    jobs,
  )
  const wrapper = join(objects, 'glad_aac.o')
  run(join(sdk, 'bin/clang'), [
    ...target,
    ...flags,
    ...includes,
    '-c',
    join(HERE, 'glad_aac.c'),
    '-o',
    wrapper,
  ])
  const linked = join(cache, 'fdk_aac.wasm')
  run(join(sdk, 'bin/clang++'), [
    ...target,
    ...flags,
    '-mexec-model=reactor',
    '-Wl,--gc-sections',
    '-Wl,--strip-all',
    '-Wl,-z,stack-size=262144',
    '-Wl,--initial-memory=2097152',
    '-Wl,--max-memory=16777216',
    wrapper,
    ...compiled,
    '-o',
    linked,
  ])
  await copyFile(linked, OUTPUT)
  const bytes = readFileSync(OUTPUT)
  console.info(`${OUTPUT}: ${bytes.length} bytes, sha256 ${digest('sha256', OUTPUT)}`)
}

await main()
