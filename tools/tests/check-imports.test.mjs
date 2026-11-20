// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  checkLayers,
  findCycles,
  findViolations,
  isKnownCycle,
  isShippedSource,
  packageGraphs,
  specifiers,
  stripComments,
} from '../check-imports.mjs'

/** A throw-away repository (no .git, so the check walks the files). */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-imports-'))
  const all = {
    'package.json': JSON.stringify({ workspaces: ['apps/*', 'packages/*'] }),
    'apps/site/package.json': JSON.stringify({ name: '@x/site' }),
    'packages/core/package.json': JSON.stringify({
      name: '@x/core',
      exports: { '.': './src/index.ts' },
    }),
    'packages/core/src/index.ts': 'export const a = 1\n',
    ...files,
  }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

function check(files, options) {
  const root = repo(files)
  try {
    return findViolations(root, options)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('a relative import that leaves its workspace is refused', () => {
  const { violations } = check({
    'apps/site/src/page.ts': "import { a } from '../../../packages/core/src/index'\n",
  })
  assert.deepEqual(violations, [
    {
      file: 'apps/site/src/page.ts',
      line: 1,
      spec: '../../../packages/core/src/index',
      target: 'packages/core/src/index',
    },
  ])
})

test('a package import through exports is accepted', () => {
  const { violations } = check({
    'apps/site/src/page.ts':
      "import { a } from '@x/core'\nimport { b } from './local'\nimport c from '../README.md?raw'\n",
  })
  assert.deepEqual(violations, [])
})

test('dynamic imports, mocks, globs and query suffixes are checked', () => {
  const { violations } = check({
    'apps/site/src/page.ts': [
      "const m = await import('../../../packages/core/src/index')",
      "vi.mock('../../../packages/core/src/index', () => ({}))",
      "const all = import.meta.glob('../../../packages/core/src/*.ts')",
      "import css from '../../../packages/core/src/a.css?raw'",
      "export * from '../../../packages/core/src/index'",
    ].join('\n'),
  })
  assert.deepEqual(
    violations.map((v) => v.line),
    [1, 2, 3, 4, 5],
  )
})

test('svelte and astro files are checked', () => {
  const { violations } = check({
    'apps/site/src/A.svelte':
      "<script>\n  import x from '../../../packages/core/src/index'\n</script>\n",
    'apps/site/src/B.astro': "---\nimport x from '../../../packages/core/src/index'\n---\n",
  })
  assert.deepEqual(
    violations.map((v) => v.file),
    ['apps/site/src/A.svelte', 'apps/site/src/B.astro'],
  )
})

test('an import in a comment is ignored', () => {
  const { violations } = check({
    'apps/site/src/page.ts':
      "// import x from '../../../packages/core/src/index'\n/* import('../../../packages/core') */\n",
  })
  assert.deepEqual(violations, [])
})

test('an allow-listed import is reported as allowed with its reason', () => {
  const { violations, exempt } = check(
    { 'apps/site/src/page.ts': "import x from '../../../packages/core/src/index'\n" },
    { allow: [{ target: 'packages/core/', reason: 'test' }] },
  )
  assert.deepEqual(violations, [])
  assert.equal(exempt[0].reason, 'test')
})

test('specifiers lists every module reference in order', () => {
  const text = "import a from 'a'\nimport 'b'\nexport { c } from 'c'\nconst d = require('d')\n"
  assert.deepEqual(
    specifiers(text).map((s) => s.spec),
    ['a', 'b', 'c', 'd'],
  )
})

test('a package cycle is reported', () => {
  const root = repo({
    'apps/site/package.json': JSON.stringify({ name: '@x/site', dependencies: { '@x/core': '*' } }),
    'apps/site/src/page.ts': "import { a } from '@x/core'\n",
    'packages/core/src/back.ts': "export const site = () => import('@x/site/page')\n",
  })
  try {
    const { imports, manifests } = packageGraphs(root)
    assert.deepEqual(findCycles(imports), ['@x/core -> @x/site -> @x/core'])
    assert.deepEqual(findCycles(manifests), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a cycle only through tests, tools or build configs is not a package cycle', () => {
  const root = repo({
    'apps/site/package.json': JSON.stringify({
      name: '@x/site',
      devDependencies: { '@x/core': '*' },
    }),
    'apps/site/src/page.ts': "import { a } from '@x/core'\n",
    'packages/core/tests/site.test.ts': "import { page } from '@x/site/page'\n",
    'packages/core/tools/report.ts': "import { page } from '@x/site/page'\n",
    'packages/core/vite.config.ts': "import { page } from '@x/site/page'\n",
  })
  try {
    assert.deepEqual(findCycles(packageGraphs(root).imports), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a script reached through a package export ships with the code that imports it', () => {
  const root = repo({
    'apps/site/package.json': JSON.stringify({
      name: '@x/site',
      exports: { './page': './src/page.ts' },
    }),
    'apps/site/src/page.ts': "import { a } from '@x/core/lang'\n",
    'packages/core/package.json': JSON.stringify({
      name: '@x/core',
      exports: { './lang': './scripts/lang.mjs' },
    }),
    'packages/core/scripts/lang.mjs': "export { a } from './lang-core.mjs'\n",
    'packages/core/scripts/lang-core.mjs':
      "import { page } from '@x/site/page'\nexport const a = page\n",
  })
  try {
    assert.deepEqual(findCycles(packageGraphs(root).imports), ['@x/core -> @x/site -> @x/core'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a repository tool reached from shipped code ships with the workspace that reaches it', () => {
  const root = repo({
    'apps/site/package.json': JSON.stringify({
      name: '@x/site',
      exports: { './page': './src/page.ts' },
    }),
    'apps/site/src/page.ts': "import { a } from '@x/core/lang'\n",
    'packages/core/package.json': JSON.stringify({
      name: '@x/core',
      exports: { './lang': './scripts/lang.mjs' },
    }),
    'packages/core/scripts/lang.mjs': "export { a } from '../../../tools/convert.mjs'\n",
    'tools/convert.mjs': "export { a } from './helpers/write.mjs'\n",
    'tools/helpers/write.mjs': "import { page } from '@x/site/page'\nexport const a = page\n",
  })
  try {
    assert.deepEqual(findCycles(packageGraphs(root).imports), ['@x/core -> @x/site -> @x/core'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a cycle only through type imports is reported apart', () => {
  const root = repo({
    'apps/site/src/page.ts': "import { a } from '@x/core'\n",
    'packages/core/src/back.ts':
      "import type { Page } from '@x/site/page'\nimport { type Site } from '@x/site'\n",
  })
  try {
    const { imports, types } = packageGraphs(root)
    assert.deepEqual(findCycles(imports), [])
    assert.deepEqual(findCycles(types), ['@x/core -> @x/site -> @x/core'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('shipped source excludes tests, tools, scripts, dev harnesses and configs', () => {
  for (const path of ['src/a.ts', 'src/ui/B.svelte', 'site/page.ts'])
    assert.equal(isShippedSource(path), true, path)
  for (const path of [
    'tests/a.test.ts',
    'src/a.test.ts',
    'src/tests/helpers.ts',
    'tools/report.ts',
    'scripts/build.mjs',
    'dev/harness.ts',
    'config/site.ts',
    'vite.config.ts',
    'build.mjs',
    'src/env.d.ts',
  ])
    assert.equal(isShippedSource(path), false, path)
})

test('an acyclic package graph has no cycles', () => {
  const graph = new Map([
    ['a', new Set(['b', 'c'])],
    ['b', new Set(['c'])],
    ['c', new Set()],
  ])
  assert.deepEqual(findCycles(graph), [])
})

test('every elementary cycle of a component is listed once', () => {
  const graph = new Map([
    ['a', new Set(['b', 'c'])],
    ['b', new Set(['a', 'c'])],
    ['c', new Set(['a'])],
  ])
  assert.deepEqual(findCycles(graph), ['a -> b -> a', 'a -> b -> c -> a', 'a -> c -> a'])
})

test('a cycle through known edges only is known, one with a new edge is not', () => {
  const known = new Set(['a -> b', 'b -> a'])
  assert.equal(isKnownCycle('a -> b -> a', known), true)
  assert.equal(isKnownCycle('a -> b -> c -> a', known), false)
})

test("the CLI reaches the spreadsheet engine's generated module and the system OCR through package exports", () => {
  // parity audit 2026-11-18: these relative imports were allow-listed; the real list refuses them
  const { violations } = check({
    'packages/xlsx-wasm/package.json': JSON.stringify({ name: '@x/xlsx-wasm' }),
    'packages/xlsx-wasm/generated/gladoffice_xlsx_wasm.js': 'export default 1\n',
    'packages/pdf2docx/package.json': JSON.stringify({ name: '@x/pdf2docx' }),
    'packages/pdf2docx/src/ocr-vision.ts': 'export const a = 1\n',
    'packages/cli/package.json': JSON.stringify({ name: '@x/cli' }),
    'packages/cli/src/formats/engine.ts': [
      "import init from '../../../xlsx-wasm/generated/gladoffice_xlsx_wasm.js'",
      "import { a } from '../../../pdf2docx/src/ocr-vision'",
    ].join('\n'),
  })
  assert.deepEqual(
    violations.map((v) => v.target),
    ['packages/xlsx-wasm/generated/gladoffice_xlsx_wasm.js', 'packages/pdf2docx/src/ocr-vision'],
  )
})

test('an allow-listed folder covers an import of the folder itself', () => {
  const { violations } = check(
    { 'apps/site/src/page.ts': "import x from '../../../packages/core/src'\n" },
    { allow: [{ target: 'packages/core/src/', reason: 'test' }] },
  )
  assert.deepEqual(violations, [])
})

test('a stylesheet @import that leaves its workspace is refused', () => {
  const { violations } = check({
    'apps/site/src/site.css':
      "@import '../../../packages/core/src/tokens.css';\n@import url('./local.css');\n",
  })
  assert.deepEqual(
    violations.map((v) => v.spec),
    ['../../../packages/core/src/tokens.css'],
  )
})

test('only the glob patterns of a glob-only entry are allowed', () => {
  const { violations } = check(
    {
      'apps/site/src/page.ts':
        "const all = import.meta.glob('../../../packages/core/src/*.ts')\nimport x from '../../../packages/core/src/index'\n",
    },
    { allow: [{ from: 'apps/site/src/page.ts', glob: true, reason: 'test' }] },
  )
  assert.deepEqual(
    violations.map((v) => v.line),
    [2],
  )
})

test('a comment marker inside a string hides no import', () => {
  const text =
    "const kinds = 'image/*'\nimport a from 'a'\nconst url = 'https://x'\nimport b from 'b' // c\n"
  assert.deepEqual(
    specifiers(text).map((s) => s.spec),
    ['a', 'b'],
  )
  assert.equal(stripComments("a('x/*') /* c */ b"), "a('x/*')         b")
})

test('an allow-list entry for tests covers test files only', () => {
  const allow = [{ target: 'packages/core/', test: true, reason: 'test' }]
  const { violations, exempt } = check(
    {
      'apps/site/src/page.ts': "import x from '../../../packages/core/src/index'\n",
      'apps/site/src/page.test.ts': "import x from '../../../packages/core/src/index'\n",
    },
    { allow },
  )
  assert.deepEqual(
    violations.map((v) => v.file),
    ['apps/site/src/page.ts'],
  )
  assert.deepEqual(
    exempt.map((e) => e.file),
    ['apps/site/src/page.test.ts'],
  )
})

/** A repository with a layered package `@x/board` and the consumer `apps/site`. */
function layered(files) {
  return repo({
    'packages/board/package.json': JSON.stringify({
      name: '@x/board',
      exports: {
        '.': './src/index.ts',
        './model': './src/model.ts',
        './view': './src/view.ts',
        './lib/*': './src/lib/*.ts',
      },
    }),
    'packages/board/src/index.ts': "export * from './store.svelte'\n",
    'packages/board/src/store.svelte.ts': 'export const store = $state({})\n',
    'packages/board/src/model.ts': "import type { S } from './store.svelte'\nexport const m = 1\n",
    'packages/board/src/view.ts': "export const v = () => import('./lib/draw')\n",
    'packages/board/src/lib/draw.ts': "import { store } from '../store.svelte'\nexport { store }\n",
    'packages/board/src/lib/pure.ts': 'export const p = 1\n',
    'packages/web/package.json': JSON.stringify({ name: '@x/web' }),
    ...files,
  })
}

const LAYERS = {
  dir: 'packages/board',
  ui: ['src/index.ts', 'src/store.svelte.ts'],
  uiExports: ['.'],
  lower: ['./model', './view', './lib/*'],
  uiModules: ['src/lib/draw.ts'],
  consumers: ['apps/site'],
}

function layers(files, forbidden = []) {
  const root = layered(files)
  try {
    return checkLayers(root, { layers: LAYERS, forbidden })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('a lower export whose value imports reach a UI root is refused with the chain', () => {
  const { problems } = layers({})
  assert.deepEqual(problems, [
    'export ./view reaches the UI: packages/board/src/view.ts -> packages/board/src/lib/draw.ts -> packages/board/src/store.svelte.ts',
  ])
})

test('every module behind a lower folder pattern is checked unless listed as UI', () => {
  const files = {
    'packages/board/src/view.ts': 'export const v = 1\n',
    'packages/board/src/lib/deep/edit.ts':
      "import { store } from '../../store.svelte'\nexport { store }\n",
  }
  // deep/edit.ts reaches the store and no list names it (draw.ts is listed as UI)
  assert.deepEqual(layers(files).problems, [
    'packages/board/src/lib/deep/edit.ts (export ./lib/*) reaches the UI: packages/board/src/lib/deep/edit.ts -> packages/board/src/store.svelte.ts',
  ])
  const root = layered({
    ...files,
    'apps/site/src/a.ts': "import { store } from '@x/board/lib/draw'\n",
  })
  try {
    const listed = {
      ...LAYERS,
      uiModules: ['src/lib/draw.ts', 'src/lib/deep/edit.ts', 'src/lib/pure.ts'],
    }
    assert.deepEqual(checkLayers(root, { layers: listed, forbidden: [] }).problems, [
      'packages/board/src/lib/pure.ts reaches no UI root: remove it from ARTBOARD_LAYERS.uiModules',
      'apps/site/src/a.ts:1: @x/board/lib/draw is not a lower export of @x/board',
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a consumer imports only lower exports; a test is reported instead', () => {
  const { problems, reported } = layers({
    'packages/board/src/view.ts': 'export const v = 1\n',
    'apps/site/src/a.ts': [
      "import { m } from '@x/board/model'",
      "import { p } from '@x/board/lib/pure'",
      "import { store } from '@x/board'",
      "import { store as s2 } from '@x/board/lib/draw'",
      "import { store as s3 } from '../../../packages/board/src/lib/draw'",
      "import type { S } from '../../../packages/board/src/store.svelte'",
    ].join('\n'),
    'apps/site/tests/a.test.ts': "import { store } from '@x/board'\n",
  })
  assert.deepEqual(problems, [
    'apps/site/src/a.ts:3: @x/board is not a lower export of @x/board',
    'apps/site/src/a.ts:4: @x/board/lib/draw is not a lower export of @x/board',
    'apps/site/src/a.ts:5: ../../../packages/board/src/lib/draw reaches the UI: packages/board/src/lib/draw.ts -> packages/board/src/store.svelte.ts',
  ])
  assert.deepEqual(reported, [
    'apps/site/tests/a.test.ts:1: @x/board is not a lower export of @x/board',
  ])
})

test('an export in no layer and a forbidden package import are refused', () => {
  const { problems } = layers(
    {
      'packages/board/src/view.ts': 'export const v = 1\n',
      'packages/board/package.json': JSON.stringify({
        name: '@x/board',
        exports: {
          '.': './src/index.ts',
          './model': './src/model.ts',
          './view': './src/view.ts',
          './lib/*': './src/lib/*.ts',
          './extra': './src/model.ts',
        },
      }),
      'apps/site/tests/b.test.ts': "import { w } from '@x/web/src/thing'\n",
    },
    [{ from: 'apps/site/', to: '@x/web', reason: 'never' }],
  )
  assert.deepEqual(problems, [
    'packages/board/package.json: export ./extra is in no layer (ARTBOARD_LAYERS)',
    'apps/site/tests/b.test.ts:1: @x/web/src/thing (never)',
  ])
})

test('the artboard layers and the forbidden imports hold in this repository', () => {
  const { problems } = checkLayers(join(import.meta.dirname, '..', '..'))
  assert.deepEqual(problems, [])
})
