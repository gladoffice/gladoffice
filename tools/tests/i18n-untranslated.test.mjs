// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeholders, scan } from '../i18n-untranslated.mjs'

test('placeholders reads {name} and i18next {{name}}', () => {
  assert.deepEqual(placeholders('{n} of {total}, {{size}} MB'), ['n', 'size', 'total'])
  assert.deepEqual(placeholders('no placeholders'), [])
})

test('every dictionary has every English key with the same placeholders', () => {
  assert.deepEqual(scan().problems, [])
})
