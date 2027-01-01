// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Astro project as its reader uses it (docs/spec/editors/website-app.md, Astro project:
// standard pages): an exported website with a blog, built by the real `astro build`.
import { unzipSync } from 'fflate'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, expect } from 'vitest'
import { projectExport } from '../dialog-exports'
import { ASTRO_VERSION } from './astro'
import { bakery, theBakeryIsBuilt, writeProject } from './build-testing'

// (this form, as knip reads it: the dependency counts as used)
const require = createRequire(import.meta.url)
const astro = dirname(require.resolve('astro/package.json'))
const dir = mkdtempSync(join(tmpdir(), 'gladoffice-astro-'))

beforeAll(async () => {
  const doc = await bakery()
  const { blob } = await projectExport('astro', doc, 'Bakery', 'site', { uiLang: 'en' })
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  writeProject(dir, files, 'src/content/posts')
  // what `npm install` gives the project: astro alone at the top
  mkdirSync(join(dir, 'node_modules'))
  symlinkSync(astro, join(dir, 'node_modules/astro'), 'junction')
  const { bin, version } = JSON.parse(readFileSync(join(astro, 'package.json'), 'utf8'))
  expect(version, 'the project asks for the Astro that is tested').toBe(ASTRO_VERSION)
  execFileSync(process.execPath, [join(astro, bin.astro ?? bin), 'build'], {
    cwd: dir,
    env: { ...process.env, NODE_ENV: 'production', ASTRO_TELEMETRY_DISABLED: '1' },
    stdio: 'pipe',
  })
}, 180_000)

afterAll(() => rmSync(dir, { recursive: true, force: true }))

theBakeryIsBuilt('Astro', join(dir, 'dist'))
