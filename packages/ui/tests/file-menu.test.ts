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

it("every editor's File row uses the shared row geometry", () => {
  // Code & Text is the reference (docs/spec/shell.md, The File row).
  const css = read('../src/file-menu.css')
  const rule = css.match(/\.gladoffice-file-row\s*\{([^}]*)\}/)?.[1] ?? ''
  expect(rule).toContain('min-height: var(--toolbar-height)')
  expect(rule).toContain('padding-inline: var(--space-3)')
  expect(rule).toContain('border-bottom-width: 1px')
  // the row elements: each wraps its editor's File menu
  const rows: [string, string][] = [
    ['../../../apps/docs/src/web-svelte/Ribbon.svelte', 'DocumentMenu'],
    ['../../../apps/sheets/src/chrome/Chrome.svelte', 'FileMenu'],
    ['../../../apps/pdf/src/app/components/ribbon/Ribbon.svelte', 'PdfFileMenu'],
    ['../../../apps/code/src/CodeEditor.svelte', 'FileMenu'],
    ['../../../apps/music/src/MusicEditor.svelte', 'FileMenu'],
    ['../../artboard/src/components/toolbar/TopBar.svelte', 'FileMenu'],
  ]
  for (const [path, menu] of rows) {
    const ast = parse(read(path), { modern: true })
    const found: unknown[] = []
    const walk = (node: unknown): void => {
      if (!node || typeof node !== 'object') return
      const element = node as { type?: string; attributes?: unknown[] }
      if (element.type === 'RegularElement') {
        const attribute = JSON.stringify(
          element.attributes?.find((a) => (a as { name?: string }).name === 'class') ?? '',
        )
        if (attribute.includes('gladoffice-file-row')) found.push(node)
      }
      for (const value of Object.values(node)) walk(value)
    }
    walk(ast.fragment)
    expect(found, path).toHaveLength(1)
    expect(JSON.stringify(found[0]), path).toContain(`"name":"${menu}"`)
  }
  // No editor keeps its own geometry for that row.
  for (const path of [
    '../../../apps/docs/src/web-svelte/ribbon.css',
    '../../../apps/docs/src/renderer/styles.css',
    '../../../apps/sheets/src/renderer/styles.css',
  ])
    expect(read(path), path).not.toMatch(/ribbon-tabs-(mac|win)/)
})

it("File is never taller than the row's controls", () => {
  // docs/spec/shell.md, The File row: a font with a tall natural line (Noto Sans CJK in
  // Firefox on Linux) centres File's label in 28 px instead of growing the row to 42 px
  const css = read('../src/file-menu.css')
  const rule =
    css.match(/\.gladoffice-file-menu > \.gladoffice-file-menu-trigger\s*\{([^}]*)\}/)?.[1] ?? ''
  expect(rule).toContain('font: 600 13px/normal')
  expect(rule).toContain('max-block-size: var(--control-height)')
  expect(rule).toContain('display: inline-flex')
  expect(rule).toContain('align-items: center')
})

it('Docs, Sheets and PDF ribbon tabs share one style', () => {
  // Docs is the reference (docs/spec/shell.md, Ribbon tabs).
  const css = read('../src/file-menu.css')
  // the tab's own rule, after the font variables it shares with File
  const rule = [...css.matchAll(/^\.gladoffice-ribbon-tab\s*\{([^}]*)\}/gm)].at(-1)?.[1] ?? ''
  expect(rule).toContain('height: var(--control-height)')
  expect(rule).toContain('font: 600 13px/normal')
  expect(css).toMatch(/\.gladoffice-ribbon-tab\.active::after\s*\{[^}]*var\(--accent\)/)
  // each editor's tab buttons (inside its {#each}) carry the shared class
  for (const [path, tab] of [
    ['../../../apps/docs/src/web-svelte/Ribbon.svelte', /<button\s+role="tab"[\s\S]*?<\/button/],
    [
      '../../../apps/pdf/src/app/components/ribbon/Ribbon.svelte',
      /<button\s+role="tab"[\s\S]*?<\/button/,
    ],
    ['../../../apps/sheets/src/chrome/Chrome.svelte', /\{#each tabs as tab[\s\S]*?<\/button/],
  ] as const)
    expect(read(path).match(tab)?.[0], path).toContain('gladoffice-ribbon-tab')
  // no editor keeps its own copy of the tab's look
  for (const path of [
    '../../../apps/docs/src/renderer/styles.css',
    '../../../apps/docs/src/web-svelte/ribbon.css',
  ])
    expect(read(path), path).not.toMatch(/\.ribbon-tab(\.active)?(:hover|::after)?\s*\{/)
  expect(read('../../../apps/sheets/src/renderer/styles.css')).not.toMatch(
    /\.ribbon-tabs > button:not\(\.qa-btn\)(\.active)?(:hover|::after)\s*\{/,
  )
})
