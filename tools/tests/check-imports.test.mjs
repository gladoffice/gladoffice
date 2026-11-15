// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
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
