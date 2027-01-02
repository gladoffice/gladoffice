// SPDX-License-Identifier: Apache-2.0
import { documentEdits } from '@gladoffice/platform/document-edits'
import { existsSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import type { DocsHost } from '../src/web/host'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import Docs from '../src/web-svelte/Docs.svelte'
import { docsPanels } from '../src/web-svelte/docs-panels'

// editors.md (Docs, First open): side panels load when they first open, the Ask AI popover
// once an AI provider is configured; Find stays.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const panelFiles = [
  ...source('../src/web-svelte/docs-panels.ts').matchAll(/import\('\.\/(\w+)\.svelte'\)/g),
].map((match) => match[1]!)

const edits = documentEdits({ onDirty() {} })
const docsHost = () =>
  ({
    edits,
    changed: edits.changed,
    nobody: edits.nobody,
    initialFile: null,
    ready: () => () => {},
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    requestSave: vi.fn(),
    requestOpen: vi.fn(),
    requestNew: vi.fn(),
    openCopy: vi.fn(async () => {}),
    exportFile: vi.fn(async () => true),
    pickComparisonFile: async () => null,
    pickImage: async () => null,
    saveImageAs: async () => ({ ok: false }),
  }) satisfies DocsHost

const cleanups: (() => Promise<void>)[] = []
beforeEach(() => {
  setModuleLang('en')
  localStorage.clear()
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      status: 'loaded',
      ready: Promise.resolve(),
      check: () => true,
    }),
  })
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('a panel loads when it first opens and shows the same content once loaded', async () => {
  expect(docsPanels.navigation.component).toBeUndefined()
  const host = docsHost()
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: DocumentController
  const instance = mount(Docs, {
    target,
    props: { host, lang: 'en', onReady: (value: DocumentController) => (controller = value) },
  })
  cleanups.push(async () => {
    await unmount(instance)
    target.remove()
  })
  flushSync()
  await vi.waitFor(() => expect(controller.sections.length).toBeGreaterThan(0), {
    timeout: 15_000,
  })
  controller.setShowFind(true)
  flushSync()
  expect(target.querySelector('.find-input')).not.toBeNull()
  controller.setShowFind(false)
  controller.ribbonActions.onShowRuler(true)
  flushSync()
  expect(target.querySelector('.ruler')).toBeNull()
  await vi.waitFor(() => expect(target.querySelectorAll('.ruler-num').length).toBeGreaterThan(0))
  controller.ribbonActions.onShowRuler(false)
  const panel = () => target.querySelector('.nav-pane')?.outerHTML
  controller.setShowNav(true)
  flushSync()
  // not in the first open: it comes when the pane first opens
  expect(panel()).toBeUndefined()
  await vi.waitFor(() => expect(panel()).toBeDefined(), { timeout: 15_000 })
  expect(docsPanels.navigation.component).toBeDefined()
  const first = panel()
  controller.setShowNav(false)
  flushSync()
  expect(panel()).toBeUndefined()
  // a second open shows it at once, the same
  controller.setShowNav(true)
  flushSync()
  expect(panel()).toBe(first)
  // without an AI provider the Ask AI popover never loads
  expect(docsPanels.ask.component).toBeUndefined()
}, 60_000)

it('the Ask AI popover loads only once an AI provider is configured', async () => {
  expect(docsPanels.ask.component).toBeUndefined()
  const host = docsHost()
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: DocumentController
  const instance = mount(Docs, {
    target,
    props: {
      host,
      lang: 'en',
      aiAvailable: true,
      onReady: (value: DocumentController) => (controller = value),
    },
  })
  cleanups.push(async () => {
    await unmount(instance)
    target.remove()
  })
  flushSync()
  await vi.waitFor(() => expect(controller.sections.length).toBeGreaterThan(0), {
    timeout: 15_000,
  })
  await vi.waitFor(() => expect(docsPanels.ask.component).toBeDefined(), { timeout: 15_000 })
}, 60_000)

// after the test above, which needs the panels not yet loaded
it('no first-open module imports a side panel statically', () => {
  expect(panelFiles.length).toBe(Object.keys(docsPanels).length)
  for (const file of ['../src/web-svelte/Docs.svelte', '../src/web/mount.ts']) {
    const text = source(file)
    for (const pane of panelFiles)
      expect(text, `${file} imports ${pane}`).not.toMatch(
        new RegExp(`^\\s*import \\w+ from '\\./${pane}\\.svelte'`, 'm'),
      )
  }
})

it('the Markdown toolbar, shown when a Markdown file opens, loads Select while idle', () => {
  // its style field is LazySelect (docs/spec/shell.md, Selects are our own)
  const text = source('../src/web-svelte/MarkdownTools.svelte')
  expect(text).toMatch(/^\s*import LazySelect from '@gladoffice\/ui\/svelte\/LazySelect\.svelte'/m)
  expect(text).not.toMatch(/^\s*import \w+ from '@gladoffice\/ui\/svelte\/Select\.svelte'/m)
})

it('each side panel loads as the very component it was before', async () => {
  for (const [key, part] of Object.entries(docsPanels)) {
    const file = panelFiles[Object.keys(docsPanels).indexOf(key)]!
    const module = (await import(`../src/web-svelte/${file}.svelte`)) as { default: unknown }
    expect(await part.load(), key).toBe(module.default)
    expect(part.component, key).toBe(module.default)
  }
})

it('Docs first open keeps assistant tools out of the static imports', () => {
  const seen = new Set<string>()
  const here = import.meta.url
  const core = new URL('../../../packages/docs-core/src/', here)
  const imports = /^\s*(?:import|export)\s+(?!type\b)(?:([^'";]*?)\s+from\s+)?['"]([^'"]+)['"]/gm
  function visit(file: URL) {
    if (seen.has(file.href)) return
    seen.add(file.href)
    for (const [, names, spec] of source(file.href).matchAll(imports)) {
      if (names && /^\{[^}]*\}$/.test(names) && !/[{,]\s*(?!type\b)\w/.test(names)) continue
      const path = spec!.startsWith('@gladoffice/docs-core/')
        ? new URL(spec!.slice('@gladoffice/docs-core/'.length), core)
        : spec!.startsWith('.')
          ? new URL(spec!, file)
          : null
      if (!path) continue
      const next = ['', '.ts', '.svelte.ts', '.svelte', '/index.ts']
        .map((ext) => new URL(path.href + ext))
        .find((url) => /\.(ts|svelte)$/.test(url.href) && existsSync(url))
      if (next) visit(next)
    }
  }
  visit(new URL('../src/web/mount.ts', here))
  expect(seen.has(new URL('ai/ops.ts', core).href)).toBe(false)
  expect(
    [...seen].filter((path) =>
      /\/ai\/(agent-surface|store-access|page-setup|note-ops|after-text|hf-access|lang-directive)\.ts$/.test(
        path,
      ),
    ),
  ).toEqual([])
  // the first comes with a Markdown file's session, the other with Accept All or Reject All
  expect(
    [...seen].filter((path) => /\/(markdown-keymap|settle-elsewhere)\.ts$/.test(path)),
  ).toEqual([])
})
