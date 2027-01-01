// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { flushSync, mount, unmount } from 'svelte'
import { parse } from 'svelte/compiler'
import { expect, it, vi } from 'vitest'
import type {} from '../src/file-menu-host'
import FileMenu from '../src/FileMenu.svelte'
import { loadFileMenuStrings } from '../src/strings-file-menu'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

it('every editor mounts the shared File menu', () => {
  const editors = [
    '../../../apps/docs/src/web-svelte/DocumentMenu.svelte',
    '../../../apps/sheets/src/chrome/Chrome.svelte',
    '../../../apps/pdf/src/web-svelte/PdfFileMenu.svelte',
    '../../../apps/code/src/CodeEditor.svelte',
    '../../../apps/music/src/MusicToolbar.svelte',
    '../../artboard/src/components/toolbar/TopBar.svelte',
    '../../../apps/svg/src/components/MenuBar/MenuBar.svelte',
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
    '../../../apps/svg/src/styles/global.css',
  ]) {
    // an exclusion (`:not(.gladoffice-file-menu-trigger)`) keeps a blanket rule off File
    const css = read(path).replace(/:not\([^)]*\)/g, '')
    expect(css, path).not.toMatch(/\.gladoffice-file-menu[^'"\n]*\s*\{/)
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
    ['../../../apps/music/src/MusicToolbar.svelte', 'FileMenu'],
    ['../../artboard/src/components/toolbar/TopBar.svelte', 'FileMenu'],
    ['../../../apps/svg/src/components/MenuBar/MenuBar.svelte', 'FileMenu'],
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

it('the File menu follows the language, and stays English when the language cannot be fetched', async () => {
  vi.doMock('../src/file-menu-locales/de', () => {
    throw new Error('Failed to fetch dynamically imported module')
  })
  // jsdom has no popovers
  HTMLElement.prototype.hidePopover ??= () => {}
  const target = document.body.appendChild(document.createElement('div'))
  const label = async (lang: string) => {
    const menu = mount(FileMenu, {
      target,
      props: { lang, onNew: () => {}, onOpen: () => {}, onSave: () => {}, onSaveAs: () => {} },
    })
    flushSync()
    await loadFileMenuStrings(lang)
    flushSync()
    const text = target.querySelector('.gladoffice-file-menu-trigger')!.textContent!.trim()
    await unmount(menu)
    return text
  }
  expect(await label('en')).toBe('File')
  expect(await label('fr')).toBe('Fichier')
  expect(await label('de')).toBe('File')
  vi.doUnmock('../src/file-menu-locales/de')
  target.remove()
})

it('every editor shows quick access right after File', () => {
  // docs/spec/shell.md, Quick access: the row's next element after File is the group
  const rows: [string, string, string][] = [
    ['../../../apps/docs/src/web-svelte/Ribbon.svelte', 'DocumentMenu', 'quickActions'],
    ['../../../apps/sheets/src/chrome/Chrome.svelte', 'FileMenu', 'QuickAccess'],
    ['../../../apps/pdf/src/app/components/ribbon/Ribbon.svelte', 'PdfFileMenu', 'QuickAccess'],
    ['../../../apps/code/src/CodeEditor.svelte', 'FileMenu', 'QuickAccess'],
    ['../../../apps/music/src/MusicToolbar.svelte', 'FileMenu', 'QuickAccess'],
    ['../../artboard/src/components/toolbar/TopBar.svelte', 'FileMenu', 'QuickAccess'],
    ['../../../apps/svg/src/components/MenuBar/MenuBar.svelte', 'FileMenu', 'QuickAccess'],
    ['../../image-editor/src/ImageTab.svelte', 'FileMenu', 'QuickAccess'],
  ]
  type Node = { type?: string; attributes?: unknown[]; fragment?: Node; nodes?: Node[] }
  const contains = (node: unknown, name: string): boolean =>
    JSON.stringify(node).includes(`"name":"${name}"`)
  for (const [path, menu, quick] of rows) {
    const ast = parse(read(path), { modern: true })
    let row: Node | undefined
    const walk = (node: unknown): void => {
      if (!node || typeof node !== 'object' || row) return
      const element = node as Node
      if (
        element.type === 'RegularElement' &&
        JSON.stringify(element.attributes ?? '').includes('gladoffice-file-row')
      )
        row = element
      for (const value of Object.values(node)) walk(value)
    }
    walk(ast.fragment)
    const children = (row!.fragment!.nodes ?? []).filter(
      (n) => n.type !== 'Text' && n.type !== 'Comment',
    )
    const at = children.findIndex((n) => contains(n, menu))
    expect(at, path).toBeGreaterThanOrEqual(0)
    // the File menu sits alone (or inside an {#if}); quick access is the very next element
    expect(contains(children[at], quick), path).toBe(false)
    expect(contains(children[at + 1], quick), path).toBe(true)
  }
  // Docs' slot renders the shared group
  const docs = read('../../../apps/docs/src/web-svelte/Docs.svelte')
  expect(docs).toMatch(/\{#snippet quickActions\(\)\}<QuickAccess/)
  // no editor keeps its own Undo or Redo buttons in its toolbar
  for (const path of [
    '../../../apps/pdf/src/app/components/ribbon/tabs/EditTab.svelte',
    '../../artboard/src/components/toolbar/TopBar.svelte',
    '../../../apps/music/src/MusicToolbar.svelte',
    '../../../apps/sheets/src/chrome/Chrome.svelte',
    '../../../apps/svg/src/components/MenuBar/MenuBar.svelte',
    '../../../apps/svg/src/components/Toolbar/Toolbar.svelte',
  ])
    expect(read(path), path).not.toMatch(/Undo2|qa-btn|t\('undo'\)|controller\.undo\(\)\}\s*>/)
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
    /\.ribbon-tabs > button(\.active)?(:hover|::after)\s*\{/,
  )
})

it("the File menu's box rules outrank an editor's scoped reset", () => {
  // `.gladoffice-artboard * { margin: 0; padding: 0; border: 0 solid }` has one class's
  // specificity; a one-class rule here would tie with it and lose whenever the reset loads
  // later (Slides' separators lost their 4px 6px margin; docs/spec/shell.md, File menu).
  const css = read('../src/file-menu.css').replace(/\/\*[\s\S]*?\*\//g, '')
  const weak: string[] = []
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/(^|;|\s)(margin|padding|border)[a-z-]*\s*:/.test(body!)) continue
    for (const selector of selectors!.split(',').map((part) => part.trim())) {
      if (!/gladoffice-(file-menu|quick-access)/.test(selector)) continue
      // classes, attributes and pseudo-classes (not pseudo-elements)
      const count = selector.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:)[\w-]+/g)?.length ?? 0
      if (count < 2) weak.push(selector)
    }
  }
  expect(weak).toEqual([])
})

it("the File menu's focus rings outrank an editor's keyboard focus rule", () => {
  // Artboard's `.gladoffice-artboard .artboard-root :where(button, …):focus-visible` draws a
  // 2px accent ring at (0,3,0); a focus rule here at the same weight lost to it by load order
  // in Slides (docs/spec/shell.md, File menu).
  const css = read('../src/file-menu.css').replace(/\/\*[\s\S]*?\*\//g, '')
  const weak: string[] = []
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/(^|;|\s)outline[a-z-]*\s*:/.test(body!)) continue
    // commas outside parentheses separate selectors
    for (const selector of selectors!.split(/,(?![^(]*\))/).map((part) => part.trim())) {
      if (!/gladoffice-(file-menu|quick-access)/.test(selector) || !/:focus/.test(selector))
        continue
      const classes =
        selector.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:)(?!is\b|where\b)[\w-]+/g)?.length ?? 0
      const elements = /:is\(/.test(selector) ? 1 : 0
      if (classes < 3 || (classes === 3 && elements === 0)) weak.push(selector)
    }
  }
  expect(weak).toEqual([])
})

