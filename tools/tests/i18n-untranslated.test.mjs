// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { leftInEnglish, placeholders, scan } from '../i18n-untranslated.mjs'

test('a |context key counts as left in English when its value is the words before the |', () => {
  // the artboard's natural keys: the English value is the key itself, `|context` included
  assert.equal(
    leftInEnglish(
      'Slight depth|canvas fly-through',
      'Slight depth|canvas fly-through',
      'Slight depth',
    ),
    true,
  )
  assert.equal(
    leftInEnglish(
      'Slight depth|canvas fly-through',
      'Slight depth|canvas fly-through',
      'Profondeur légère',
    ),
    false,
  )
  assert.equal(leftInEnglish('Bold|icon weight', 'Bold|icon weight', 'Bold|icon weight'), true)
  // a plain key, a value that only has placeholders and a value that differs stay as before
  assert.equal(leftInEnglish('appOk', 'OK', 'OK'), true)
  assert.equal(leftInEnglish('appOk', 'OK', 'D’accord'), false)
  assert.equal(leftInEnglish('range', '{from} – {to}', '{from} – {to}'), false)
})

test('placeholders reads {name} and i18next {{name}}', () => {
  assert.deepEqual(placeholders('{n} of {total}, {{size}} MB'), ['n', 'size', 'total'])
  assert.deepEqual(placeholders('no placeholders'), [])
  // a plural is its argument, whatever its cases say (one word or several)
  assert.deepEqual(placeholders('Every {n, plural, one {week} other {# weeks}}'), ['n'])
  assert.deepEqual(placeholders('{rule}, {n, plural, =1 {sekali} other {# kali}}'), ['n', 'rule'])
})

test('every dictionary has every English key with the same placeholders', () => {
  assert.deepEqual(scan().problems, [])
})
