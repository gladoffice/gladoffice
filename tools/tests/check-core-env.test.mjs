// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Environment-free core packages.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, test } from 'node:test'
import { checkCore, scanSource } from '../check-core-env.mjs'

const roots = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** a repository with the given files under packages/ */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-check-core-env-'))
  roots.push(root)
  for (const [rel, code] of Object.entries(files)) {
    mkdirSync(dirname(join(root, 'packages', rel)), { recursive: true })
    writeFileSync(join(root, 'packages', rel), code)
  }
  return root
}

const names = (code, options) => scanSource(code, 'x.ts', options).map((f) => f.name)

test('core packages use no browser global or UI package outside the allow-list', () => {
  const { problems, stale } = checkCore()
  assert.deepEqual(problems, [])
  assert.deepEqual(stale, [])
})

test('reports a free browser global but not a local, a property, a type or a guarded use', () => {
  assert.deepEqual(names('export const w = window.innerWidth'), ['window'])
  assert.deepEqual(names('export const s = globalThis.localStorage.getItem("k")'), ['localStorage'])
  assert.deepEqual(names('export const ok = el instanceof HTMLElement'), ['HTMLElement'])
  assert.deepEqual(names('class X extends HTMLElement {}'), ['HTMLElement'])
  assert.deepEqual(
    names(
      [
        '// document.body in a comment',
        "const s = 'document.body in a string'",
        'export function f(document: Document, el: HTMLElement): Image | undefined {',
        '  return document.body as unknown as Image',
        '}',
        'const o = { window: 1, navigator: 2 }',
        'o.window = x.document',
        'import { Node } from "@tiptap/pm/model"',
        'Node.fromJSON(schema, json)',
        'const ok = typeof window !== "undefined" && window.innerWidth > 0',
        'if (typeof localStorage !== "undefined") localStorage.clear()',
        'const w2 = typeof window === "undefined" ? 0 : window.innerWidth',
        'export function g() {',
        '  if (typeof document === "undefined") return null',
        '  return document.createElement("canvas")',
        '}',
        'const p = globalThis.document?.body',
        'type T = typeof window',
        'import { create, type Range } from "./ranges"',
        'interface Added extends Range {}',
      ].join('\n'),
      { isCoreImport: () => true },
    ),
    [],
  )
})

test('reports UI framework imports and non-core GladOffice packages, not type-only imports', () => {
  const code = [
    "import { mount } from 'svelte'",
    "import React from 'react'",
    "import View from './View.svelte'",
    "import { Artboard } from '@gladoffice/artboard'",
    "import { Button } from '@gladoffice/ui'",
    "import { t } from '@gladoffice/i18n'",
    "import type { Platform } from '@gladoffice/platform'",
    "export { x } from '@gladoffice/docs'",
    "const later = () => import('@gladoffice/fonts')",
  ].join('\n')
  const isCoreImport = (spec) => spec === '@gladoffice/i18n'
  assert.deepEqual(names(code, { isCoreImport }), [
    'svelte',
    'react',
    './View.svelte',
    '@gladoffice/artboard',
    '@gladoffice/ui',
    '@gladoffice/docs',
    '@gladoffice/fonts',
  ])
})

test('reports a relative import that leaves the package for a non-core package', () => {
  const root = repo({
    'a/src/index.ts': [
      "import { x } from './x'",
      "import { b } from '../../b/src/index'",
      "import { c } from '../../c/src/index'",
    ].join('\n'),
    'a/src/x.ts': 'export const x = 1',
    'b/src/index.ts': 'export const b = 1',
    'c/src/index.ts': 'export const c = 1',
  })
  const { problems } = checkCore({ root, core: ['a', 'b'], allowed: {}, subpaths: new Set() })
  assert.deepEqual(problems, ['packages/a/src/index.ts:3 import ../../c/src/index'])
})