it('File lists New, then New from X…, then New from template…', () => {
  // docs/spec/shell.md, Shared editor File menu: New from X… directly under New
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  const labels = (offer: NonNullable<typeof globalThis.gladofficeFileMenu>) => {
    globalThis.gladofficeFileMenu = offer
    const target = document.createElement('div')
    document.body.append(target)
    const menu = mount(FileMenu, {
      target,
      props: { lang: 'en', onOpen() {}, onSave() {}, onSaveAs() {} },
    })
    flushSync()
    const rows = [...target.querySelectorAll('.gladoffice-file-menu-panel')[0]!.children]
      .filter((row) => row.getAttribute('role') !== 'separator')
      .map((row) => row.textContent!.replace(/\s*(Ctrl\+|⌘).*$/, '').trim())
    unmount(menu)
    target.remove()
    globalThis.gladofficeFileMenu = undefined
    return rows.slice(0, 4)
  }
  expect(labels({ app: false, fromTemplate: true, newFrom: 'imageLibrary', openWith: [] })).toEqual(
    ['New', 'New from image library…', 'New from template…', 'Open…'],
  )
  expect(
    labels({ app: false, fromTemplate: false, newFrom: 'asset', openWith: [] }).slice(0, 3),
  ).toEqual(['New', 'New from asset…', 'Open…'])
  expect(labels({ app: false, fromTemplate: true, openWith: [] }).slice(0, 3)).toEqual([
    'New',
    'New from template…',
    'Open…',
  ])
})

