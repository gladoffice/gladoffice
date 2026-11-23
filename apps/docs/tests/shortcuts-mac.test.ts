// SPDX-License-Identifier: Apache-2.0
// Shortcut display (docs/spec/quality.md): on a Mac Docs shows ⌘ ⌥ ⇧ ⌃ in Apple's order, in
// its tooltips and in its Keyboard shortcuts list.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type Component, type ComponentProps } from 'svelte'

vi.mock('@gladoffice/i18n', async (actual) => {
  const i18n = await actual<typeof import('@gladoffice/i18n')>()
  return {
    ...i18n,
    IS_MAC: true,
    platformShortcuts: (text: string, lang?: import('@gladoffice/i18n').Lang, mac = true) =>
      i18n.platformShortcuts(text, lang, mac),
  }
})

const { createComponentProps } = await import('@gladoffice/ui/svelte/component-props')
const { default: StatusBar } = await import('../src/web-svelte/StatusBar.svelte')
const { default: Shortcuts } = await import('../src/web-svelte/Shortcuts.svelte')

const disposers: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
  document.body.replaceChildren()
})

function show<P extends Record<string, unknown>>(component: Component<P>, props: P) {
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(component, { target, props })
  disposers.push(() => void unmount(app))
  flushSync()
  return target
}

it('Docs shows Mac keys on a Mac', () => {
  const bar = show(
    StatusBar,
    createComponentProps({
      hasDoc: true,
      lang: 'en',
      zoom: 100,
      viewMode: 'print',
      readMode: false,
      pageInfo: { current: 1, total: 1 },
      wordCount: 0,
      status: '',
      trackChanges: false,
      trackDisabled: false,
      onGoTo: () => {},
      onStats: () => {},
      onTrackChanges: () => {},
      onViewMode: () => {},
      onReadMode: () => {},
      onZoom: () => {},
      onZoomFit: () => {},
      onShortcuts: () => {},
    } satisfies ComponentProps<typeof StatusBar>),
  )
  expect(bar.querySelector<HTMLElement>('[data-shortcuts-button]')!.title).toBe(
    'Keyboard Shortcuts (⌘/)',
  )

  const list = show(Shortcuts, { onClose: () => {}, lang: 'en', aiAvailable: true })
  const keys = (id: string) =>
    list.querySelector(`[data-shortcut-row="${id}"] .shortcuts-value`)?.textContent
  // Word for Mac's own keys: Control for Replace, Option-Command for a comment
  expect(keys('replace')).toBe('⌃H')
  expect(keys('comment')).toBe('⌥⌘A')
  expect(keys('column-break')).toBe('⇧⌘⏎')
})
