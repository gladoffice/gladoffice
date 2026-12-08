// SPDX-License-Identifier: Apache-2.0
// No format stores a saved time (docs/format/README.md, Common metadata): pdf-lib's create()
// stamps CreationDate and ModDate unless told not to.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const root = fileURLToPath(new URL('../..', import.meta.url))

test('every pdf-lib PDF GladOffice writes is created without the export time', () => {
  const found = spawnSync(
    'git',
    [
      'grep',
      '-n',
      'PDFDocument.create()',
      '--',
      'apps',
      'packages',
      ':!**/tests/**',
      ':!*.test.ts',
    ],
    { cwd: root, encoding: 'utf8' },
  ).stdout
  assert.equal(found, '')
})
