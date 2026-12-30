// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The words only parts loaded on use show (docs/spec/image-editor.md, Budgets).
import { waitFor } from '@testing-library/svelte'
import type { CommandSearchSource } from '@gladoffice/ui/command-search'
import { beforeEach, expect, it, vi } from 'vitest'
import { pictureReasonKey, pictureReasons } from '../src/batch/batch'
import { onUse } from '../src/late/on-use'
import german from '../src/locales/de'
import { PACKS } from '../src/packs'
import { select } from '../src/packs/select'
import { BUILTIN } from '../src/tools/registry'
import { found, mountEditor, press, stubBrowser } from './harness'

const french = vi.hoisted(() => ({ arrive: () => {} }))
vi.mock('../src/locales/fr', async (original) => {
  await new Promise<void>((done) => (french.arrive = done))
  return original()
})
vi.mock('../src/locales/ja', () => Promise.reject(new Error('offline')))
beforeEach(stubBrowser)

it('a late part has its words before its language arrives, after it, on a live switch and offline', async () => {
  const { $, rerender } = mountEditor({ packs: [select] })
  await rerender({ lang: () => 'fr' })
  await press('c')
  const swap = await found($, '.pe-field ~ button[title]')
  expect(swap.title).toBe('Swap width and height')
  french.arrive()
  await waitFor(() => expect(swap.title).toBe('Permuter largeur et hauteur'))
  await rerender({ lang: () => 'de' })
  await waitFor(() => expect(swap.title).toBe(german.swapSides))
  await rerender({ lang: () => 'ja' })
  await waitFor(() => expect(swap.title).toBe('Swap width and height'))
})

it('command search knows the English of an on-use word on its first opening', async () => {
  const { component, root, rerender } = mountEditor()
  await rerender({ lang: () => 'de' })
  await waitFor(() => expect(root.querySelector('.pe-rail')?.ariaLabel).toBe(german.tools))
  const control = root.appendChild(document.createElement('button'))
  control.dataset.command = 'image.test'
  control.ariaLabel = german.swapSides
  const { search } = component as unknown as { search(): Promise<CommandSearchSource> }
  const commands = await (await search()).commands()
  expect(commands.find((c) => c.id === 'image.test')?.nameEn).toBe('Swap width and height')
})

const sources = Object.entries(
  import.meta.glob<string>(['../src/**/*.{ts,svelte}', '!../src/**/locales/*'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)
const ON_USE = `['"](?:${Object.keys(onUse).join('|')})['"]`

/** the modules of the tab's first open: what its static imports reach */
function firstOpenModules() {
  const text = new Map(sources)
  const found = new Set<string>()
  const add = (path: string) => {
    if (found.has(path) || !text.has(path)) return
    found.add(path)
    for (const [, target] of text
      .get(path)!
      .matchAll(/^\s*(?:import|export)\s(?!type\b)(?:[^'";]*?\sfrom\s)?'(\.[^']+)'/gm)) {
      const base = new URL(target!, `file:///${path.replace('../', '')}`).pathname.slice(1)
      for (const end of ['', '.ts', '/index.ts']) add(`../${base}${end}`)
    }
  }
  add('../src/shell.svelte.ts')
  return [...found].map((path) => [path, text.get(path)!] as const)
}

it('the first open names no on-use word', () => {
  const shown = [...BUILTIN, ...PACKS.flatMap((p) => [...p.tools, ...(p.modes ?? [])])].map(
    (def) => def.name,
  )
  expect(shown.length).toBeGreaterThan(30)
  expect(shown.filter((name) => name in onUse)).toEqual([])
  const modules = firstOpenModules()
  expect(modules.length).toBeGreaterThan(50)
  expect(modules.some(([path]) => path.endsWith('/late/words.ts'))).toBe(false)
  // a pack's commands and the key table only list names, which the menus and the lists show
  const lists = /\/src\/(?:packs\/.*|keys)\.ts$/
  const named = new RegExp(
    `(?:\\bt|\\b(?:begin|edit|structural|selectionStep))\\(\\s*${ON_USE}`,
    'g',
  )
  expect(
    modules
      .filter(([path]) => !lists.test(path))
      .flatMap(([path, text]) => (text.match(named) ?? []).map((use) => `${path}: ${use}`)),
  ).toEqual([])
})

it('why a picture was skipped is worded without the editor', async () => {
  const say = await pictureReasons('en')
  for (const name of ['HeicUnsupported', 'JxlUnsupported', 'RawNoPreview', 'Error'])
    expect(pictureReasonKey({ name }) in onUse, name).toBe(false)
  expect(say(new Error('too large'))).toBe('This file cannot be read as an image.')
})

it('what shows a name by its key imports late/words.ts', () => {
  const readers = [
    'HistoryPanel.svelte',
    'ShortcutsDialog.svelte',
    'editor/menu-rows.ts',
    'editor/PopupMenus.svelte',
    'editor/command-search.ts',
    'editor/on-use.ts',
    'packs/on-use.ts',
    'agent/apply.ts',
    'agent/read.ts',
    'agent/surface.ts',
  ]
  const text = new Map(sources)
  expect(readers.filter((path) => !text.get(`../src/${path}`)?.includes("late/words'"))).toEqual([])
})

it('every module that shows an on-use word imports late/words.ts', () => {
  const word = new RegExp(ON_USE)
  const shows = sources.filter(
    ([path, text]) => !path.includes('/agent/') && word.test(text) && /\bt\(/.test(text),
  )
  expect(shows.length).toBeGreaterThan(30)
  expect(shows.filter(([, text]) => !text.includes("late/words'")).map(([path]) => path)).toEqual(
    [],
  )
})
