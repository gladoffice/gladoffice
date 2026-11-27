// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/font-embedding.md, 2 and 3: the shared Embed fonts row and list.
import { cleanup, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import type { FontEmbedSetting, FontEmbedState } from '@gladoffice/platform/font-embed'
import FontEmbedList from '../src/FontEmbedList.svelte'
import FontScopeChoice from '../src/FontScopeChoice.svelte'
import { FONT_EMBED_STRINGS } from '../src/embed-strings'

const f = vi.hoisted(() => ({
  listAllDeviceFonts: vi.fn(),
  familyStatus: vi.fn(),
}))
vi.mock('../src/device', () => ({ listAllDeviceFonts: f.listAllDeviceFonts }))
vi.mock('../src/embed', () => ({ familyStatus: f.familyStatus }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const row = (
  family: string,
  status: FontEmbedState['rows'][number]['status'],
  selectable: boolean,
  checked = false,
  star = false,
) => ({ family, status, selectable, checked, star, styles: ['regular' as const] })

const state = (embed: boolean): FontEmbedState => ({
  rows: [
    row('Lora', 'hosted', true, true),
    row('Brand Sans', 'stored', true, true),
    row('Gill Sans', 'device', true, false, true),
    row('Futura', 'no-access', false),
    row('Calibri', 'metric-only', false),
    row('Nowhere', 'missing', false),
  ],
  setting: { embed, scope: 'characters', families: null },
})

it('the font list draws statuses, the star footnote and the scope choice', async () => {
  const changes: FontEmbedSetting[] = []
  // every string goes through the host's translate function
  const t = vi.fn((source: string) => `[${source}]`)
  const { container } = render(FontEmbedList, {
    embedding: state(false),
    onChange: (setting: FontEmbedSetting) => changes.push(setting),
    t,
  })
  const embed = container.querySelector<HTMLInputElement>('.font-embed-switch input')!
  expect(embed.getAttribute('role')).toBe('switch')
  expect(embed.checked).toBe(false)
  expect(container.querySelector('.font-embed-switch')!.textContent).toContain('[Embed fonts]')
  // off: no list
  expect(container.querySelector('.font-embed-rows')).toBeNull()

  embed.click()
  flushSync()
  expect(changes.at(-1)).toEqual({ embed: true, scope: 'characters', families: null })
  const rows = [...container.querySelectorAll<HTMLElement>('.font-embed-row')]
  expect(rows.map((r) => r.dataset.family)).toEqual([
    'Lora',
    'Brand Sans',
    'Gill Sans',
    'Futura',
    'Calibri',
    'Nowhere',
  ])
  const box = (family: string) =>
    container.querySelector<HTMLInputElement>(`.font-embed-row[data-family="${family}"] input`)!
  // hosted and stored checked by default; device selectable, unchecked and starred
  expect([box('Lora').checked, box('Brand Sans').checked, box('Gill Sans').checked]).toEqual([
    true,
    true,
    false,
  ])
  expect(box('Gill Sans').disabled).toBe(false)
  for (const family of ['Futura', 'Calibri', 'Nowhere']) expect(box(family).disabled).toBe(true)
  expect(container.querySelector('[data-family="Gill Sans"] .font-embed-star')!.textContent).toBe(
    '*',
  )
  expect(container.querySelectorAll('.font-embed-star')).toHaveLength(1)
  // each greyed row says why; the label names its checkbox
  const status = (family: string) =>
    container.querySelector(`[data-family="${family}"] .font-embed-status`)?.textContent
  expect(status('Lora')).toBe('[GladOffice font]')
  expect(status('Brand Sans')).toBe('[Embedded in this file]')
  expect(status('Calibri')).toBe('[Drawn with a compatible font; not embedded]')
  expect(status('Nowhere')).toBe('[Not installed on this device]')
  expect(container.querySelector<HTMLLabelElement>('[data-family="Lora"] label')!.htmlFor).toBe(
    box('Lora').id,
  )
  // one footnote, with its details
  const footnotes = container.querySelectorAll('.font-embed-footnote')
  expect(footnotes).toHaveLength(1)
  expect(footnotes[0]!.textContent).toContain(
    '[* Probably not an open font. You are responsible for having the right to embed it.]',
  )
  expect(footnotes[0]!.textContent).toContain(
    'Word and PowerPoint may then open the file read-only',
  )

  // a checkbox stores the explicit list
  box('Gill Sans').click()
  flushSync()
  expect(changes.at(-1)!.families).toEqual(['Lora', 'Brand Sans', 'Gill Sans'])
  box('Lora').click()
  flushSync()
  expect(changes.at(-1)!.families).toEqual(['Brand Sans', 'Gill Sans'])

  // How much of each font: the setting's scope, Used characters for a document
  const scopes = [...container.querySelectorAll<HTMLInputElement>('.font-scope input')]
  expect(scopes.map((input) => [input.value, input.checked])).toEqual([
    ['font', false],
    ['slices', false],
    ['characters', true],
  ])
  scopes[1]!.click()
  flushSync()
  expect(changes.at(-1)).toEqual({
    embed: true,
    scope: 'slices',
    families: ['Brand Sans', 'Gill Sans'],
  })

  // the access button asks from the click, then the row becomes a device row
  f.listAllDeviceFonts.mockResolvedValueOnce([{ family: 'Futura' }])
  f.familyStatus.mockResolvedValueOnce('device')
  const access = container.querySelector<HTMLButtonElement>(
    '[data-family="Futura"] .font-embed-access',
  )!
  expect(access.textContent).toBe("[Allow access to this device's fonts]")
  access.click()
  expect(f.listAllDeviceFonts).toHaveBeenCalledOnce()
  await vi.waitFor(() =>
    expect(container.querySelector<HTMLElement>('[data-family="Futura"]')!.dataset.status).toBe(
      'device',
    ),
  )
  expect(box('Futura').disabled).toBe(false)
  expect(box('Futura').checked).toBe(false)
  expect(container.querySelector('[data-family="Futura"] .font-embed-star')).not.toBeNull()

  // every string it drew is listed for the hosts
  for (const [source] of t.mock.calls) expect(FONT_EMBED_STRINGS).toContain(source)
})

it('without the switch row the list always shows (the SVG export)', () => {
  const { container } = render(FontEmbedList, {
    embedding: state(false),
    onChange: () => {},
    switchRow: false,
    scopeOption: false,
  })
  expect(container.querySelector('.font-embed-switch')).toBeNull()
  expect(container.querySelectorAll('.font-embed-row')).toHaveLength(6)
  expect(container.querySelector('.font-scope')).toBeNull()
})

it('the list says so while the fonts are read', () => {
  const { container } = render(FontEmbedList, {
    embedding: undefined,
    onChange: () => {},
    switchRow: false,
  })
  expect(container.querySelector('.font-embed-note')!.textContent).toBe('Reading the fonts…')
})

it('the scope choice offers Whole font, Used slices and Used characters', () => {
  const chosen: string[] = []
  const t = vi.fn((source: string) => `[${source}]`)
  const { container } = render(FontScopeChoice, {
    scope: 'slices',
    onChange: (scope: string) => chosen.push(scope),
    t,
  })
  const group = container.querySelector<HTMLElement>('[role="radiogroup"]')!
  expect(group.dataset.scope).toBe('slices')
  expect(document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent).toBe(
    '[How much of each font]',
  )
  const options = [...container.querySelectorAll('.font-scope-option')]
  expect(options.map((o) => o.textContent!.trim())).toEqual([
    '[Whole font]',
    '[Used slices]',
    '[Used characters]',
  ])
  options[0]!.querySelector('input')!.click()
  flushSync()
  expect(chosen).toEqual(['font'])
  for (const [source] of t.mock.calls) expect(FONT_EMBED_STRINGS).toContain(source)
})
