// SPDX-License-Identifier: Apache-2.0
// Native controls (docs/spec/shell.md, UI consistency: Selects are our own; Dates are a shared
// field; Colours are the shared picker; No browser dialogs): the refusal scan and its list of
// files still to convert, which only shrinks.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { check, findings } from '../check-native-controls.mjs'

const kinds = (file, text) => findings(file, text).map((f) => f.kind)
const run = (files, pending = {}) => check(Object.keys(files), (f) => files[f], pending)

test('a native select, date input or colour input fails', () => {
  assert.deepEqual(kinds('a.svelte', '<select bind:value={v}><option>A</option></select>'), [
    'select',
  ])
  for (const type of ['date', 'time', 'datetime-local', 'month', 'week'])
    assert.deepEqual(kinds('a.svelte', `<input type="${type}" bind:value={when} />`), ['date'])
  assert.deepEqual(kinds('a.svelte', '<input\n  type="color"\n  value={c} />'), ['color'])
  assert.deepEqual(kinds('a.svelte', '<input type="text" /><input type="number" /><Select />'), [])
  // an HTML comment may name the element it replaces
  assert.deepEqual(kinds('a.svelte', '<!-- the drop-in for a native <select> -->'), [])
})

test('a browser dialog fails, our own confirm function does not', () => {
  assert.deepEqual(kinds('a.ts', 'if (error) alert(t(key))'), ['dialog'])
  assert.deepEqual(kinds('a.ts', 'return window.confirm(t("sure"))'), ['dialog'])
  assert.deepEqual(kinds('a.ts', 'globalThis.prompt("name")'), ['dialog'])
  assert.deepEqual(kinds('a.ts', 'if (!(await confirm(notice))) return'), [])
  assert.deepEqual(kinds('a.ts', 'dialogs: { alert(message: string): Promise<void> }'), [])
  assert.deepEqual(kinds('a.ts', '// never alert(…) the user'), [])
})

test('a pending file may keep its control; the list only shrinks', () => {
  const files = { 'a.svelte': '<select></select>', 'b.svelte': '<p></p>' }
  assert.equal(run(files).length, 1)
  assert.deepEqual(run(files, { 'a.svelte': ['select'] }), [])
  // a converted file still listed fails until it is taken out
  const stale = run(files, { 'a.svelte': ['select'], 'b.svelte': ['select'] })
  assert.equal(stale.length, 1)
  assert.match(stale[0], /b\.svelte holds no native select now/)
})
