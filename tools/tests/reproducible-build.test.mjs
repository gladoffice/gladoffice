// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Budgets › Reproducible builds.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { cssHashFrom } from '../../apps/web/svelte.config.js'
import { compareBuilds } from '../compare-builds.mjs'

// Svelte's own hash(): any function of the string will do for the comparison
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)
const classOf = (root, file) => cssHashFrom(root)({ css: 'a{}', filename: join(root, file), hash })

test("a component's class name is the same in two checkouts", () => {
  const file = 'apps/docs/src/web-svelte/Find.svelte'
  assert.equal(classOf('/home/a/checkout-one', file), classOf('/srv/other/checkout-two', file))
})

test('a class name follows the path inside the repository', () => {
  const root = '/home/a/repo'
  const here = classOf(root, 'apps/docs/src/Find.svelte')
  assert.notEqual(here, classOf(root, 'apps/docs/src/Status.svelte'))
  assert.match(here, /^svelte-[0-9a-z]+$/)
  // no file name: the CSS is hashed, as Svelte does
  assert.equal(
    cssHashFrom(root)({ css: 'a{}', filename: '(unknown)', hash }),
    `svelte-${hash('a{}')}`,
  )
})

test('two builds are compared file by file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'compare-builds-'))
  try {
    const make = (name, files) => {
      mkdirSync(join(dir, name, 'assets'), { recursive: true })
      for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, name, f), text)
      return join(dir, name)
    }
    const a = make('a', { 'index.html': 'x', 'assets/app.js': 'one', 'assets/only-a.js': '1' })
    const same = make('same', {
      'index.html': 'x',
      'assets/app.js': 'one',
      'assets/only-a.js': '1',
    })
    const b = make('b', { 'index.html': 'x', 'assets/app.js': 'two', 'assets/only-b.js': '2' })
    assert.deepEqual(compareBuilds(a, same), { onlyA: [], onlyB: [], changed: [] })
    assert.deepEqual(compareBuilds(a, b), {
      onlyA: [join('assets', 'only-a.js')],
      onlyB: [join('assets', 'only-b.js')],
      changed: [join('assets', 'app.js')],
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
