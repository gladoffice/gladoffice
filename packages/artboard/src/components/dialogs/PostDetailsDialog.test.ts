// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, within } from '@testing-library/svelte'
import { formatDate } from '@gladoffice/i18n/calendar'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { today } from '../../site/standard'
import { editor } from '../../store/editorStore.svelte'
import { closeEditor, openEditor, stubBrowser } from '../test-editor'

beforeAll(stubBrowser)
afterEach(closeEditor)

const lazyLoad = { timeout: 15_000 }

async function openPostDetails() {
  const thumb = document.querySelector('[data-page-index="1"]')!
  flushSync(() =>
    thumb.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
  )
  const item = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (button) => button.textContent?.trim() === 'Post details…',
  )!
  flushSync(() => item.click())
  await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeTruthy(), lazyLoad)
  return within(document.querySelector('dialog[open]') as HTMLElement)
}

it('post details are saved as one step', async () => {
  await openEditor([], { kind: 'site' })
  const previous = {
    date: '2026-11-01',
    author: 'Ana',
    tags: ['news'],
    excerpt: 'About the fair',
    slug: 'fair',
  }
  editor.addPage()
  editor.mapDocument((doc) => {
    doc.pages[1]!.role = 'article'
    doc.pages[1]!.post = previous
  })
  editor.setPageIndex(0)
  flushSync()

  const steps = editor.past.length
  const dialog = await openPostDetails()
  const date = dialog.getByLabelText<HTMLInputElement>('Date')
  expect(document.activeElement).toBe(date)
  // the shared DateField shows the date in the interface language's order (shell.md, Dates)
  expect(date.value).toBe(formatDate(previous.date, 'en'))
  const author = dialog.getByLabelText<HTMLInputElement>('Author')
  const tags = dialog.getByLabelText<HTMLInputElement>('Tags (comma separated)')
  expect(author.value).toBe('Ana')
  expect(tags.value).toBe('news')
  await fireEvent.input(date, { target: { value: '11/28/2026' } })
  await fireEvent.change(date)
  await fireEvent.input(author, { target: { value: '  Jo  ' } })
  await fireEvent.input(dialog.getByLabelText('Category'), { target: { value: 'Shows' } })
  await fireEvent.input(tags, { target: { value: ' fair, , workshop, ' } })
  await fireEvent.click(dialog.getByLabelText('Draft'))
  await fireEvent.click(dialog.getByRole('button', { name: 'Save' }))

  // closed only once saved: opened again at once, it shows the new details
  await vi.waitFor(() => expect(document.querySelector('dialog[open]')).toBeNull(), lazyLoad)
  expect(editor.doc.pages[1]!.post).toEqual({
    date: '2026-11-28',
    author: 'Jo',
    category: 'Shows',
    tags: ['fair', 'workshop'],
    draft: true,
    excerpt: 'About the fair',
    slug: 'fair',
  })
  expect(editor.doc.pages[0]!.post).toBeUndefined()
  expect(editor.past.length).toBe(steps + 1)
  flushSync(() => editor.undo())
  expect(editor.doc.pages[1]!.post).toEqual(previous)

  const reopened = await openPostDetails()
  const reopenDate = reopened.getByLabelText<HTMLInputElement>('Date')
  await fireEvent.input(reopenDate, { target: { value: '2026-11-30' } })
  await fireEvent.keyDown(reopenDate, { key: 'Escape' })
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(editor.doc.pages[1]!.post).toEqual(previous)
})

it('Post details defaults to today and requires a date before saving', async () => {
  await openEditor([], { kind: 'site' })
  editor.addPage()
  editor.mapDocument((doc) => (doc.pages[1]!.role = 'article'))
  flushSync()
  const dialog = await openPostDetails()
  const date = dialog.getByLabelText<HTMLInputElement>('Date')
  expect(date.value).toBe(formatDate(today(), 'en'))
  await fireEvent.input(date, { target: { value: '' } })
  await fireEvent.change(date)
  await fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
  expect(date.validity.valueMissing).toBe(true)
  expect(document.querySelector('dialog[open]')).toBeTruthy()
  expect(editor.doc.pages[1]!.post).toBeUndefined()
  await fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(document.querySelector('dialog[open]')).toBeNull()
})

it('a save that ends after the dialog closed leaves the one opened since, with what is typed', async () => {
  await openEditor([], { kind: 'site' })
  editor.addPage()
  editor.mapDocument((doc) => (doc.pages[1]!.role = 'article'))
  flushSync()
  let end!: () => void
  const saved = new Promise<void>((resolve) => (end = resolve))
  const setPost = vi.spyOn(editor.standard, 'setPost').mockReturnValueOnce(saved as never)
  const first = await openPostDetails()
  await fireEvent.click(first.getByRole('button', { name: 'Save' }))
  await fireEvent.keyDown(first.getByLabelText('Author'), { key: 'Escape' })
  expect(document.querySelector('dialog[open]')).toBeNull()
  const second = await openPostDetails()
  const author = second.getByLabelText<HTMLInputElement>('Author')
  await fireEvent.input(author, { target: { value: 'Jo' } })
  end()
  await saved
  await tick()
  flushSync()
  expect(author.isConnected).toBe(true)
  expect(author.value).toBe('Jo')
  setPost.mockRestore()
})
