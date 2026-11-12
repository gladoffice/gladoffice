// SPDX-License-Identifier: Apache-2.0
// The main site's Cloudflare configuration (docs/spec/architecture.md, Build and hosting):
// one Workers project with static assets only, no Worker script.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const config = readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8')
// the settings, without comments and blank lines
const lines = config
  .split(/\r?\n/)
  .map((line) => line.replace(/#.*$/, '').trim())
  .filter(Boolean)

test('wrangler.toml deploys dist/ as static assets only, with our 404 page', () => {
  assert.equal(config.split('\n')[0], '# SPDX-License-Identifier: MIT')
  assert.ok(lines.some((line) => /^name = "[a-z0-9-]+"$/.test(line)))
  assert.ok(lines.some((line) => /^compatibility_date = "\d{4}-\d{2}-\d{2}"$/.test(line)))
  const assets = lines.indexOf('[assets]')
  assert.ok(assets > 0, 'an [assets] table')
  assert.deepEqual(lines.slice(assets + 1).sort(), [
    'directory = "./dist"',
    'not_found_handling = "404-page"',
  ])
  // no Worker script, nothing that runs one first, no binding to call one
  for (const key of ['main', 'run_worker_first', 'binding', 'routes', 'route'])
    assert.ok(!lines.some((line) => line.startsWith(`${key} `)), `no ${key}`)
  // hash routes (#/…): a missing path is a 404, never the app's index.html
  assert.ok(!lines.some((line) => line.includes('single-page-application')))
  // nothing besides the assets table
  assert.deepEqual(
    lines.filter((line) => line.startsWith('[')),
    ['[assets]'],
  )
})
