// SPDX-License-Identifier: Apache-2.0
// The smoke test of a deploy (docs/spec/quality.md, Release process) against a local stand-in.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { templateShardFile } from '../../packages/templates/scripts/shards.mjs'

const TOOL = fileURLToPath(new URL('../smoke-deploy.mjs', import.meta.url))

test('the picture check asks the offline thumbnail site for a thumbnail, as no template names one', async (t) => {
  const asked = []
  const pages = ['cat.webp', 'img1-cat.webp', 'img2-cat.webp'].map((name) => `asset:${name}`)
  const server = createServer((request, response) => {
    asked.push(request.url)
    response.setHeader('Access-Control-Allow-Origin', '*')
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    if (request.url === '/catalog/presentation.json') response.end('[{"id":"a"}]')
    else if (request.url === `/${templateShardFile('a')}`)
      response.end(JSON.stringify({ a: { pages } }))
    else response.setHeader('Content-Type', 'image/webp').end('picture')
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const site = `http://127.0.0.1:${server.address().port}/`
  const images = [0, 1, 2, 3].map((n) => `${site}img${n}/`).join(',')
  await promisify(execFile)(process.execPath, [
    ...[TOOL, '--only', 'picture-sites', '--tmpl', site, '--img', images],
  ])
  assert.ok(asked.includes('/img2/img2-cat.webp'))
  assert.match(asked.find((url) => url.startsWith('/img3/')) ?? '', /^\/img3\/thumb\/.+\.webp$/)
})
