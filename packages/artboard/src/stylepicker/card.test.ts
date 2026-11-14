// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// One style card in the picker (docs/spec/editors.md, Style card).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import StyleCardView from './StyleCardView.svelte'
import { testCards } from './test-picker'

const source = readFileSync(join(import.meta.dirname, 'StyleCardView.svelte'), 'utf8')
/** the declarations of a rule in the card's <style> */
const rule = (selector: string) => {
  const open = source.indexOf(`  ${selector} {`)
  return source.slice(open, source.indexOf('}', open))
}

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
})
afterEach(() => cleanup())

const woodcut = () => testCards().find((c) => c.id === 'woodcut')!

function card(overrides: Record<string, unknown> = {}) {
  const props = {
    card: woodcut(),
    choice: { id: 'woodcut', name: 'Woodcut' },
    label: 'Woodcut',
    url: (name: string) => `/thumb/${name}.webp`,
    favourite: false,
    count: 7,
    href: '/styles/fr/woodcut',
    onPick: vi.fn(),
    onFavourite: vi.fn(),
    onSimilar: vi.fn(),
    ...overrides,
  }
  const view = render(StyleCardView, props)
  const root = view.container.querySelector<HTMLElement>('[data-style-card="woodcut"]')!
  return { ...view, props, root }
}

it('a style card has its pictures, its name and a row of count, More like this, favourite and Details', () => {
  const { root } = card()
  // row 1: the pictures, without magnifiers
  expect(root.querySelectorAll('[data-picture]')).toHaveLength(woodcut().pictures.length)
  expect(root.querySelector('[data-zoom]')).toBeNull()
  // row 2: the name
  expect(root.querySelector('[data-style-name]')!.textContent!.trim()).toBe('Woodcut')
  // row 3: the controls, in order
  const controls = root.querySelector<HTMLElement>('[data-style-controls]')!
  expect(controls.querySelector('[data-template-count]')!.textContent!.trim()).toBe('7')
  const similar = controls.querySelector<HTMLButtonElement>('button[data-similar]')!
  expect(similar.getAttribute('aria-label')).toBe('More like Woodcut')
  const star = controls.querySelector<HTMLButtonElement>('button[data-favourite]')!
  expect(star.getAttribute('aria-pressed')).toBe('false')
  expect(star.getAttribute('aria-label')).toBe('Add to favorites')
  const details = controls.querySelector<HTMLAnchorElement>('a[data-style-details]')!
  expect(details.textContent!.trim()).toBe('Details')
  expect([...controls.querySelectorAll('[data-template-count], button, a')]).toEqual([
    controls.querySelector('[data-template-count]'),
    similar,
    star,
    details,
  ])
  // nothing of the old card is left
  expect(root.textContent).not.toContain('Copy prompt')
  // no control inside another
  for (const control of root.querySelectorAll('button, a'))
    expect(control.querySelector('button, a')).toBeNull()
  // a favourite's star is pressed
  cleanup()
  const on = card({ favourite: true }).root.querySelector('button[data-favourite]')!
  expect(on.getAttribute('aria-pressed')).toBe('true')
  expect(on.getAttribute('aria-label')).toBe('Remove from favorites')
})

it('clicking the card body chooses the style and its controls do not', async () => {
  const { root, props } = card()
  const choose = root.querySelector<HTMLButtonElement>('button[data-style-choose]')!
  // the choosing button covers the whole card, under the controls
  expect(choose.classList.contains('style-choose')).toBe(true)
  expect(rule('.style-choose')).toContain('inset: 0')
  expect(choose.title).toBe('Choose this style')
  expect(choose.getAttribute('aria-label')).toBe('Choose the style Woodcut')
  await fireEvent.click(choose)
  expect(props.onPick).toHaveBeenCalledWith({ id: 'woodcut', name: 'Woodcut' })
  props.onPick.mockClear()
  await fireEvent.click(root.querySelector('button[data-favourite]')!)
  expect(props.onFavourite).toHaveBeenCalledTimes(1)
  await fireEvent.click(root.querySelector('button[data-similar]')!)
  expect(props.onSimilar).toHaveBeenCalledWith(woodcut())
  const details = root.querySelector<HTMLAnchorElement>('a[data-style-details]')!
  details.addEventListener('click', (e) => e.preventDefault())
  await fireEvent.click(details)
  expect(props.onPick).not.toHaveBeenCalled()
  // the controls sit above the choosing button
  expect(root.querySelector('[data-style-controls]')!.classList.contains('style-controls')).toBe(
    true,
  )
  expect(rule('.style-controls')).toContain('position: relative')
})

it('the card chooses with Enter and Space and each control is its own tab stop', () => {
  const { root } = card({ current: true })
  const choose = root.querySelector<HTMLButtonElement>('button[data-style-choose]')!
  // a real button: Enter and Space choose it natively
  expect(choose.tagName).toBe('BUTTON')
  expect(choose.type).toBe('button')
  expect(choose.getAttribute('aria-current')).toBe('true')
  const stops = [...root.querySelectorAll<HTMLElement>('button, a[href]')]
  expect(stops).toHaveLength(4)
  for (const stop of stops) expect(stop.tabIndex).toBe(0)
  // the card is a list item, not a button
  expect(root.getAttribute('role')).toBe('listitem')
})

it('Details opens the style page in the interface language or English in a new tab', () => {
  const { root } = card()
  const details = root.querySelector<HTMLAnchorElement>('a[data-style-details]')!
  expect(details.getAttribute('href')).toBe('/styles/fr/woodcut')
  expect(details.target).toBe('_blank')
  expect(details.rel).toBe('noopener noreferrer')
  expect(details.title).toBe('Open the style page in a new tab')
  // its name is its visible word; the title says where it goes
  expect(details.getAttribute('aria-label')).toBeNull()
  // without a style page there is no link
  cleanup()
  expect(card({ href: undefined }).root.querySelector('a[data-style-details]')).toBeNull()
})
