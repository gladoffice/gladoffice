// SPDX-License-Identifier: Apache-2.0
// The ONNX Runtime library the desktop app ships (docs/spec/native-compute.md, ONNX Runtime):
// Microsoft's release for the build's target, pinned and checked, at build time only.
//   node onnxruntime.mjs stage <target triple> <folder> [--cuda]
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const VERSION = '1.28.3'
const RELEASE = `https://github.com/microsoft/onnxruntime/releases/download/v${VERSION}/`

// SHA-256 as GitHub's release lists it for each asset (checked against the downloads,
// 2026-12-10). The CUDA builds add ONNX Runtime's CUDA provider only; NVIDIA's own
// libraries are never shipped.
const ARCHIVES = {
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
    cpu: [
      'onnxruntime-win-x64',
      '1d6fab48e85f948436af7c8c971d2c145cf224e2c444755dec894f8b0de11a83',
    ],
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

/** what to fetch for a target: the archive's URL, its SHA-256 and the files to keep */
export function plan(target, { cuda = false } = {}) {
  const pins = ARCHIVES[target]
  if (!pins) throw new Error(`no ONNX Runtime release for ${target}`)
  if (cuda && !pins.cuda) throw new Error(`no CUDA build of ONNX Runtime for ${target}`)
  const [name, sha256] = cuda ? pins.cuda : pins.cpu
  const file = `${name}-${VERSION}.${target.includes('windows') ? 'zip' : 'tgz'}`
  return {
    url: RELEASE + file,
    file,
    folder: `${name}-${VERSION}`,
    sha256,
    files: {
      ...libraries(target, cuda),
      LICENSE: 'LICENSE',
      'ThirdPartyNotices.txt': 'ThirdPartyNotices.txt',
    },
  }
}

export function checkHash(bytes, sha256, file) {
  const got = createHash('sha256').update(bytes).digest('hex')
  if (got !== sha256) throw new Error(`${file}: SHA-256 ${got}, expected ${sha256}`)
}

export async function stage(target, folder, options = {}) {
  const job = plan(target, options)
  const response = await fetch(job.url)
  if (!response.ok) throw new Error(`${job.url}: ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  checkHash(bytes, job.sha256, job.file)
  const work = mkdtempSync(join(tmpdir(), 'gladoffice-onnxruntime-'))
  try {
    writeFileSync(join(work, job.file), bytes)
    // tar reads both: GNU tar the tgz, Windows' bsdtar the zip
    const untar = spawnSync('tar', ['-xf', job.file], { cwd: work, stdio: 'inherit' })
    if (untar.status !== 0) throw new Error(`could not unpack ${job.file}`)
    rmSync(folder, { recursive: true, force: true })
    mkdirSync(folder, { recursive: true })
    for (const [from, to] of Object.entries(job.files))
      copyFileSync(join(work, job.folder, from), join(folder, to))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  return Object.values(job.files)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...rest] = process.argv.slice(2)
  const cuda = rest.includes('--cuda')
  const args = rest.filter((arg) => arg !== '--cuda')
  // Tauri names the target in its hooks; the folder defaults to the bundle configs' source
  const target = args[0] ?? process.env.TAURI_ENV_TARGET_TRIPLE
  const folder = args[1] ?? new URL('../src-tauri/target/onnxruntime', import.meta.url).pathname
  if (command === 'stage' && target) {
    stage(target, folder, { cuda })
      .then((files) =>
        console.log(`staged ONNX Runtime ${VERSION} in ${folder}:\n${files.join('\n')}`),
      )
      .catch((error) => {
        console.error(error.message)
        process.exitCode = 1
      })
  } else {
    console.error('usage: onnxruntime.mjs stage [<target triple> [<folder>]] [--cuda]')
    process.exitCode = 2
  }
}
