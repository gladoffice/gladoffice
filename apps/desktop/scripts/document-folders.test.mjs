// SPDX-License-Identifier: Apache-2.0
// macOS shows the GladOffice document folders as single documents (docs/spec/git-folder.md,
// Opening): electron-builder.json's `mac.extendInfo` goes into the app's Info.plist.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const config = JSON.parse(
  readFileSync(new URL('../electron-builder.json', import.meta.url), 'utf8'),
)

test('macOS declares the four document folders as packages', () => {
  const declared = config.mac.extendInfo.UTExportedTypeDeclarations.map((type) => ({
    extension: type.UTTypeTagSpecification['public.filename-extension'][0],
    package: type.UTTypeConformsTo.includes('com.apple.package'),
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