it('File lists Version history after Rename, except in a viewer', () => {
  // docs/spec/version-history.md, The File menu row
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  const rows = (viewer: boolean, versionHistory?: string) => {
    globalThis.gladofficeFileMenu = {
      app: false,
      fromTemplate: false,
      openWith: [],
      ...(versionHistory ? { versionHistory } : {}),
    }
    const target = document.body.appendChild(document.createElement('div'))
    const menu = mount(FileMenu, {
      target,
      props: { lang: 'en', viewer, onOpen() {}, onSave() {}, onSaveAs() {} },
    })
    flushSync()
    const found = [...target.querySelectorAll<HTMLElement>('[data-command]')]
    const list = found.map((row) => row.dataset.command)
    const history = found.find((row) => row.dataset.command === 'file-menu.versions')
    let asked = 0
    const count = () => asked++
    window.addEventListener('gladoffice-version-history-request', count)
    history?.click()
    window.removeEventListener('gladoffice-version-history-request', count)
    const label = history?.textContent?.trim()
    unmount(menu)
    target.remove()
    globalThis.gladofficeFileMenu = undefined
    return { list, asked, label }
  }
  // the shell names the row in the interface language (its offer), so it holds no string
  const editor = rows(false, 'Historique des versions…')
  expect(editor.list.slice(-2)).toEqual(['file-menu.rename', 'file-menu.versions'])
  expect(editor.label).toBe('Historique des versions…')
  expect(editor.asked).toBe(1)
  expect(rows(true, 'Version history…').list).not.toContain('file-menu.versions')
  // without the shell's offer (an editor on its own), no row
  expect(rows(false).list).not.toContain('file-menu.versions')
})

