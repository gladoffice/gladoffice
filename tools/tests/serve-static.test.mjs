// SPDX-License-Identifier: Apache-2.0
// The local static server (tools/serve-static.mjs; docs/spec/architecture.md, Local review)
// survives a rebuild of the folder it serves.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const SERVER = fileURLToPath(new URL('../serve-static.mjs', import.meta.url))

test('serve-static answers 404 and keeps running when a file or _headers is missing', async () => {
  const root = mkdtempSync(join(tmpdir(), 'serve-static-'))
  mkdirSync(join(root, 'apps'))
  writeFileSync(join(root, 'apps', 'pdf.html'), 'pdf')
  writeFileSync(join(root, 'apps', 'gone.html'), 'gone')
  // started with no _headers at all
  const server = spawn(process.execPath, [SERVER, root, '0', '--pages'], { stdio: 'pipe' })
  try {
    const port = await new Promise((done, fail) => {
      server.stdout.on('data', (chunk) => {
        const found = /:(\d+)\s*$/.exec(String(chunk).trim())
        if (found) done(found[1])
      })
      server.on('exit', (code) => fail(new Error(`serve-static exited (${code})`)))
    })
    const get = (path) => fetch(`http://127.0.0.1:${port}${path}`)
    assert.equal((await get('/apps/pdf')).status, 200)
    // Cloudflare Pages sends an .html address to the one without, query kept, and gives that
    // address the headers of its own rules
    writeFileSync(join(root, '_headers'), '/apps/pdf.html\n  X-A: html\n/apps/pdf\n  X-A: clean\n')
    writeFileSync(join(root, 'apps', 'index.html'), 'apps')
    const moved = await fetch(`http://127.0.0.1:${port}/apps/pdf.html?a=1`, { redirect: 'manual' })
    assert.deepEqual(
      [moved.status, moved.headers.get('location'), moved.headers.get('x-a')],
      [308, '/apps/pdf?a=1', 'html'],
    )
    assert.equal((await get('/apps/pdf.html')).headers.get('x-a'), 'clean')
    assert.equal(new URL((await get('/apps/index.html')).url).pathname, '/apps/')
    assert.equal((await get('/apps/none.html')).status, 404)
    for (const malformed of ['/%zz', '//']) assert.equal((await get(malformed)).status, 400)
    rmSync(join(root, '_headers'))
    rmSync(join(root, 'apps', 'gone.html'))
    assert.equal((await get('/apps/gone')).status, 404)
    writeFileSync(join(root, '_headers'), '/*\n  X-A: b\n')
    assert.equal((await get('/apps/pdf')).headers.get('x-a'), 'b')
    rmSync(join(root, '_headers'))
    const after = await get('/apps/pdf')
    assert.equal(after.status, 200)
    assert.equal(after.headers.get('x-a'), null)
    assert.equal(server.exitCode, null)
  } finally {
    server.kill()
    rmSync(root, { recursive: true, force: true })
  }
})
