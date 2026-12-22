// SPDX-License-Identifier: Apache-2.0
// Keys of an input method (docs/spec/quality.md, Enter during IME composition).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bareReads, scanned } from '../check-composing.mjs'

test("a read of the event's own composition state is refused", () => {
  for (const line of [
    "if (event.key === 'Enter' && !event.isComposing) send()",
    "if (event.key === 'Enter' && !event.nativeEvent.isComposing) send()",
    "if (event?.['isComposing']) return",
    'const { key, isComposing } = event',
    'if (event.keyCode === 229) return',
  ])
    assert.deepEqual(bareReads(`\n${line}`), [2], line)
})

test('the shared helper, an event made by hand and a comment are fine', () => {
  for (const line of [
    "import { isComposing } from '@gladoffice/ui/composing'",
    'if (isComposing(event)) return',
    "const event = { key: 'Enter', isComposing: false, keyCode: 0 }",
    '  // Safari: event.isComposing is false',
  ])
    assert.deepEqual(bareReads(line), [], line)
})

test('the helper itself, tests and the upstream engines are not read', () => {
  assert.equal(scanned('packages/ui/src/composing.ts'), false)
  assert.equal(scanned('apps/docs/tests/modal-dialog.test.ts'), false)
  assert.equal(scanned('packages/docx-engine/src/a.ts'), false)
  assert.equal(scanned('apps/docs/src/web-svelte/Find.svelte'), true)
})
