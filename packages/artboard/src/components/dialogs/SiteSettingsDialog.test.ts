// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, within } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createImage } from '../../utils/factory'
import { closeEditor, cmd, openEditor, stubBrowser } from '../test-editor'

beforeAll(stubBrowser)
afterEach(closeEditor)

async function openSettings() {
  flushSync(() =>
    document.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click(),
  )
  flushSync(() => cmd('file.siteSettings')!.click())
  await vi.waitFor(
    // the dialog, and its Standard pages block loaded on use
    () => expect(document.querySelector('dialog[open] .standard-pages')).toBeTruthy(),
    { timeout: 15_000 },
  )
  return within(document.querySelector('dialog[open]') as HTMLElement)
}

it('Website settings save standard pages and the site title together, and Cancel discards changes', async () => {
  await openEditor([], { kind: 'site' })
  const publish = { cloudflare: { account: 'a'.repeat(32), name: 'news' } }
  editor.outside((d) => void (d.site = { publish }))
  const steps = editor.past.length
  const dialog = await openSettings()
  const article = 'Article & text pages'
  const lists = 'List pages (blog, categories, tags)'
  await fireEvent.input(dialog.getByLabelText('Site title'), { target: { value: 'News' } })
  await fireEvent.click(dialog.getByLabelText(article))
  await fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
  expect(editor.doc.site).toEqual({ title: 'News', standardPages: { article: true }, publish })
  expect(editor.past.length).toBe(steps + 1)
  await vi.waitFor(
    () =>
      expect(
        document.querySelector<HTMLInputElement>('[data-page-strip] [data-standard-article]')
          ?.checked,
      ).toBe(true),
    { timeout: 15_000 },
  )

  const reopened = await openSettings()
  expect(reopened.getByLabelText<HTMLInputElement>(article).checked).toBe(true)
  await fireEvent.click(reopened.getByLabelText(lists))
  await fireEvent.click(reopened.getByRole('button', { name: 'Cancel' }))
  expect(editor.doc.site?.standardPages).toEqual({ article: true })
  expect(editor.past.length).toBe(steps + 1)
  flushSync(() => editor.undo())
  expect(editor.doc.site).toEqual({ publish })
})

it('Website settings choose, take from the selection and remove the share picture and the favicon', async () => {
  const PICTURE = 'data:image/png;base64,UElD'
  await openEditor([createImage({ id: 'p', src: PICTURE })], { kind: 'site' })
  editor.select(['p'])
  flushSync()
  let dialog = await openSettings()
  const row = (key: string) =>
    document.querySelector<HTMLElement>(`dialog[open] [data-site-picture="${key}"]`)!
  // the selected picture is offered as the share picture
  await fireEvent.click(within(row('share')).getByRole('button', { name: 'Use selected picture' }))
  // a chosen file becomes the favicon
  const input = row('favicon').querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [new File(['ico'], 'icon.png', { type: 'image/png' })],
  })
  await fireEvent.change(input)
  await vi.waitFor(() => expect(row('favicon').querySelector('img')).not.toBeNull())
  await fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
  expect(editor.doc.site).toMatchObject({
    shareImage: PICTURE,
    favicon: expect.stringMatching(/^data:image\/png;base64,/),
  })

  // Remove takes a picture out again
  dialog = await openSettings()
  await fireEvent.click(within(row('favicon')).getByRole('button', { name: 'Remove' }))
  await fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
  expect(editor.doc.site?.favicon).toBeUndefined()
  expect(editor.doc.site?.shareImage).toBe(PICTURE)
})