test('accepts a typeof guard only where it holds that the global exists', () => {
  const guarded = [
    'if (typeof window !== "undefined") window.foo()',
    'if (typeof window === "undefined") {} else window.foo()',
    'if (!(typeof window === "undefined")) window.foo()',
    'if (typeof window !== "undefined" && ok) window.foo()',
    'const a = typeof window === "undefined" || window.x',
    'const b = typeof window !== "undefined" && window.x',
    'const c = typeof window === "undefined" ? 0 : window.x',
    'const d = typeof window === "function" ? window.x : 0',
    'function f() { if (typeof window === "undefined") return; window.foo() }',
    'function g() { if (typeof window === "undefined" || bad) return; window.foo() }',
  ]
  for (const code of guarded) assert.deepEqual(names(code), [], code)
  const unguarded = [
    'if (typeof window === "undefined") window.foo()',
    'if (typeof window !== "undefined") {} else window.foo()',
    'if (typeof window !== "undefined" || ok) window.foo()',
    'const a = typeof window === "undefined" && window.x',
    'const b = typeof window !== "undefined" || window.x',
    'const c = typeof window === "undefined" ? window.x : 0',
    'const d = typeof x.window !== "undefined" && window.x',
    'function f() { if (typeof window !== "undefined") return; window.foo() }',
    'function g() { if (typeof window === "undefined" && bad) return; window.foo() }',
  ]
  for (const code of unguarded) assert.deepEqual(names(code), ['window'], code)
})

test('finds a global reached through globalThis or self and a template-literal import', () => {
  const root = repo({
    'a/src/storage.ts': 'export const s = () => globalThis.localStorage.getItem("k")',
    'a/src/frame.ts': 'export const d = () => self.document.title',
    'a/src/lazy.ts': 'export const ui = () => import(`@gladoffice/ui`)',
  })
  const { problems } = checkCore({ root, core: ['a'], allowed: {}, subpaths: new Set() })
  assert.deepEqual(problems, [
    'packages/a/src/frame.ts:1 global document',
    'packages/a/src/lazy.ts:1 import @gladoffice/ui',
    'packages/a/src/storage.ts:1 global localStorage',
  ])
})

test('skips tests, allows listed uses and reports allowed names nobody uses', () => {
  const root = repo({
    'a/src/view.ts': 'export const h = () => document.body',
    'a/src/other.ts': 'export const w = () => window',
    'a/src/view.test.ts': 'export const t = () => document.title',
    'a/tests/dom.test.ts': 'export const t = () => document.title',
    'a/src/Button.svelte': '<button>x</button>',
  })
  const allowed = {
    a: [
      { path: 'src/view.ts', names: ['document', 'navigator'], reason: 'test' },
      { path: 'src/gone.ts', names: ['window'], reason: 'test' },
    ],
  }
  const { problems, stale } = checkCore({ root, core: ['a'], allowed, subpaths: new Set() })
  assert.deepEqual(problems, [
    'packages/a/src/Button.svelte svelte component',
    'packages/a/src/other.ts:1 global window',
  ])
  assert.deepEqual(stale, ['packages/a/src/view.ts (navigator)', 'packages/a/src/gone.ts (window)'])
})

test('a model entry is checked with every file its value imports reach in the package', () => {
  const root = repo({
    'm/src/model.ts': [
      "import type { V } from './View.svelte'",
      "import { a } from './a'",
      "export const lazy = () => import('./b')",
    ].join('\n'),
    'm/src/a.ts': "import './look.css'\nexport const a = 1",
    'm/src/b.ts': "import { ui } from './ui.svelte'\nexport const b = () => document.body",
    'm/src/ui.svelte.ts': 'export const ui = $state({})',
    'm/src/look.css': '',
    'm/src/editor.ts': 'export const e = () => window',
  })
  const { problems } = checkCore({
    root,
    core: [],
    allowed: {},
    subpaths: new Set(),
    entries: { m: ['src/model.ts', 'src/gone.ts'] },
  })
  assert.deepEqual(problems, [
    'packages/m/src/gone.ts model entry is missing',
    'packages/m/src/a.ts:1 import ./look.css',
    'packages/m/src/b.ts:1 import ./ui.svelte',
    'packages/m/src/b.ts:2 global document',
  ])
})

test("an allowed package root is checked with the package's own files it imports", () => {
  const root = repo({
    'core/src/index.ts': "import { plan } from '@gladoffice/pure'\nexport const p = plan",
    'pure/package.json': JSON.stringify({ exports: { '.': './src/index.ts' } }),
    'pure/src/index.ts': "export { plan } from './plan'",
    'pure/src/plan.ts': 'export const plan = () => window.innerWidth',
  })
  const { problems } = checkCore({
    root,
    core: ['core'],
    allowed: {},
    subpaths: new Set(['@gladoffice/pure']),
  })
  assert.deepEqual(problems, ['packages/pure/src/plan.ts:1 global window'])
})
