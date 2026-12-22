// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  LEPTONICA,
  TESSERACT,
  build,
  builtLibrary,
  checkHash,
  cmakeOptions,
  libraryName,
} from './tesseract.mjs'

import { LIBRARIES } from './package.mjs'

test('Tesseract and Leptonica come from pinned source tarballs', () => {
  for (const source of [LEPTONICA, TESSERACT]) {
    assert.match(source.url, /^https:\/\/github\.com\/(DanBloomberg|tesseract-ocr)\//)
    assert.ok(source.url.includes(source.version))
    assert.match(source.sha256, /^[0-9a-f]{64}$/)
  }
})

test('the build leaves out codecs, network, OpenMP, OpenCL and training tools', () => {
  for (const target of [
    'x86_64-unknown-linux-gnu',
    'aarch64-apple-darwin',
    'x86_64-pc-windows-msvc',
  ]) {
    const { leptonica, tesseract } = cmakeOptions(target, '/p')
    for (const codec of ['ZLIB', 'PNG', 'GIF', 'JPEG', 'TIFF', 'WEBP', 'OPENJPEG'])
      assert.ok(leptonica.includes(`-DENABLE_${codec}=OFF`), codec)
    assert.ok(leptonica.includes('-DBUILD_SHARED_LIBS=OFF'), 'Leptonica is linked in')
    for (const off of [
      '-DOPENMP_BUILD=OFF',
      '-DENABLE_OPENCL=OFF',
      '-DDISABLE_CURL=ON',
      '-DDISABLE_ARCHIVE=ON',
      '-DBUILD_TRAINING_TOOLS=OFF',
    ])
      assert.ok(tesseract.includes(off), off)
  }
  assert.ok(
    cmakeOptions('aarch64-apple-darwin', '/p').tesseract.includes(
      '-DCMAKE_OSX_ARCHITECTURES=arm64',
    ),
  )
  assert.ok(
    cmakeOptions('x86_64-pc-windows-msvc', '/p').tesseract.includes(
      '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded',
    ),
  )
})

test('each platform stages the file name the app opens', () => {
  assert.equal(libraryName('x86_64-unknown-linux-gnu'), 'libtesseract.so.5')
  assert.equal(libraryName('aarch64-apple-darwin'), 'libtesseract.5.dylib')
  assert.equal(libraryName('x86_64-pc-windows-msvc'), 'tesseract.dll')
  const rust = readFileSync(new URL('../native/core/src/native/ocr.rs', import.meta.url), 'utf8')
  for (const name of ['libtesseract.so.5', 'libtesseract.5.dylib', 'tesseract.dll'])
    assert.ok(rust.includes(`const BUNDLED: &str = "${name}";`), name)
  assert.throws(() => libraryName('wasm32-unknown-unknown'))
})

test('the built library is found in the install prefix', () => {
  const prefix = mkdtempSync(join(tmpdir(), 'tesseract-test-'))
  try {
    mkdirSync(join(prefix, 'lib'))
    mkdirSync(join(prefix, 'bin'))
    writeFileSync(join(prefix, 'lib', 'libtesseract.so.5.5.1'), '')
    writeFileSync(join(prefix, 'bin', 'tesseract55.dll'), '')
    assert.equal(
      builtLibrary('x86_64-unknown-linux-gnu', prefix),
      join(prefix, 'lib', 'libtesseract.so.5.5.1'),
    )
    assert.equal(
      builtLibrary('x86_64-pc-windows-msvc', prefix),
      join(prefix, 'bin', 'tesseract55.dll'),
    )
    assert.throws(() => builtLibrary('aarch64-apple-darwin', prefix))
  } finally {
    rmSync(prefix, { recursive: true, force: true })
  }
})

test('a download whose hash differs is refused', async () => {
  assert.throws(() => checkHash(Buffer.from('x'), LEPTONICA.sha256, 'leptonica'), /SHA-256/)
  const folder = mkdtempSync(join(tmpdir(), 'tesseract-test-'))
  try {
    await assert.rejects(
      build('x86_64-unknown-linux-gnu', join(folder, 'out'), {
        fetchBytes: async () => Buffer.from('not the tarball'),
        work: join(folder, 'work'),
      }),
      /SHA-256/,
    )
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('both tarballs are downloaded before the first build', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'tesseract-test-'))
  const asked = []
  try {
    await assert.rejects(
      build('x86_64-unknown-linux-gnu', join(folder, 'out'), {
        fetchBytes: async (url) => {
          asked.push(url)
          return Buffer.from('not the tarball')
        },
        work: join(folder, 'work'),
      }),
    )
    assert.deepEqual(asked, [LEPTONICA.url, TESSERACT.url])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('the bundles ship the built folder where the app looks for it', () => {
  // scripts/package.mjs copies it into the app's resources, where host::resource_folders looks
  assert.ok(LIBRARIES.includes('tesseract'))
  const workflow = readFileSync(
    new URL('../../../.github/workflows/desktop-release.yml', import.meta.url),
    'utf8',
  )
  assert.ok(
    workflow.indexOf('tesseract.mjs build') > 0 &&
      workflow.indexOf('tesseract.mjs build') < workflow.indexOf('- name: Desktop packages'),
    'built before the packages',
  )
})
