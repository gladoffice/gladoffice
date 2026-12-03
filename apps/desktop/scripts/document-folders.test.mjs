// SPDX-License-Identifier: Apache-2.0
// macOS shows the GladOffice document folders as single documents (docs/spec/git-folder.md,
// Opening): Tauri merges src-tauri/Info.plist into the app's own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const plist = readFileSync(
  fileURLToPath(new URL('../src-tauri/Info.plist', import.meta.url)),
  'utf8',
)

test('macOS declares the four document folders as packages', () => {
  const types = [
    ...plist.matchAll(/<dict>\s*<key>UTTypeIdentifier<\/key>([\s\S]*?)<\/dict>\s*<\/dict>/g),
  ].map(([type]) => type)
  const extension = /<key>public\.filename-extension<\/key>\s*<array>\s*<string>([^<]+)</
  const declared = types.map((type) => ({
    extension: extension.exec(type)?.[1],
    package: /<string>com\.apple\.package<\/string>/.test(type),
  }))
  // each format also declares its ZIP form as data (file-associations.test.mjs)
  assert.deepEqual(declared, [
    { extension: 'glad', package: true },
    { extension: 'glad', package: false },
    { extension: 'gladdoc', package: true },
    { extension: 'gladdoc', package: false },
    { extension: 'gladsheet', package: true },
    { extension: 'gladsheet', package: false },
    { extension: 'gladaudio', package: true },
    { extension: 'gladaudio', package: false },
  ])
})