it('File lists Save with note after Save As only for a document in a git folder', () => {
  // docs/spec/git-folder.md, Save with note
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  const rows = (saveWithNote?: string) => {
    globalThis.gladofficeFileMenu = {
      app: true,
      fromTemplate: false,
      openWith: [],
      ...(saveWithNote ? { saveWithNote } : {}),
    }
    const target = document.body.appendChild(document.createElement('div'))
    const menu = mount(FileMenu, {
      target,
      props: { lang: 'en', viewer: false, onOpen() {}, onSave() {}, onSaveAs() {} },
    })
    flushSync()
    const found = [...target.querySelectorAll<HTMLElement>('[data-command]')]
    const list = found.map((row) => row.dataset.command)
    let asked = 0
    const count = () => asked++
    window.addEventListener('gladoffice-save-with-note-request', count)
    found.find((row) => row.dataset.command === 'file-menu.save-with-note')?.click()
    window.removeEventListener('gladoffice-save-with-note-request', count)
    unmount(menu)
    target.remove()
    globalThis.gladofficeFileMenu = undefined
    return { list, asked }
  }
  const inFolder = rows('Save with note…')
  const at = inFolder.list.indexOf('file-menu.saveAs')
  expect(inFolder.list[at + 1]).toBe('file-menu.save-with-note')
  expect(inFolder.asked).toBe(1)
  expect(rows().list).not.toContain('file-menu.save-with-note')
})

it('File lists Inspect document after Version history when the shell offers it', () => {
  // docs/spec/office-hidden-data.md, Editors
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  const rows = (inspectDocument?: string) => {
    globalThis.gladofficeFileMenu = {
      app: false,
      fromTemplate: false,
      openWith: [],
      versionHistory: 'Version history…',
      ...(inspectDocument ? { inspectDocument } : {}),
    }
    const target = document.body.appendChild(document.createElement('div'))
    const menu = mount(FileMenu, {
      target,
      props: { lang: 'en', onOpen() {}, onSave() {}, onSaveAs() {} },
    })
    flushSync()
    const found = [...target.querySelectorAll<HTMLElement>('[data-command]')]
    const list = found.map((row) => row.dataset.command)
    const row = found.find((item) => item.dataset.command === 'file.inspect-document')
    let asked = 0
    const count = () => asked++
    window.addEventListener('gladoffice-inspect-document-request', count)
    row?.click()
    window.removeEventListener('gladoffice-inspect-document-request', count)
    const label = row?.textContent?.trim()
    unmount(menu)
    target.remove()
    globalThis.gladofficeFileMenu = undefined
    return { list, asked, label }
  }
  const offered = rows('Inspecter le document…')
  expect(offered.list.slice(-2)).toEqual(['file-menu.versions', 'file.inspect-document'])
  expect(offered.label).toBe('Inspecter le document…')
  expect(offered.asked).toBe(1)
  expect(rows().list).not.toContain('file.inspect-document')
})

it('Publish as article follows the offer, asks the shell, and waits for Save As', () => {
  // docs/spec/site-content.md, 12
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  const row = (canSaveAs: boolean, offer: object) => {
    globalThis.gladofficeFileMenu = { app: false, fromTemplate: false, openWith: [], ...offer }
    const target = document.body.appendChild(document.createElement('div'))
    const props = { lang: 'en' as const, canSaveAs, onOpen() {}, onSave() {}, onSaveAs() {} }
    const menu = mount(FileMenu, { target, props })
    flushSync()
    const found = target.querySelector<HTMLButtonElement>('[data-command="file.publish-article"]')
    let asked = 0
    const count = () => asked++
    window.addEventListener('gladoffice-publish-article-request', count)
    found?.click()
    window.removeEventListener('gladoffice-publish-article-request', count)
    unmount(menu)
    target.remove()
    globalThis.gladofficeFileMenu = undefined
    return found && { label: found.textContent?.trim(), disabled: found.disabled, asked }
  }
  const offer = { publishArticle: 'Publish as article…' }
  expect(row(true, offer)).toEqual({ label: 'Publish as article…', disabled: false, asked: 1 })
  expect(row(false, offer)).toMatchObject({ disabled: true, asked: 0 })
  expect(row(true, {})).toBeNull()
})

