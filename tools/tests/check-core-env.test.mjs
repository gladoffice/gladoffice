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

test('skips tests, allows listed uses and reports allow-list entries nobody needs', () => {
  const root = repo({
    'a/src/view.ts': 'export const h = () => document.body',
    'a/src/other.ts': 'export const w = () => window',
    'a/src/view.test.ts': 'export const t = () => document.title',
    'a/tests/dom.test.ts': 'export const t = () => document.title',
    'a/src/Button.svelte': '<button>x</button>',
  })
  const allowed = {
    a: [
      { path: 'src/view.ts', names: ['document'], reason: 'test' },
      { path: 'src/gone.ts', names: ['window'], reason: 'test' },
    ],
  }
  const { problems, stale } = checkCore({ root, core: ['a'], allowed, subpaths: new Set() })
  assert.deepEqual(problems, [
    'packages/a/src/Button.svelte svelte component',
    'packages/a/src/other.ts:1 global window',
  ])
  assert.deepEqual(stale, ['packages/a/src/gone.ts (window)'])
})
