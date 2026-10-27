// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { parse } from 'svelte/compiler'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

it('every editor mounts the shared File menu', () => {
  const editors = [
    '../../../apps/docs/src/web-svelte/DocumentMenu.svelte',
    '../../../apps/sheets/src/chrome/Chrome.svelte',
    '../../../apps/pdf/src/web-svelte/PdfFileMenu.svelte',
    '../../../apps/code/src/CodeEditor.svelte',
    '../../../apps/music/src/MusicEditor.svelte',
    '../../artboard/src/components/toolbar/TopBar.svelte',
  ]
  for (const path of editors) {
    const source = read(path)
    const ast = parse(source, { modern: true })
    expect(ast.instance?.content.body, path).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'ImportDeclaration',
          source: expect.objectContaining({ value: '@gladoffice/ui/FileMenu.svelte' }),
        }),
      ]),
    )
    expect(JSON.stringify(ast.fragment), path).toContain('"name":"FileMenu"')
  }
  // The three artboard kinds use this same toolbar, without their own menu styles.
  for (const path of [
    '../../../apps/docs/src/web-svelte/ribbon.css',
    '../../../apps/pdf/src/web-svelte/PdfFileMenu.svelte',
    '../../../apps/code/src/code.css',
    '../../../apps/music/src/music.css',
    '../../artboard/src/editor.css',
  ]) {
    expect(read(path), path).not.toMatch(/\.gladoffice-file-menu[^'"\n]*\s*\{/)
  }
  expect(read('../src/FileMenu.svelte')).toContain('popover="manual"')
})
