// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The ribbon's tab row and the status bar's Keyboard shortcuts button (docs/spec/editors.md):
// a tab shows its groups, the selected tab collapses and expands the band, and the button
// opens the shortcuts list.
import { afterEach, expect, it, vi } from 'vitest'
import Chrome from '../src/chrome/Chrome.svelte'
import { click, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
  localStorage.clear()
  document.body.replaceChildren()
})

const tab = (target: ParentNode, id: string) =>
  target.querySelector<HTMLButtonElement>(`[data-command="tab.${id}"]`)!
const band = (target: ParentNode) => target.querySelector<HTMLElement>('[data-ribbon-body]')!

it('a ribbon tab shows its groups; the selected tab collapses the band and any tab expands it', () => {
  mounted = mountChromePart(Chrome, {})
  const { target } = mounted
  const home = tab(target, 'Home')
  const insert = tab(target, 'Insert')
  expect(home.getAttribute('aria-selected')).toBe('true')
  const homeGroups = [...band(target).querySelectorAll('.ribbon-group')].map((g) =>
    g.getAttribute('aria-label'),
  )

  click(insert)
  expect(insert.getAttribute('aria-selected')).toBe('true')
  expect(home.getAttribute('aria-selected')).toBe('false')
  expect(band(target).getAttribute('aria-label')).toBe(insert.textContent)
  const insertGroups = [...band(target).querySelectorAll('.ribbon-group')].map((g) =>
    g.getAttribute('aria-label'),
  )
  expect(insertGroups.length).toBeGreaterThan(0)
  expect(insertGroups).not.toEqual(homeGroups)

  // the selected tab collapses the band: no tab is marked as showing
  click(insert)
  expect(target.querySelector('.ribbon-collapsed')).not.toBeNull()
  expect(insert.classList.contains('active')).toBe(false)
  // another tab expands it on that tab
  click(home)
  expect(target.querySelector('.ribbon-collapsed')).toBeNull()
  expect(home.getAttribute('aria-selected')).toBe('true')
})

it('the status bar Keyboard shortcuts button opens the shortcuts list', async () => {
  mounted = mountChromePart(Chrome, {})
  const button = mounted.target.querySelector<HTMLButtonElement>('.status-shortcuts')!
  expect(button.getAttribute('aria-label')).toBe('Keyboard shortcuts')
  expect(document.querySelector('[data-shortcut-row]')).toBeNull()
  click(button)
  const row = await vi.waitFor(() => {
    const found = document.querySelector('[data-shortcut-row="replace"] .shortcuts-value')
    if (!found) throw new Error('the list has not loaded yet')
    return found
  }, 15_000)
  expect(row.textContent).toBe('Ctrl+H')
})
