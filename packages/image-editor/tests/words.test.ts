// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The words only parts loaded on use show (docs/spec/image-editor.md, Budgets).
import { waitFor } from '@testing-library/svelte'
import type { CommandSearchSource } from '@gladoffice/ui/command-search'
import { beforeEach, expect, it, vi } from 'vitest'
import { ADJUSTMENTS } from '../src/adjust/registry'
import { FILTERS, imageOps } from '../src/agent/catalog'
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

it('names the first open, the history or the agent reads are not on-use words', () => {
  const names = [
    ...BUILTIN,
    ...PACKS.flatMap((p) => [...p.tools, ...p.commands, ...p.panels, ...(p.modes ?? [])]),
    ...ADJUSTMENTS,
    ...FILTERS,
    ...imageOps(true),
  ].map((def) => def.name)
  expect(names.length).toBeGreaterThan(200)
  expect(names.filter((name) => name in onUse)).toEqual([])
  const step = `\\b(?:begin|edit|structural|selectionStep|name)\\(\\s*${ON_USE}`
  // the agent also picks a step's name with a return or a ternary (labelOf, agent/apply.ts)
  const picked = `(?:return|\\s[?:]) ${ON_USE}`
  const wrong = sources.flatMap(([path, text]) => [
    ...(text.match(new RegExp(step, 'g')) ?? []),
    ...(path.includes('/agent/') ? (text.match(new RegExp(picked, 'g')) ?? []) : []),
  ])
  expect(wrong).toEqual([])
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
