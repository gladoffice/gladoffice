// SPDX-License-Identifier: Apache-2.0
// The pages for a website's content from the keyboard (docs/spec/accessibility.md, Keyboard).
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { find, harness, POSTS, signIn, type } from './content-harness.svelte'

let site: ReturnType<typeof harness> | undefined
afterEach(async () => {
  await site?.stop()
  site = undefined
})

async function open(address: string, files = POSTS) {
  site = harness(files)
  site.go(`#/content?repository=ada/bakery${address}`)
  await signIn()
}
function pressKey(target: HTMLElement, key: string) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}
/** Enter on a button, as a browser does it */
function enter(button: HTMLElement) {
  button.focus()
  pressKey(button, 'Enter')
  button.click()
  flushSync()
}

it('Close and Escape give the focus back to the picture whose details they close', async () => {
  await open('&at=media:0')
  const picture = await find('[data-content-media] button')
  enter(picture)
  enter(await find('[data-content-chosen] .top > button:last-child'))
  expect(document.querySelector('[data-content-chosen]')).toBeNull()
  expect(document.activeElement).toBe(picture)
  enter(picture)
  const close = await find('[data-content-chosen] .top > button:last-child')
  close.focus()
  pressKey(close, 'Escape')
  expect(document.querySelector('[data-content-chosen]')).toBeNull()
  expect(document.activeElement).toBe(picture)
})

it('an item of a list keeps the focus while it moves, and hands it on when it is removed', async () => {
  await open('&at=posts&entry=posts/2026-01-01-one.md', {
    ...POSTS,
    'posts/2026-01-01-one.md':
      '---\ntitle: One\nlinks: [{ url: a }, { url: b }, { url: c }]\n---\nText.\n',
  })
  await find('[data-at="links"] .item')
  const items = () => [...document.querySelectorAll<HTMLElement>('[data-at="links"] > .item')]
  const urls = () => items().map((item) => item.querySelector('input')!.value)
  const tool = (item: number, n: number) =>
    items()[item]!.querySelectorAll<HTMLButtonElement>(':scope > .tools button')[n]!
  enter(tool(0, 1))
  await vi.waitFor(() => expect(document.activeElement).toBe(tool(1, 1)))
  expect(urls()).toEqual(['b', 'a', 'c'])
  // at the end Move down is off
  enter(tool(1, 1))
  await vi.waitFor(() => expect(document.activeElement).toBe(tool(2, 0)))
  // the key is still held: the item does not go back
  const held = new KeyboardEvent('keydown', {
    key: 'Enter',
    repeat: true,
    bubbles: true,
    cancelable: true,
  })
  tool(2, 0).dispatchEvent(held)
  expect(held.defaultPrevented).toBe(true)
  expect(urls()).toEqual(['b', 'c', 'a'])
  enter(tool(2, 2))
  expect(urls()).toEqual(['b', 'c'])
  await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body))
})

it('after a save the focus is on the heading when the button went off, and on the button when GitHub refused', async () => {
  await open('&at=posts&entry=posts/2026-01-01-one.md')
  type(await find('[data-at="title"] textarea'), 'One more')
  const save = await find<HTMLButtonElement>('[data-content-save]')
  const { fetch } = globalThis
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
    init?.method === 'PATCH' ? new Response('{}', { status: 500 }) : fetch(url, init),
  )
  enter(save)
  await vi.waitFor(() => expect(save.disabled).toBe(true))
  await vi.waitFor(() => expect(save.disabled).toBe(false))
  await vi.waitFor(() => expect(document.activeElement).toBe(save))
  vi.stubGlobal('fetch', fetch)
  enter(save)
  const state = await find('[data-content-state]')
  await vi.waitFor(() => expect(state.textContent!.trim()).toBe('Published'))
  await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('H1'))
})

it('a search that finds nothing says so', async () => {
  await open('&at=posts')
  await find('[data-content-row]')
  type(await find('input[type="search"]'), 'none')
  const said = () =>
    [...document.querySelectorAll('[role="status"]')].map((each) => each.textContent!.trim())
  expect(said().join()).toContain('Nothing found.')
  site!.go('#/content?repository=ada/bakery&at=media:0')
  await find('[data-content-media]')
  expect(said().join()).not.toContain('Nothing found.')
  type(await find('input[type="search"]'), 'none')
  expect(said().join()).toContain('Nothing found.')
})
