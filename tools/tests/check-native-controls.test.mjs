// SPDX-License-Identifier: Apache-2.0
// Native controls (docs/spec/shell.md, UI consistency: Selects are our own; Dates are a shared
// field; Colours are the shared picker; No browser dialogs): the refusal scan and its list of
// files still to convert, which only shrinks.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { check, findings } from '../check-native-controls.mjs'

const kinds = (file, text) => findings(file, text).map((f) => f.kind)
const run = (files, pending = {}, base = null) =>
  check(Object.keys(files), (f) => files[f], pending, base)

test('a native select, date input or colour input fails', () => {
  assert.deepEqual(kinds('a.svelte', '<select bind:value={v}><option>A</option></select>'), [
    'select',
  ])
  for (const type of ['date', 'time', 'datetime-local', 'month', 'week'])
    assert.deepEqual(kinds('a.svelte', `<input type="${type}" bind:value={when} />`), ['date'])
  assert.deepEqual(kinds('a.svelte', '<input\n  type="color"\n  value={c} />'), ['color'])
  assert.deepEqual(kinds('a.svelte', '<input type="text" /><input type="number" /><Select />'), [])
  // an HTML or a JS comment may name the element it replaces
  assert.deepEqual(kinds('a.svelte', '<!-- the drop-in for a native <select> -->'), [])
  assert.deepEqual(kinds('a.ts', '// never a <select> here'), [])
})

test('a Svelte expression with > in the tag does not hide its type', () => {
  assert.deepEqual(kinds('a.svelte', '<input disabled={n > 0} type="date" />'), ['date'])
  assert.deepEqual(kinds('a.svelte', '<input oninput={() => sync()} type="color" />'), ['color'])
  assert.deepEqual(kinds('a.svelte', `<input title="a > b" placeholder='x' type={'week'} />`), [
    'date',
  ])
})

test('only the type attribute counts, in any case, whatever comments look like', () => {
  assert.deepEqual(kinds('a.svelte', '<input type="text" data-type="color" />'), [])
  assert.deepEqual(kinds('a.svelte', '<input type="COLOR" />'), ['color'])
  assert.deepEqual(kinds('a.svelte', '<input placeholder="//" type="date" />'), ['date'])
  assert.deepEqual(kinds('a.ts', "const url = '//x'; host.innerHTML = '<select></select>'"), [
    'select',
  ])
  // a comment inside a Svelte script still hides what it names
  assert.deepEqual(kinds('a.svelte', '<script>\n  // no <select> here\n</script>\n<p>//</p>'), [])
})

test('a multiple-choice list is a listbox, a kind of its own', () => {
  assert.deepEqual(kinds('a.svelte', '<select multiple={multi} size={4}></select>'), ['listbox'])
  assert.deepEqual(kinds('a.svelte', '<select size="5"></select>'), ['listbox'])
  assert.deepEqual(kinds('a.svelte', '<select data-size="5"></select>'), ['select'])
})

test('a control built in code fails too', () => {
  assert.deepEqual(
    kinds('a.ts', 'host.innerHTML = `<label>${h}<select id="x"></select></label>`'),
    ['select'],
  )
  assert.deepEqual(kinds('a.ts', "const s = document.createElement('select')"), ['select'])
  assert.deepEqual(kinds('a.ts', "input.type = 'color'"), ['color'])
  assert.deepEqual(kinds('a.tsx', 'return <input type="date" />'), ['date'])
  assert.deepEqual(kinds('a.ts', "input.type = 'file'"), [])
})

test('a browser dialog fails, our own confirm function does not', () => {
  assert.deepEqual(kinds('a.ts', 'if (error) alert(t(key))'), ['dialog'])
  assert.deepEqual(kinds('a.ts', 'return window.confirm(t("sure"))'), ['dialog'])
  assert.deepEqual(kinds('a.ts', 'return window?.confirm("Leave?")'), ['dialog'])
  assert.deepEqual(kinds('a.ts', 'globalThis.prompt("name")'), ['dialog'])
  assert.deepEqual(kinds('a.ts', 'self.alert?.("x")'), ['dialog'])
  assert.deepEqual(kinds('a.ts', 'if (!(await confirm(notice))) return'), [])
  assert.deepEqual(kinds('a.ts', 'dialogs: { alert(message: string): Promise<void> }'), [])
  assert.deepEqual(kinds('a.ts', '// never alert(…) the user'), [])
})

test('a pending file may keep its controls; the list only shrinks', () => {
  const files = { 'a.svelte': '<select></select>', 'b.svelte': '<p></p>' }
  assert.equal(run(files).length, 1)
  assert.deepEqual(run(files, { 'a.svelte': { select: 1 } }), [])
  // a converted file still listed fails until it is taken out
  const stale = run(files, { 'a.svelte': { select: 1 }, 'b.svelte': { select: 1 } })
  assert.equal(stale.length, 1)
  assert.match(stale[0], /b\.svelte holds 0 native select now, the list 1; lower it/)
})

test('a second control in a pending file fails', () => {
  const files = { 'a.svelte': '<select></select><select></select>' }
  const problems = run(files, { 'a.svelte': { select: 1 } })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /a native select \(2, the list allows 1\)/)
})

test('a select found to be a listbox moves kinds without growing the list', () => {
  const files = { 'a.svelte': '<select multiple></select><select></select>' }
  const base = { 'a.svelte': { select: 2 } }
  assert.deepEqual(run(files, { 'a.svelte': { select: 1, listbox: 1 } }, base), [])
})

test('without a list to compare with, the check fails rather than skip the rule', () => {
  const files = { 'a.svelte': '<select></select>' }
  const problems = check(Object.keys(files), (f) => files[f], { 'a.svelte': { select: 1 } }, null, {
    requireBase: true,
  })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /no earlier list to compare with/)
})

test('the list may not grow against the base branch', () => {
  const files = { 'a.svelte': '<select></select>', 'n.svelte': '<select></select>' }
  const base = { 'a.svelte': { select: 1 } }
  // a new file added to the list with its new select
  const grown = run(files, { 'a.svelte': { select: 1 }, 'n.svelte': { select: 1 } }, base)
  assert.equal(grown.length, 1)
  assert.match(
    grown[0],
    /n\.svelte lists 1 native select, the base branch 0; the list may only shrink/,
  )
  // a count raised for a file already listed
  const raised = run(
    { 'a.svelte': '<select></select><select></select>' },
    { 'a.svelte': { select: 2 } },
    base,
  )
  assert.equal(raised.length, 1)
  assert.match(raised[0], /the base branch 1/)
})
