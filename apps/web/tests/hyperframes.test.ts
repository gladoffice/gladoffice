// SPDX-License-Identifier: Apache-2.0
// HyperFrames compositions opened from the shell (docs/spec/video.md, 5, Import).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { routeFile } from '../src/route-file'
import { asComposition, isComposition } from '../src/hyperframes'

const html = new TextEncoder().encode(
  '<!doctype html><div id="root" data-composition-id="a" data-start="0" data-duration="2"></div>',
)

it('a composition opens in the design editor as a new video file with its own bytes', async () => {
  const opened = {
    id: 'x',
    name: 'Harbour.html',
    bytes: html,
    mimeType: 'text/html',
    lastModified: 1,
  }
  expect(await isComposition(opened)).toBe(true)
  const file = asComposition(opened)
  expect(file.name).toBe('Harbour.glad')
  expect(file.id).not.toBe('x')
  expect(file.bytes).toBe(html)
  // the editor imports it as it opens: its type says it is a composition, not a .glad
  expect(file.mimeType).toBe('text/html')
  expect(asComposition({ ...opened, name: 'Harbour.zip' }).mimeType).toBe('application/zip')
  expect((await routeFile(file))?.kind).toBe('design')
})

it('the shell never loads the import itself: the editor does', () => {
  // a dynamic import of the artboard here would share its modules with the shell's graph
  // and split them out of every artboard editor's first open (video.md, 2, Budgets)
  const source = readFileSync(new URL('../src/hyperframes.ts', import.meta.url), 'utf8')
  expect(source).not.toMatch(/import\(\s*['"]@gladoffice\/artboard/)
  expect(source).not.toMatch(/^import (?!type)[^\n]*@gladoffice\/artboard/m)
})
