// SPDX-License-Identifier: Apache-2.0
// The ONNX Runtime library the desktop app ships (docs/spec/native-compute.md, ONNX Runtime):
// Microsoft's release for the build's target, pinned and checked, at build time only.
//   node onnxruntime.mjs stage <target triple> <folder> [--cuda] [--directml-redist]
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { inflateRawSync } from 'node:zlib'

export const VERSION = '1.28.3'
const RELEASE = `https://github.com/microsoft/onnxruntime/releases/download/v${VERSION}/`
// Microsoft publishes ONNX Runtime's DirectML build only on NuGet, and only up to 1.24
export const DIRECTML_VERSION = '1.24.4'
const NUGET = 'https://api.nuget.org/v3-flatcontainer/'

// SHA-256 as GitHub's release lists it for each asset, and of the NuGet packages as
// downloaded (2026-12-10). The CUDA builds add ONNX Runtime's CUDA provider only; NVIDIA's
// own libraries are never shipped.
const RELEASES = {
  'x86_64-unknown-linux-gnu': {
    cpu: [
      'onnxruntime-linux-x64',
      'db14e4863bd37893fc59729d986ab2a0d043d10b7d44da1913c4982b7e3d009c',
    ],
    cuda: [
      'onnxruntime-linux-x64-gpu_cuda13',
      '33e91f819324449bede2d1e853c8d46bb6253fa8890bac98ae676f041c8f73a6',
    ],
  },
  'aarch64-unknown-linux-gnu': {
    cpu: [
      'onnxruntime-linux-aarch64',
      '6c6b1ae96d7b0be9f555092857c6a4f2b0b5587a5298d732d9e52e8253038ce7',
    ],
  },
  'aarch64-apple-darwin': {
    cpu: [
      'onnxruntime-osx-arm64',
      'c436bd9f47dbce6f6311ccc21de97f829b3c862c09d24aa321958cb72f0a1d32',
    ],
  },
  'x86_64-pc-windows-msvc': {
    cuda: [
      'onnxruntime-win-x64-gpu_cuda13',
      'a7216e498c14fb4783a42667ffddcf1590ae262429307ed0dc5889d9c365584e',
    ],
  },
  'aarch64-pc-windows-msvc': {
    cpu: [
      'onnxruntime-win-arm64',
      '76d5e5a23fb7fdbc2ca0c3214bad1b58b2a41016c7052e74e60ed8004bea71b1',
    ],
  },
}

const NOTICES = { LICENSE: 'LICENSE', 'ThirdPartyNotices.txt': 'ThirdPartyNotices.txt' }

// ONNX Runtime with its DirectML provider (MIT), the Windows x64 default
const ORT_DIRECTML = {
  url: `${NUGET}microsoft.ml.onnxruntime.directml/${DIRECTML_VERSION}/microsoft.ml.onnxruntime.directml.${DIRECTML_VERSION}.nupkg`,
  sha256: '57e9f11b73437bef7a309496135d4c1f96b1a8e9ddba60013fa27bfc1d788681',
  files: {
    'runtimes/win-x64/native/onnxruntime.dll': 'onnxruntime.dll',
    'runtimes/win-x64/native/onnxruntime_providers_shared.dll': 'onnxruntime_providers_shared.dll',
    ...NOTICES,
  },
}

// DirectML.dll itself, under Microsoft's DirectML licence terms (not MIT): only with
// --directml-redist, until the owner decides (native-compute.md, Packaging). Without it the
// provider uses Windows' own DirectML.dll where that one is new enough.
const DIRECTML_REDIST = {
  url: `${NUGET}microsoft.ai.directml/1.15.4/microsoft.ai.directml.1.15.4.nupkg`,
  sha256: '4e7cb7ddce8cf837a7a75dc029209b520ca0101470fcdf275c1f49736a3615b9',
  files: {
    'bin/x64-win/DirectML.dll': 'DirectML.dll',
    'LICENSE.txt': 'DirectML-LICENSE.txt',
    'ThirdPartyNotices.txt': 'DirectML-ThirdPartyNotices.txt',
  },
}

// archive path → staged name; the staged names are the ones src/native/onnx.rs opens,
// as plain files (no links, which some package formats do not keep)
function libraries(target, cuda) {
  if (target.includes('linux'))
    return {
      [`lib/libonnxruntime.so.${VERSION}`]: 'libonnxruntime.so.1',
      'lib/libonnxruntime_providers_shared.so': 'libonnxruntime_providers_shared.so',
      ...(cuda && { 'lib/libonnxruntime_providers_cuda.so': 'libonnxruntime_providers_cuda.so' }),
    }
  if (target.includes('apple'))
    return { [`lib/libonnxruntime.${VERSION}.dylib`]: 'libonnxruntime.dylib' }
  return {
    'lib/onnxruntime.dll': 'onnxruntime.dll',
    'lib/onnxruntime_providers_shared.dll': 'onnxruntime_providers_shared.dll',
    ...(cuda && { 'lib/onnxruntime_providers_cuda.dll': 'onnxruntime_providers_cuda.dll' }),
  }
}

