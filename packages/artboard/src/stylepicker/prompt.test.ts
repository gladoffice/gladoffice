// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { closeOverlays } from '../components/overlays.svelte'
import type { StylePickerService } from './types'
import { promptKindFor } from './prompt-kind'
import { testPickerService } from './test-picker'
import StylePicker from './StylePicker.svelte'

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollTo = () => {}
})
afterEach(() => {
  cleanup()
  closeOverlays()
  vi.unstubAllGlobals()
})

/** the woodcut card: the picker lists every style, so its controls are found within it */
const woodcutCard = () =>
  waitFor(() => {
    const card = document.querySelector<HTMLElement>('[data-style-card="woodcut"]')
    expect(card).toBeTruthy()
    return card!
  })

it('gallery categories map to prompt kinds without guessing unsupported categories', () => {
  const groups = {
    deck: ['presentation'],
    site: ['website'],
    poster: ['poster', 'flyer'],
    social: ['social-post', 'social-story', 'youtube-thumbnail', 'quote', 'announcement'],
    card: ['business-card', 'invitation', 'card'],
    doc: [
      'resume',
      'letterhead',
      'certificate',
      'menu',
      'newsletter',
      'planner',
      'calendar',
      'brochure',
      'doc',
      'worksheet',
    ],
  }
  for (const [kind, categories] of Object.entries(groups))
    for (const category of categories) expect(promptKindFor(category)).toBe(kind)
  for (const category of [undefined, 'mobile-app', 'logo', 'video', 'all'])
    expect(promptKindFor(category)).toBeUndefined()
})

function picker(prompt: StylePickerService['prompt']) {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const onPick = vi.fn()
  const props = {
    service: testPickerService({ prompt }),
    locale: 'en',
    docKind: 'deck',
    promptKind: promptKindFor('presentation'),
    counts: new Map([['woodcut', 1]]),
    onPick,
    onClose: vi.fn(),
  }
  return { ...render(StylePicker, props), props, writeText, onPick }
}

it('copy prompt uses the live language and category and keeps the picker open', async () => {
  const prompt = vi.fn(async () => '# Woodcut\n\n## Palette\nInk on paper\n')
  const view = picker(prompt)
  await fireEvent.click(
    await within(await woodcutCard()).findByRole('button', { name: 'Copy prompt' }),
  )
  await waitFor(() =>
    expect(view.writeText).toHaveBeenCalledWith('# Woodcut\n\n## Palette\nInk on paper\n'),
  )
  expect(prompt).toHaveBeenCalledWith('woodcut', { lang: 'en', purpose: 'user', kind: 'deck' })
  expect(screen.getByRole('status').textContent).toContain('Copied — paste it anywhere')
  expect(view.onPick).not.toHaveBeenCalled()
  await view.rerender({ ...view.props, locale: 'fr', promptKind: undefined })
  await fireEvent.click(document.querySelector('[data-zoom]')!)
  const box = document.querySelector('[data-style-lightbox]')! as HTMLElement
  await fireEvent.click(within(box).getByRole('button', { name: 'Copy prompt' }))
  await waitFor(() =>
    expect(prompt).toHaveBeenLastCalledWith('woodcut', { lang: 'fr', purpose: 'user' }),
  )
  expect(view.onPick).not.toHaveBeenCalled()
  expect(document.querySelector('[data-style-picker]')).not.toBeNull()
})

it('copy prompt reports loading and clipboard failures and can be retried', async () => {
  const prompt = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue('# Woodcut\n')
  const view = picker(prompt)
  const button = await within(await woodcutCard()).findByRole('button', { name: 'Copy prompt' })
  await fireEvent.click(button)
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toContain(
      'The prompt could not be loaded. Try again.',
    ),
  )
  expect(view.writeText).not.toHaveBeenCalled()
  view.writeText.mockRejectedValueOnce(new Error('denied'))
  await fireEvent.click(button)
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toContain(
      'Could not copy. Allow clipboard access and try again.',
    ),
  )
  await fireEvent.click(button)
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toContain('Copied — paste it anywhere'),
  )
  expect(view.writeText).toHaveBeenLastCalledWith('# Woodcut\n')
})
