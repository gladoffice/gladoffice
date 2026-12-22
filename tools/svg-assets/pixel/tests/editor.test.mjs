// SPDX-License-Identifier: Apache-2.0
// node --test tools/svg-assets/pixel/tests/editor.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { editorHtml, editorServer, inlineFormat, safePath } from '../editor.mjs'

const GOLDEN = fileURLToPath(new URL('../golden/', import.meta.url))

test('the standalone page carries the format code, the palettes and the editor script', () => {
  const html = editorHtml()
  assert.ok(!html.includes('/*__PX__*/') && !html.includes('/*__EDITOR__*/'))
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
  assert.equal(scripts.length, 2)
  const context = vm.createContext({ TextEncoder })
  vm.runInContext(`${scripts[0]};this.PX = PX;this.PALETTES = PALETTES`, context)
  assert.deepEqual([...Object.keys(context.PALETTES)].sort(), ['hearth-16', 'meadow-24', 'moss-4'])
  const text = readFileSync(join(GOLDEN, 'tiles-pf-stone-top-pixel.px'), 'utf8')
  const r = context.PX.compilePx(text, context.PALETTES)
  assert.equal(r.errors.length, 0)
  assert.equal(r.svg, readFileSync(join(GOLDEN, 'tiles-pf-stone-top-pixel.svg'), 'utf8'))
  assert.equal(typeof context.PX.setFrameRows, 'function')
  assert.doesNotThrow(() => new vm.Script(scripts[1]))
  assert.ok(!inlineFormat().includes('import '))
})

test('the server reads and writes only .px and .pxmap files inside its folder', () => {
  const root = resolve('/data/assets')
  assert.equal(safePath(root, 'a/b-pixel.px'), join(root, 'a', 'b-pixel.px'))
  assert.equal(safePath(root, '../x.px'), null)
  assert.equal(safePath(root, 'a.svg'), null)
  assert.equal(safePath(root, '/etc/passwd.px'), null)
})

test('saving through the server writes the .px and its SVG', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'px-editor-'))
  try {
    const name = 'tiles-pf-stone-top-pixel'
    const text = readFileSync(join(GOLDEN, `${name}.px`), 'utf8')
    writeFileSync(join(dir, 'demo.pxmap'), 'rows:\n')
    const server = editorServer(dir).listen(0, '127.0.0.1')
    await new Promise((ok) => server.once('listening', ok))
    const base = `http://127.0.0.1:${server.address().port}`
    try {
      const put = await fetch(`${base}/api/file?path=${name}.px`, { method: 'PUT', body: text })
      assert.equal(put.status, 200)
      assert.match((await put.json()).message, /\.svg/)
      assert.equal(
        readFileSync(join(dir, `${name}.svg`), 'utf8'),
        readFileSync(join(GOLDEN, `${name}.svg`), 'utf8'),
      )
      const list = await (await fetch(`${base}/api/list`)).json()
      assert.deepEqual(list.files, ['demo.pxmap', `${name}.px`])
      assert.equal(await (await fetch(`${base}/api/file?path=${name}.px`)).text(), text)
      assert.equal((await fetch(`${base}/api/file?path=../x.px`)).status, 400)
      assert.match(await (await fetch(`${base}/`)).text(), /^<!doctype html>/)
    } finally {
      server.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