/** the archives to fetch for a target: each one's URL, SHA-256 and files to keep */
export function plan(target, { cuda = false, directmlRedist = false } = {}) {
  if (target === 'x86_64-pc-windows-msvc' && !cuda)
    return directmlRedist ? [ORT_DIRECTML, DIRECTML_REDIST] : [ORT_DIRECTML]
  if (directmlRedist) throw new Error(`DirectML is for the Windows x64 build without --cuda`)
  const pins = RELEASES[target]
  if (!pins) throw new Error(`no ONNX Runtime release for ${target}`)
  if (cuda && !pins.cuda) throw new Error(`no CUDA build of ONNX Runtime for ${target}`)
  const [name, sha256] = cuda ? pins.cuda : pins.cpu
  const file = `${name}-${VERSION}.${target.includes('windows') ? 'zip' : 'tgz'}`
  const files = { ...libraries(target, cuda), ...NOTICES }
  return [
    {
      url: RELEASE + file,
      sha256,
      files: Object.fromEntries(
        Object.entries(files).map(([from, to]) => [`${name}-${VERSION}/${from}`, to]),
      ),
    },
  ]
}

export function checkHash(bytes, sha256, file) {
  const got = createHash('sha256').update(bytes).digest('hex')
  if (got !== sha256) throw new Error(`${file}: SHA-256 ${got}, expected ${sha256}`)
}

/** the named entries of a zip (a NuGet package is one), read from its central directory */
export function unzip(bytes, names) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0) throw new Error('not a zip file')
  const count = bytes.readUInt16LE(end + 10)
  let at = bytes.readUInt32LE(end + 16)
  const found = new Map()
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('a broken zip directory')
    const method = bytes.readUInt16LE(at + 10)
    const size = bytes.readUInt32LE(at + 20)
    const nameLength = bytes.readUInt16LE(at + 28)
    const extra = bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32)
    const local = bytes.readUInt32LE(at + 42)
    const name = bytes.toString('utf8', at + 46, at + 46 + nameLength)
    at += 46 + nameLength + extra
    if (!names.includes(name)) continue
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28)
    const data = bytes.subarray(start, start + size)
    if (method === 0) found.set(name, data)
    else if (method === 8) found.set(name, inflateRawSync(data))
    else throw new Error(`${name}: zip method ${method}`)
  }
  const missing = names.filter((name) => !found.has(name))
  if (missing.length) throw new Error(`missing in the archive: ${missing.join(', ')}`)
  return found
}

function untar(bytes, names) {
  const work = mkdtempSync(join(tmpdir(), 'gladoffice-onnxruntime-'))
  try {
    writeFileSync(join(work, 'archive.tgz'), bytes)
    const run = spawnSync('tar', ['-xzf', 'archive.tgz', ...names], { cwd: work, stdio: 'inherit' })
    if (run.status !== 0) throw new Error('could not unpack the archive')
    return new Map(names.map((name) => [name, readFileSync(join(work, name))]))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const download = async (url) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

/** fetches, checks and unpacks `archives` into `folder` (replaced); answers the staged names */
export async function stageArchives(archives, folder, fetchBytes = download) {
  const staged = []
  for (const archive of archives) {
    const bytes = await fetchBytes(archive.url)
    checkHash(bytes, archive.sha256, archive.url.split('/').pop())
    const names = Object.keys(archive.files)
    const entries = archive.url.endsWith('.tgz') ? untar(bytes, names) : unzip(bytes, names)
    staged.push(...names.map((name) => [archive.files[name], entries.get(name)]))
  }
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  for (const [name, bytes] of staged) writeFileSync(join(folder, name), bytes)
  return staged.map(([name]) => name)
}

export const stage = (target, folder, options = {}) => stageArchives(plan(target, options), folder)

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...rest] = process.argv.slice(2)
  const options = {
    cuda: rest.includes('--cuda'),
    directmlRedist: rest.includes('--directml-redist'),
  }
  const args = rest.filter((arg) => !arg.startsWith('--'))
  // Tauri names the target in its hooks; the folder defaults to the bundle configs' source
  const target = args[0] ?? process.env.TAURI_ENV_TARGET_TRIPLE
  const folder = args[1] ?? new URL('../src-tauri/target/onnxruntime', import.meta.url).pathname
  if (command === 'stage' && target) {
    stage(target, folder, options)
      .then((files) => console.log(`staged ONNX Runtime in ${folder}:\n${files.join('\n')}`))
      .catch((error) => {
        console.error(error.message)
        process.exitCode = 1
      })
  } else {
    console.error(
      'usage: onnxruntime.mjs stage [<target triple> [<folder>]] [--cuda] [--directml-redist]',
    )
    process.exitCode = 2
  }
}
