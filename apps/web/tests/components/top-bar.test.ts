// SPDX-License-Identifier: Apache-2.0
// The top bar's app links (docs/spec/quality.md, Links to addresses): the brand, AI settings
// and About are links to their routes; the app handles only a plain primary click on them.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { topBarLabels } from '../../src/topbar'

const { default: TopBar } = await import('../../src/components/TopBar.svelte')

let component: ReturnType<typeof mount> | undefined
const handlers = { onHome: vi.fn(), onAiSettings: vi.fn(), onAbout: vi.fn() }
beforeEach(() => {
  for (const handler of Object.values(handlers)) handler.mockReset()
  component = mount(TopBar, {
    target: document.body,
    props: {
      labels: topBarLabels((key) => key),
      version: '1.0.0',
      lang: 'en',
      languages: [{ code: 'en', href: '#/home' }],
      homeHref: './',
      aiHref: '#/ai-settings',
      aboutHref: '#/about',
      ...handlers,
    },
  })
  flushSync()
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

const click = (element: Element, init: MouseEventInit = {}) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init })
  element.dispatchEvent(event)
  return event
}

it('the top bar brand, AI settings and About are links that handle only a plain click', () => {
  const links = [
    [document.querySelector('a.brand')!, './', handlers.onHome],
    [document.querySelector('#ai-button')!, '#/ai-settings', handlers.onAiSettings],
    [document.querySelector('#about-button')!, '#/about', handlers.onAbout],
  ] as const
  for (const [link, href, handler] of links) {
    expect(link.tagName).toBe('A')
    expect(link.getAttribute('href')).toBe(href)
    // the browser's: a new tab, a new window, a download
    for (const init of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
    ]) {
      const event = click(link, init)
      // the handler would cancel it; a click it never sees keeps the browser's default
      expect(event.defaultPrevented).toBe(false)
    }
    expect(handler).not.toHaveBeenCalled()
    click(link)
    expect(handler).toHaveBeenCalledTimes(1)
  }
})
