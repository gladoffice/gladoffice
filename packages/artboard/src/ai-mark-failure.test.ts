// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/ai.md, The AI mark: the mark is decorative, so a failed load of it never hides an
// AI control and never shows a toast.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { annotate } from '@gladoffice/annotate/state'

const toasts = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/ui/toast-bus', async (original) => ({
  ...(await original<typeof import('@gladoffice/ui/toast-bus')>()),
  showToast: toasts,
}))
vi.mock('@gladoffice/ui/svelte/AiMark.svelte', () => {
  throw new Error('offline')
})
const config = vi.hoisted(() => ({ askAi: vi.fn(async () => '[]') }))
vi.mock('./components/config', () => ({ getEditorConfig: () => config }))

beforeEach(() => annotate.setApp(true))
afterEach(() => {
  annotate.setApp(false)
  document.body.replaceChildren()
})

it('Slides Check spelling and Translate appear without the AI mark when the mark cannot load', async () => {
  const { default: SlideReview } = await import('./components/toolbar/SlideReview.svelte')
  render(SlideReview)
  await vi.dynamicImportSettled()
  flushSync()
  const review = document.querySelector<HTMLButtonElement>('[data-slide-review]')!
  expect(review).not.toBeNull()
  await vi.waitFor(() => expect(review.querySelector('[aria-hidden="true"]:empty')).toBeNull())
  expect(review.querySelector('.gladoffice-ai-mark')).toBeNull()
  await fireEvent.click(review)
  flushSync()
  expect(document.querySelector('[data-check-spelling]')).not.toBeNull()
  expect(document.querySelector('[data-translate-slide="fr"]')).not.toBeNull()
  expect(toasts).not.toHaveBeenCalled()
})
