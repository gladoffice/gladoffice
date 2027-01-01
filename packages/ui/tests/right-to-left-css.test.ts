// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency, Right to left.
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

it('keys keep their order in a right-to-left language', () => {
  const rule = /:where\(([^)]*)\) \{\s*direction: ltr;\s*unicode-bidi: isolate;/.exec(
    read('../src/tokens.css'),
  )?.[1]
  for (const keys of ['kbd', '.gladoffice-file-menu-key', '.ctx-key', '.ui-screentip-kbd'])
    expect(rule).toContain(keys)
})

it('the letters inside a ribbon icon are placed from the left in every language', () => {
  expect(read('../../../apps/docs/src/renderer/styles.css')).toMatch(
    /\.ribbon svg \{\s*direction: ltr;/,
  )
  expect(read('../../../apps/sheets/src/renderer/styles.css')).toMatch(
    /\.tool-symbol \{[^}]*direction: ltr;/,
  )
})

it('a submenu’s › is turned by the browser alone, never a second time', () => {
  for (const file of [
    '../src/svelte/MenuBarSubmenu.svelte',
    '../../../apps/docs/src/web-svelte/ContextMenuPanel.svelte',
  ])
    expect(read(file)).not.toMatch(/scaleX\(-1\)|‹/)
})

it('rows of the chrome start at the side the language starts at', () => {
  const chrome = (folder: string) =>
    readdirSync(new URL(folder, import.meta.url), { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile() && /\.(?:svelte|css)$/.test(file.name))
      .map((file) => `${file.parentPath}/${file.name}`)
  const files = [
    ...chrome('../src/'),
    ...chrome('../../artboard/src/components/'),
    fileURLToPath(new URL('../../../apps/sheets/src/renderer/styles.css', import.meta.url)),
  ]
  const left = files.filter((file) => /^\s*text-align: left;/m.test(readFileSync(file, 'utf8')))
  // the gallery's links say right for right-to-left text beside it
  expect(left.map((file) => file.split('/').at(-1))).toEqual(['GalleryFrame.svelte'])
})
