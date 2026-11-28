// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { clearToast, lastToast } from '../../../dev/src/toasts'
import { editor } from '../../store/editorStore.svelte'
import { closeEditor, cmd, openEditor, stubBrowser } from '../test-editor'

beforeAll(stubBrowser)
afterEach(closeEditor)

const lazyLoad = { timeout: 15_000 }
const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!
const thumb = (id: string) => document.querySelector<HTMLElement>(`[data-page-id="${id}"]`)!
const standard = () =>
  document.querySelector<HTMLElement>('[data-page-strip] [data-standard-pages]')!
const checkbox = (kind: 'article' | 'lists') =>
  standard().querySelector<HTMLInputElement>(`[data-standard-${kind}]`)!
const toggle = (kind: 'article' | 'lists') => flushSync(() => checkbox(kind).click())
/** a website editor with its pages bar's lazily loaded parts in place */
async function openSite() {
  await openEditor([], { kind: 'site' })
  await vi.waitFor(() => expect(standard()).toBeTruthy(), lazyLoad)
  await vi.waitFor(
    () => expect(document.querySelector('[data-add-page-menu]')).toBeTruthy(),
    lazyLoad,
  )
}

it('a generated page is marked Auto-generated and offers only Convert to ordinary page', async () => {
  await openSite()
  toggle('lists')
  await vi.waitFor(() => expect(thumb('standard-blog')).toBeTruthy(), lazyLoad)
  const generated = thumb('standard-blog')
  expect(generated.hasAttribute('data-auto-generated')).toBe(true)
  await vi.waitFor(() => expect(generated.textContent).toContain('Auto-generated'), lazyLoad)
  expect(generated.draggable).toBe(false)
  expect(generated.parentElement!.querySelectorAll('button')).toHaveLength(0)
  flushSync(() =>
    generated.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
  )
  const choices = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
  expect(choices.map((item) => item.textContent?.trim())).toEqual(['Convert to ordinary page'])
  flushSync(() => choices[0]!.click())
  expect(editor.page.role).toBe('archive')
  expect(thumb('standard-blog')).toBeNull()
  expect(thumb(editor.page.id).draggable).toBe(true)
})

it('the Standard pages block toggles each switch', async () => {
  await openSite()
  const steps = editor.past.length
  expect(standard().textContent).toContain('Standard pages')
  expect(checkbox('article').checked).toBe(false)
  expect(checkbox('lists').checked).toBe(false)
  toggle('article')
  expect(editor.doc.site?.standardPages).toEqual({ article: true })
  await vi.waitFor(() => expect(thumb('standard-404')).toBeTruthy(), lazyLoad)
  toggle('lists')
  expect(editor.doc.site?.standardPages).toEqual({ article: true, lists: true })
  await vi.waitFor(() => expect(thumb('standard-blog')).toBeTruthy(), lazyLoad)
  toggle('article')
  expect(checkbox('article').checked).toBe(false)
  expect(checkbox('lists').checked).toBe(true)
  expect(editor.doc.site?.standardPages).toEqual({ lists: true })
  toggle('lists')
  expect(editor.doc.site?.standardPages).toBeUndefined()
  expect(editor.past.length).toBe(steps + 4)
  await vi.waitFor(() => expect(document.querySelector('[data-auto-generated]')).toBeNull())
})

it('refused edits share one conversion toast', async () => {
  await openSite()
  toggle('lists')
  await vi.waitFor(() => expect(thumb('standard-blog')).toBeTruthy(), lazyLoad)
  flushSync(() => thumb('standard-blog').click())
  const element = editor.page.elements[0]!
  const pressDelete = () => {
    flushSync(() => editor.select([element.id]))
    flushSync(() =>
      cmd('canvas.marquee')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }),
      ),
    )
  }
  clearToast()
  pressDelete()
  expect(lastToast()?.text).toBe('Auto-generated page')
  expect(editor.page.elements.some((item) => item.id === element.id)).toBe(true)
  await Promise.resolve()
  clearToast()
  pressDelete()
  expect(lastToast()).toBeNull()
  await vi.waitFor(
    () => expect(button('.app-toast-action')?.textContent).toBe('Convert to ordinary page'),
    lazyLoad,
  )
  flushSync(() => button('.app-toast-action').click())
  expect(editor.page.role).toBe('archive')
  expect(thumb('standard-blog')).toBeNull()
})

it("New article is in the website's add menu", async () => {
  await openSite()
  const addMenu = () => flushSync(() => button('[data-add-page-menu]').click())
  addMenu()
  const article = button('[data-new-article]')
  expect(article.textContent?.trim()).toBe('New article')
  const add = [...article.parentElement!.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === 'Add page',
  )!
  flushSync(() => add.click())
  expect(editor.doc.pages).toHaveLength(2)
  expect(editor.page.role).toBeUndefined()
  const steps = editor.past.length
  addMenu()
  flushSync(() => button('[data-new-article]').click())
  await vi.waitFor(() => expect(editor.page.role).toBe('article'), lazyLoad)
  expect(editor.doc.pages).toHaveLength(3)
  expect(editor.page.post?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  expect(editor.past.length).toBe(steps + 1)
  expect(thumb(editor.page.id).hasAttribute('data-chosen')).toBe(true)
})

it('the Standard pages block and the add menu are a website’s only, though they stay loaded', async () => {
  // a website has loaded both parts; a design opened after it draws neither (command search
  // lists every control the pages bar draws, command-search.test.ts)
  await openSite()
  closeEditor()
  await openEditor([], { kind: 'design' })
  await vi.waitFor(() => expect(document.querySelector('[data-add-slide]')).toBeTruthy())
  expect(document.querySelector('[data-standard-pages], [data-add-page-menu]')).toBeNull()
})
