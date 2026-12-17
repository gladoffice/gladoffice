// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findWorkerSvelte, workerEntries } from '../check-worker-imports.mjs'

/** A throw-away repository (no .git, so the check walks the files). */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-worker-imports-'))
  const all = {
    'package.json': JSON.stringify({ workspaces: ['apps/*', 'packages/*'] }),
    'apps/site/package.json': JSON.stringify({ name: '@x/site' }),
    'packages/ui/package.json': JSON.stringify({
      name: '@x/ui',
      exports: { '.': './src/index.ts', './*.svelte': './src/*.svelte' },
    }),
    'packages/ui/src/index.ts': "export { default as Slider } from './Slider.svelte'\n",
    'packages/ui/src/Slider.svelte': '<input type="range" />\n',
    ...files,
  }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

function run(files, fn = findWorkerSvelte) {
  const root = repo(files)
  try {
    return fn(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const spawn = (file) => `new Worker(new URL('${file}', import.meta.url), { type: 'module' })\n`

test('a worker that reaches a Svelte component is refused with the chain', () => {
  const problems = run({
    'apps/site/src/run.ts': spawn('./formats.worker.ts'),
    'apps/site/src/formats.worker.ts': "import { mix } from './composite'\n",
    'apps/site/src/composite.ts': "export { mix } from './registry'\n",
    'apps/site/src/registry.ts': "const dialog = () => import('./Sliders.svelte')\n",
    'apps/site/src/Sliders.svelte': '<p></p>\n',
  })
  assert.deepEqual(problems, [
    {
      entry: 'apps/site/src/formats.worker.ts',
      from: 'apps/site/src/run.ts:1',
      chain: [
        'apps/site/src/formats.worker.ts',
        'apps/site/src/composite.ts',
        'apps/site/src/registry.ts',
        'apps/site/src/Sliders.svelte',
      ],
    },
  ])
})

test('a worker reaches a Svelte component through a package export', () => {
  const problems = run({
    'apps/site/src/run.ts': spawn('./w.ts'),
    'apps/site/src/w.ts': "import { Slider } from '@x/ui'\n",
  })
  assert.deepEqual(problems[0].chain, [
    'apps/site/src/w.ts',
    'packages/ui/src/index.ts',
    'packages/ui/src/Slider.svelte',
  ])
})

test('an import.meta.glob reaches its files unless a negated pattern drops them', () => {
  const problems = run({
    'apps/site/src/run.ts': spawn('./a.worker.ts') + spawn('./b.worker.ts'),
    'apps/site/src/a.worker.ts':
      "const all = import.meta.glob('./adjust/*.adjustment.ts', { eager: true })\n",
    'apps/site/src/b.worker.ts':
      "const all = import.meta.glob(['./filters/*.ts', '!./filters/dialog.ts'])\n",
    'apps/site/src/adjust/mono.adjustment.ts': "import Mono from './Mono.svelte'\n",
    'apps/site/src/adjust/Mono.svelte': '<p></p>\n',
    'apps/site/src/filters/blur.ts': 'export const blur = 1\n',
    'apps/site/src/filters/dialog.ts': "import Dialog from './Dialog.svelte'\n",
    'apps/site/src/filters/Dialog.svelte': '<p></p>\n',
  })
  assert.deepEqual(
    problems.map((p) => p.chain),
    [
      [
        'apps/site/src/a.worker.ts',
        'apps/site/src/adjust/mono.adjustment.ts',
        'apps/site/src/adjust/Mono.svelte',
      ],
    ],
  )
})

test('a runes module and a file under a trailing ** glob count as Svelte', () => {
  const problems = run({
    'apps/site/src/run.ts': spawn('./a.worker.ts') + spawn('./b.worker.ts'),
    'apps/site/src/a.worker.ts': "import { player } from './player.svelte'\n",
    'apps/site/src/player.svelte.ts': 'export const player = $state(0)\n',
    'apps/site/src/b.worker.ts': "const all = import.meta.glob('./deep/**')\n",
    'apps/site/src/deep/x/Panel.svelte': '<p></p>\n',
  })
  assert.deepEqual(
    problems.map((p) => p.chain.at(-1)),
    ['apps/site/src/player.svelte.ts', 'apps/site/src/deep/x/Panel.svelte'],
  )
})

test('a ?worker import and a multi-line new Worker are worker entries; comments are not', () => {
  const entries = run(
    {
      'apps/site/src/a.ts': "import url from './a.worker.ts?worker&url'\n",
      'apps/site/src/b.ts': "new Worker(\n  new URL('./b.worker.ts', import.meta.url),\n)\n",
      'apps/site/src/c.ts': "// new Worker(new URL('./c.worker.ts', import.meta.url))\n",
      'apps/site/src/a.worker.ts': '',
      'apps/site/src/b.worker.ts': '',
      'apps/site/src/c.worker.ts': '',
    },
    workerEntries,
  )
  assert.deepEqual(
    entries.map((e) => e.entry),
    ['apps/site/src/a.worker.ts', 'apps/site/src/b.worker.ts'],
  )
})

test('type imports, query imports and workers of scripts and tests are not followed', () => {
  const problems = run({
    'apps/site/src/run.ts': spawn('./w.ts'),
    'apps/site/src/w.ts': [
      "import type { Props } from './Panel.svelte'",
      "import icon from './Panel.svelte?raw'",
      "import { type Slider } from '@x/ui'",
    ].join('\n'),
    'apps/site/src/Panel.svelte': '<p></p>\n',
    'apps/site/scripts/batch.ts': spawn('./Panel.svelte'),
    'apps/site/tests/w.test.ts': spawn('../src/Panel.svelte'),
  })
  assert.deepEqual(problems, [])
})

test('no web worker in this repository reaches a Svelte file', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  assert.ok(workerEntries(root).length > 20)
  assert.deepEqual(findWorkerSvelte(root), [])
})
