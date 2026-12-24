// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { trimToolset } from './package.mjs'
import { verifyAppImage } from './verify-appimage.mjs'

const PT_LOAD = 1
const PT_INTERP = 3

/** The first bytes of a runtime with these program header types. */
function runtime(...types) {
  const bytes = Buffer.alloc(8192)
  bytes.write('\x7fELF\x02\x01\x01\x00AI\x02', 'latin1')
  bytes.writeBigUInt64LE(64n, 32)
  bytes.writeUInt16LE(56, 54)
  bytes.writeUInt16LE(types.length, 56)
  types.forEach((type, index) => bytes.writeUInt32LE(type, 64 + 56 * index))
  return bytes
}

function check(t, bytes) {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-appimage-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'x.AppImage')
  writeFileSync(file, bytes)
  return () => verifyAppImage(file)
}

test('an AppImage with a static runtime passes', (t) => {
  assert.doesNotThrow(check(t, runtime(PT_LOAD, PT_LOAD)))
})

test('an AppImage whose runtime loads system libraries is refused', (t) => {
  assert.throws(check(t, runtime(PT_LOAD, PT_INTERP)), /not static.*libfuse2/)
})

test('a file that is no type 2 AppImage is refused', (t) => {
  assert.throws(check(t, Buffer.from('#!/bin/sh\n')), /no 64-bit ELF/)
  assert.throws(check(t, runtime(PT_LOAD).fill(0, 8, 11)), /not a type 2 AppImage/)
  assert.throws(check(t, runtime()), /program headers/)
})

test('the AppImage is built with the static runtime its notices describe', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const { toolsets } = JSON.parse(read('../electron-builder.json'))
  // another toolset may carry other libraries: update licenses/APPIMAGE-NOTICES.txt with it
  assert.equal(toolsets?.appimage, '1.0.3')
  assert.ok(read('../licenses/APPIMAGE-NOTICES.txt').includes('toolset 1.0.3'))
})

test('the AppImage carries libnotify alone of the toolset libraries, and no GPL-3 one', (t) => {
  if (process.platform === 'win32') return t.skip('the AppImage is built on Linux')
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-toolset-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const [from, to] = [join(dir, 'from'), join(dir, 'to')]
  for (const folder of ['lib/x64', 'linux/x64/lib', 'runtimes'])
    mkdirSync(join(from, folder), { recursive: true })
  for (const name of ['libnotify', 'libindicator3', 'libappindicator3', 'libgconf-2', 'libXss']) {
    writeFileSync(join(from, 'lib/x64', `${name}.so.1.0`), '')
    symlinkSync(`${name}.so.1.0`, join(from, 'lib/x64', `${name}.so.1`))
  }
  // the packing tools' own libraries stay
  writeFileSync(join(from, 'linux/x64/lib/liblzo2.so.2'), '')
  writeFileSync(join(from, 'runtimes/runtime-x64'), '')
  writeFileSync(join(from, 'appimage-tool'), '')
  symlinkSync('appimage-tool', join(from, 'mksquashfs'))
  trimToolset(from, to)
  assert.deepEqual(readdirSync(join(to, 'lib/x64')).sort(), ['libnotify.so.1', 'libnotify.so.1.0'])
  assert.deepEqual(readdirSync(join(to, 'linux/x64/lib')), ['liblzo2.so.2'])
  assert.deepEqual(readdirSync(join(to, 'runtimes')), ['runtime-x64'])
  assert.equal(readlinkSync(join(to, 'mksquashfs')), 'appimage-tool')
  const notices = readFileSync(new URL('../licenses/APPIMAGE-NOTICES.txt', import.meta.url), 'utf8')
  assert.match(notices, /\nlibnotify 0\.7\.7\n/)
  assert.doesNotMatch(notices, /indicator|gconf|libxss|libxtst|GENERAL PUBLIC LICENSE\s+Version 3/i)
})