it('Inspect document is disabled while Save As is', () => {
  // docs/spec/office-hidden-data.md, Editors: it reads the capture Save As would write
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  const disabled = (canSaveAs: boolean) => {
    globalThis.gladofficeFileMenu = {
      app: false,
      fromTemplate: false,
      openWith: [],
      inspectDocument: 'Inspect document…',
    }
    const target = document.body.appendChild(document.createElement('div'))
    const menu = mount(FileMenu, {
      target,
      props: { lang: 'en', canSaveAs, onOpen() {}, onSave() {}, onSaveAs() {} },
    })
    flushSync()
    const row = target.querySelector<HTMLButtonElement>('[data-command="file.inspect-document"]')
    const result = row?.disabled
    unmount(menu)
    target.remove()
    globalThis.gladofficeFileMenu = undefined
    return result
  }
  expect(disabled(false)).toBe(true)
  expect(disabled(true)).toBe(false)
})

it('a File row without its own colour draws its line in the border token', () => {
  // docs/spec/shell.md, The File row: currentColor drew a near-black line (Audio, light)
  const css = read('../src/file-menu.css')
  const fallback = css.match(/:where\(\.gladoffice-file-row\)\s*\{([^}]*)\}/)?.[1] ?? ''
  expect(fallback).toContain('border-bottom-color: var(--border)')
  // the shared geometry rule leaves the colour to the editors
  const rule = css.match(/\.gladoffice-file-row\.gladoffice-file-row\s*\{([^}]*)\}/)?.[1] ?? ''
  expect(rule).not.toContain('border-bottom-color')
  expect(rule).not.toMatch(/border-bottom\s*:/)
})

it('File menu and its submenu keep the 8 px margin at phone width', () => {
  // docs/spec/shell.md, Menus stay in the window: the submenu sat flush with the right edge
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  const width = window.innerWidth
  const height = window.innerHeight
  Object.assign(window, { innerWidth: 390, innerHeight: 844 })
  const size = Object.getOwnPropertyDescriptors(HTMLElement.prototype)
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => 230,
  })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => 100,
  })
  globalThis.gladofficeFileMenu = { app: false, fromTemplate: false, openWith: [] }
  const target = document.createElement('div')
  document.body.append(target)
  const menu = mount(FileMenu, {
    target,
    props: {
      lang: 'en',
      onOpen() {},
      onSave() {},
      onSaveAs() {},
      extraItems: [
        { label: 'Export', onSelect() {}, children: [{ label: 'HTML', onSelect() {} }] },
      ],
    },
  })
  flushSync()
  const trigger = target.querySelector<HTMLElement>('.gladoffice-file-menu-trigger')!
  trigger.getBoundingClientRect = () => new DOMRect(8, 6, 60, 30)
  trigger.click()
  flushSync()
  const [panel, child] = target.querySelectorAll<HTMLElement>('.gladoffice-file-menu-panel')
  const owner = target.querySelector<HTMLElement>('[data-submenu]')!
  owner.getBoundingClientRect = () => new DOMRect(8, 317, 230, 32)
  owner.click()
  flushSync()
  expect(parseFloat(panel!.style.left)).toBeGreaterThanOrEqual(8)
  const left = parseFloat(child!.style.left)
  expect(left).toBeGreaterThanOrEqual(8)
  expect(left + 230).toBeLessThanOrEqual(390 - 8)
  expect(parseFloat(child!.style.top) + 100).toBeLessThanOrEqual(844 - 8)
  unmount(menu)
  target.remove()
  globalThis.gladofficeFileMenu = undefined
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', size.offsetWidth!)
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', size.offsetHeight!)
  Object.assign(window, { innerWidth: width, innerHeight: height })
})

