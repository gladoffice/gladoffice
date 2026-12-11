// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { crc32, deflateRawSync } from 'node:zlib'
import { DIRECTML_VERSION, VERSION, checkHash, plan, stageArchives, unzip } from './onnxruntime.mjs'

const read = (name) => JSON.parse(readFileSync(new URL(`../src-tauri/${name}`, import.meta.url)))
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const staged = (archives) => archives.flatMap((archive) => Object.values(archive.files))

/** a small zip like a NuGet package: each entry stored or deflated */
function zip(entries) {
  const locals = []
  const central = []
  let offset = 0
  for (const [name, text, deflate] of entries) {
    const data = Buffer.from(text)
    const body = deflate ? deflateRawSync(data) : data
    const fileName = Buffer.from(name)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(deflate ? 8 : 0, 8)
    head.writeUInt32LE(crc32(data), 14)
    head.writeUInt32LE(body.length, 18)
    head.writeUInt32LE(data.length, 22)
    head.writeUInt16LE(fileName.length, 26)
    locals.push(head, fileName, body)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(deflate ? 8 : 0, 10)
    entry.writeUInt32LE(crc32(data), 16)
    entry.writeUInt32LE(body.length, 20)
    entry.writeUInt32LE(data.length, 24)
    entry.writeUInt16LE(fileName.length, 28)
    entry.writeUInt32LE(offset, 42)
    central.push(entry, fileName)
    offset += head.length + fileName.length + body.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

test('each desktop target stages a pinned ONNX Runtime release from Microsoft', () => {
  for (const target of [
    'x86_64-unknown-linux-gnu',
    'aarch64-unknown-linux-gnu',
    'aarch64-apple-darwin',
    'x86_64-pc-windows-msvc',
    'aarch64-pc-windows-msvc',
  ]) {
    for (const archive of plan(target)) {
      assert.match(
        archive.url,
        /^https:\/\/(github\.com\/microsoft\/onnxruntime\/releases\/download\/|api\.nuget\.org\/v3-flatcontainer\/microsoft\.)/,
      )
      assert.match(archive.sha256, /^[0-9a-f]{64}$/)
    }
    const names = staged(plan(target))
    assert.ok(names.includes('LICENSE') && names.includes('ThirdPartyNotices.txt'), target)
    assert.ok(
      !names.some((name) => /cuda|DirectML\.dll/.test(name)),
      `${target}: no CUDA, no DirectML.dll`,
    )
  }
  assert.throws(() => plan('riscv64gc-unknown-linux-gnu'), /no ONNX Runtime release/)
})

test('the staged names are the ones the app opens', () => {
  assert.ok(staged(plan('x86_64-unknown-linux-gnu')).includes('libonnxruntime.so.1'))
  assert.equal(
    plan('x86_64-unknown-linux-gnu')[0].files[
      `onnxruntime-linux-x64-${VERSION}/lib/libonnxruntime.so.${VERSION}`
    ],
    'libonnxruntime.so.1',
  )
  assert.ok(staged(plan('aarch64-apple-darwin')).includes('libonnxruntime.dylib'))
  assert.ok(staged(plan('x86_64-pc-windows-msvc')).includes('onnxruntime.dll'))
  const rust = readFileSync(new URL('../native/core/src/native/onnx.rs', import.meta.url), 'utf8')
  for (const name of ['libonnxruntime.so.1', 'libonnxruntime.dylib', 'onnxruntime.dll'])
    assert.ok(rust.includes(`"${name}"`), name)
})

test('Windows x64 stages ONNX Runtime with DirectML from NuGet and DirectML.dll only on request', () => {
  const [runtime] = plan('x86_64-pc-windows-msvc')
  assert.match(
    runtime.url,
    new RegExp(`microsoft\\.ml\\.onnxruntime\\.directml\\.${DIRECTML_VERSION}\\.nupkg$`),
  )
  assert.equal(runtime.files['runtimes/win-x64/native/onnxruntime.dll'], 'onnxruntime.dll')
  const redist = plan('x86_64-pc-windows-msvc', { directmlRedist: true })
  assert.equal(redist.length, 2)
  assert.equal(redist[1].files['bin/x64-win/DirectML.dll'], 'DirectML.dll')
  assert.ok(staged(redist).includes('DirectML-LICENSE.txt'), 'its own licence beside it')
  assert.throws(() => plan('x86_64-unknown-linux-gnu', { directmlRedist: true }), /Windows x64/)
  // the CUDA build replaces the DirectML one
  assert.match(plan('x86_64-pc-windows-msvc', { cuda: true })[0].url, /gpu_cuda13/)
})

test('the CUDA build adds only ONNX Runtime CUDA provider, never NVIDIA libraries', () => {
  const archives = plan('x86_64-unknown-linux-gnu', { cuda: true })
  assert.match(archives[0].url, /gpu_cuda13/)
  const names = staged(archives)
  assert.ok(names.includes('libonnxruntime_providers_cuda.so'))
  assert.ok(!names.some((name) => /cudart|cublas|cudnn|tensorrt/.test(name)))
  assert.throws(() => plan('aarch64-apple-darwin', { cuda: true }), /no CUDA build/)
})

test('a download whose hash differs is refused', async () => {
  assert.throws(() => checkHash(Buffer.from('x'), '0'.repeat(64), 'a.tgz'), /a\.tgz: SHA-256/)
  checkHash(
    Buffer.from(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'empty',
  )
  const folder = mkdtempSync(join(tmpdir(), 'ort-stage-'))
  try {
    writeFileSync(join(folder, 'kept'), 'x')
    const bytes = zip([['a.dll', 'A']])
    await assert.rejects(
      stageArchives(
        [{ url: 'https://x/p.nupkg', sha256: '0'.repeat(64), files: { 'a.dll': 'a.dll' } }],
        folder,
        async () => bytes,
      ),
      /p\.nupkg: SHA-256/,
    )
    assert.deepEqual(readdirSync(folder), ['kept'], 'a refused download leaves the folder')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('a NuGet package and a release tarball unpack into the staged folder', async () => {
  const nupkg = zip([
    ['runtimes/win-x64/native/onnxruntime.dll', 'ORT'.repeat(100), true],
    ['LICENSE', 'MIT', false],
    ['runtimes/win-arm64/native/onnxruntime.dll', 'other', false],
  ])
  assert.equal(unzip(nupkg, ['LICENSE']).get('LICENSE').toString(), 'MIT')
  assert.throws(() => unzip(nupkg, ['missing.dll']), /missing in the archive: missing\.dll/)
  assert.throws(() => unzip(Buffer.from('not a zip'), ['a']), /not a zip/)

  const work = mkdtempSync(join(tmpdir(), 'ort-stage-'))
  try {
    mkdirSync(join(work, 'src/ort-1/lib'), { recursive: true })
    writeFileSync(join(work, 'src/ort-1/lib/libonnxruntime.so.1.0'), 'SO')
    const tar = spawnSync('tar', ['-czf', join(work, 'r.tgz'), '-C', join(work, 'src'), 'ort-1'])
    assert.equal(tar.status, 0)
    const tgz = readFileSync(join(work, 'r.tgz'))
    const archives = [
      {
        url: 'https://x/o.nupkg',
        sha256: sha(nupkg),
        files: { 'runtimes/win-x64/native/onnxruntime.dll': 'onnxruntime.dll', LICENSE: 'LICENSE' },
      },
      {
        url: 'https://x/r.tgz',
        sha256: sha(tgz),
        files: { 'ort-1/lib/libonnxruntime.so.1.0': 'libonnxruntime.so.1' },
      },
    ]
    const folder = join(work, 'out')
    const names = await stageArchives(archives, folder, async (url) =>
      url.endsWith('.tgz') ? tgz : nupkg,
    )
    assert.deepEqual(names, ['onnxruntime.dll', 'LICENSE', 'libonnxruntime.so.1'])
    assert.equal(readFileSync(join(folder, 'onnxruntime.dll'), 'utf8'), 'ORT'.repeat(100))
    assert.equal(readFileSync(join(folder, 'libonnxruntime.so.1'), 'utf8'), 'SO')
    assert.deepEqual(readdirSync(folder).sort(), [
      'LICENSE',
      'libonnxruntime.so.1',
      'onnxruntime.dll',
    ])
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('the bundles ship the staged folder where the app looks for it', () => {
  const linux = read('tauri.linux.conf.json').bundle.linux
  for (const format of ['deb', 'appimage'])
    assert.equal(linux[format].files['/usr/lib/gladoffice/onnxruntime'], './target/onnxruntime')
  assert.equal(
    read('tauri.macos.conf.json').bundle.macOS.files['Resources/onnxruntime'],
    './target/onnxruntime',
  )
  assert.equal(
    read('tauri.windows.conf.json').bundle.resources['target/onnxruntime/'],
    'onnxruntime/',
  )
  const workflow = readFileSync(
    new URL('../../../.github/workflows/desktop-release.yml', import.meta.url),
    'utf8',
  )
  assert.ok(
    workflow.indexOf('onnxruntime.mjs stage') > 0 &&
      workflow.indexOf('onnxruntime.mjs stage') < workflow.indexOf('- name: Desktop packages'),
    'staged before the packages',
  )
})
