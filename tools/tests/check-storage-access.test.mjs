// SPDX-License-Identifier: Apache-2.0
// Blocked browser storage (docs/spec/quality.md, Code: Blocked storage).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { check, unguarded } from '../check-storage-access.mjs'

test('a storage read outside a try block is counted, typeof included', () => {
  assert.equal(unguarded('a.ts', "localStorage.getItem('k')"), 1)
  assert.equal(unguarded('a.ts', "typeof localStorage === 'undefined' ? null : localStorage"), 2)
  assert.equal(unguarded('a.ts', 'const s = globalThis.sessionStorage'), 1)
  assert.equal(unguarded('a.tsx', 'useState(() => read(window.localStorage))'), 1)
  assert.equal(
    unguarded('a.svelte', '<script lang="ts">\n  let s = $state(load(localStorage))\n</script>'),
    1,
  )
})

test('a read inside a try block, a type, a property name or a string is fine', () => {
  assert.equal(unguarded('a.ts', "try { localStorage.setItem('k', 'v') } catch {}"), 0)
  assert.equal(unguarded('a.ts', 'let s: typeof localStorage | undefined'), 0)
  assert.equal(
    unguarded('a.ts', 'interface D { localStorage?: Storage }; data.localStorage?.clear()'),
    0,
  )
  assert.equal(unguarded('a.ts', "const script = 'localStorage.getItem(k)'"), 0)
  // a function inside the try runs later, outside it
  assert.equal(unguarded('a.ts', 'try { later(() => localStorage) } catch {}'), 1)
})

test('a bracketed or destructured read of a global is counted, a local binding is not', () => {
  assert.equal(unguarded('a.ts', "const s = window['localStorage']"), 1)
  assert.equal(unguarded('a.ts', 'const s = globalThis[`sessionStorage`]'), 1)
  assert.equal(unguarded('a.ts', "const { localStorage } = window\nlocalStorage.getItem('k')"), 1)
  assert.equal(unguarded('a.ts', 'const { sessionStorage: s } = globalThis'), 1)
  assert.equal(unguarded('a.ts', 'try { const { localStorage } = self } catch {}'), 0)
  assert.equal(
    unguarded('a.ts', "function f(localStorage) { return localStorage.getItem('k') }"),
    0,
  )
  assert.equal(
    unguarded('a.ts', "import { localStorage } from './fake'\nlocalStorage.getItem('k')"),
    0,
  )
  // the binding is the function's own: outside it the global is read
  assert.equal(
    unguarded('a.ts', "const f = (localStorage) => localStorage\nlocalStorage.getItem('k')"),
    1,
  )
})

test('the allowlist holds a count that may only shrink', () => {
  const files = { 'a.ts': 'localStorage.clear()', 'b.ts': 'try { localStorage.clear() } catch {}' }
  const run = (allowlist, base = allowlist, options) =>
    check(Object.keys(files), (f) => files[f], allowlist, base, options).problems
  assert.equal(run({}).length, 1)
  assert.deepEqual(run({ 'a.ts': { count: 1, why: 'x' } }), [])
  assert.match(run({ 'a.ts': { count: 2, why: 'x' } })[0], /lower its count/)
  assert.match(run({ 'a.ts': { count: 1 }, 'b.ts': { count: 1 } })[0], /b\.ts now has 0/)
})

test('the allowlist may not grow against the base branch', () => {
  const files = { 'a.ts': 'localStorage.clear()' }
  const run = (allowlist, base, options) =>
    check(Object.keys(files), (f) => files[f], allowlist, base, options).problems
  const listed = { 'a.ts': { count: 1, why: 'x' } }
  assert.match(run(listed, {})[0], /the base branch 0; the list may only shrink/)
  assert.deepEqual(run(listed, listed), [])
  assert.match(
    run(listed, null, { requireBase: true, reason: 'no merge base' })[0],
    /no merge base/,
  )
})