it('File lists Open folder… under Open only when the shell offers it', () => {
  // docs/spec/shell.md, New and Open with › Open folder… (the desktop app only)
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  const rows = (openFolder?: string) => {
    globalThis.gladofficeFileMenu = {
      app: true,
      fromTemplate: false,
      openWith: [],
      ...(openFolder ? { openFolder } : {}),
    }
    const target = document.body.appendChild(document.createElement('div'))
    const menu = mount(FileMenu, {
      target,
      props: { lang: 'en', onOpen() {}, onSave() {}, onSaveAs() {} },
    })
    flushSync()
    const found = [...target.querySelectorAll<HTMLElement>('[data-command]')]
    const row = found.find((item) => item.dataset.command === 'file-menu.openFolder')
    let asked = 0
    const count = () => asked++
    window.addEventListener('gladoffice-open-folder-request', count)
    row?.click()
    window.removeEventListener('gladoffice-open-folder-request', count)
    const result = {
      list: found.map((item) => item.dataset.command),
      label: row?.textContent?.trim(),
      asked,
    }
    unmount(menu)
    target.remove()
    globalThis.gladofficeFileMenu = undefined
    return result
  }
  const desktop = rows('Ouvrir un dossier…')
  const open = desktop.list.indexOf('file-menu.open')
  expect(desktop.list[open + 1]).toBe('file-menu.openFolder')
  expect(desktop.label).toBe('Ouvrir un dossier…')
  expect(desktop.asked).toBe(1)
  // a browser's shell offers none: no row
  expect(rows().list).not.toContain('file-menu.openFolder')
})

it('File lists Google Drive under Open and Save As only when the shell offers it', () => {
  // docs/spec/cloud-storage.md, 2
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  const asked: string[] = []
  const hear = (event: Event) => void asked.push(event.type)
  const requests = ['gladoffice-open-from-cloud-request', 'gladoffice-save-to-cloud-request']
  for (const request of requests) window.addEventListener(request, hear)
  const rows = (cloud?: { open: string; save: string }) => {
    globalThis.gladofficeFileMenu = {
      app: false,
      fromTemplate: false,
      openWith: [],
      ...(cloud ? { cloud } : {}),
    }
    const target = document.body.appendChild(document.createElement('div'))
    const menu = mount(FileMenu, {
      target,
      props: { lang: 'en', onOpen() {}, onSave() {}, onSaveAs() {} },
    })
    flushSync()
    const found = [...target.querySelectorAll<HTMLElement>('[data-command]')]
    for (const row of found) if (row.dataset.command?.endsWith('Cloud')) row.click()
    unmount(menu)
    target.remove()
    globalThis.gladofficeFileMenu = undefined
    return found.map((row) => row.dataset.command)
  }
  const list = rows({ open: 'Open from', save: 'Save to' })
  expect(list[list.indexOf('file-menu.open') + 1]).toBe('file-menu.openFromCloud')
  expect(list[list.indexOf('file-menu.saveAs') + 1]).toBe('file-menu.saveToCloud')
  expect(asked).toEqual(requests)
  expect(rows().join()).not.toContain('Cloud')
  for (const request of requests) window.removeEventListener(request, hear)
})

it('a File menu row keeps its element when opening the menu adds rows above it', () => {
  // docs/spec/command-search.md, The spotlight: the row command search shows is the row that
  // stays spotlit; the shell's offer is read again as the menu opens and may add rows
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
  globalThis.gladofficeFileMenu = { app: false, fromTemplate: false, openWith: [] }
  const target = document.body.appendChild(document.createElement('div'))
  const menu = mount(FileMenu, {
    target,
    props: { lang: 'en', onOpen() {}, onSave() {}, onSaveAs() {} },
  })
  flushSync()
  const saveAs = target.querySelector('[data-command="file-menu.saveAs"]')!
  globalThis.gladofficeFileMenu = { app: false, fromTemplate: true, newFrom: 'asset', openWith: [] }
  target.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
  flushSync()
  expect(target.querySelector('[data-command="file-menu.saveAs"]')).toBe(saveAs)
  expect(saveAs.getAttribute('data-command')).toBe('file-menu.saveAs')
  unmount(menu)
  target.remove()
  globalThis.gladofficeFileMenu = undefined
})
