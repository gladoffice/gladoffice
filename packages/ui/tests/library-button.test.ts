// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import LibraryButton from '../src/svelte/LibraryButton.svelte'

// docs/spec/shell.md, Editor families › Library button
const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

const icon = createRawSnippet(() => ({ render: () => '<path d="M4 6h10"></path>' }))

function render(props: Record<string, unknown>) {
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(LibraryButton, { target, props: { icon, ...props } })
  dispose.push(() => void unmount(component))
  flushSync()
  return target.querySelector<HTMLElement>('.gladoffice-library-button')!
}

it('the library button shows its icon, short label and tooltip', () => {
  const onclick = vi.fn()
  const button = render({
    label: 'Assets',
    tooltip: 'Insert from SVG assets',
    onclick,
    command: 'svg.library',
  })
  expect(button.dataset.command).toBe('svg.library')
  expect(button.hasAttribute('aria-expanded')).toBe(false)
  // one that opens a popover says so, and whether it is open
  const popover = render({
    label: 'Sound effects',
    tooltip: 'Sound effects',
    popup: 'dialog',
    expanded: true,
  })
  expect(popover.getAttribute('aria-haspopup')).toBe('dialog')
  expect(popover.getAttribute('aria-expanded')).toBe('true')
  expect(button.tagName).toBe('BUTTON')
  expect(button.getAttribute('type')).toBe('button')
  // the name starts with the label it shows (accessibility.md, Label in name); the tooltip
  // stays the longer text
  expect(button.getAttribute('aria-label')).toBe('Assets: Insert from SVG assets')
  expect(popover.getAttribute('aria-label')).toBe('Sound effects')
  expect(button.title).toBe('Insert from SVG assets')
  expect(button.querySelector('.gladoffice-library-button-label')?.textContent).toBe('Assets')
  const svg = button.querySelector('svg')!
  expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
  expect(svg.getAttribute('aria-hidden')).toBe('true')
  expect(svg.querySelector('path')).not.toBeNull()
  button.click()
  expect(onclick).toHaveBeenCalledOnce()

  // with an address it is a link, so a modified click opens a new tab (Links to routes)
  const link = render({ label: 'Library', tooltip: 'Music library', href: '#/music-library' })
  expect(link.tagName).toBe('A')
  expect(link.getAttribute('href')).toBe('#/music-library')
})
