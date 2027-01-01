// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import Ribbon from '../src/web-svelte/Ribbon.svelte'
import type { RibbonProps } from '../src/renderer/ribbon-props'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { handleRevision } from '../src/renderer/settle-command'
import { ribbonProps } from './helpers/ribbon-props'

// editors.md (Docs, First open): every ribbon tab but Home loads on its first use.
// The Insert tab's module waits for `release`, so the test sees the tab while it loads.
const gate = vi.hoisted(() => {
  let release!: () => void
  const opened = new Promise<void>((resolve) => (release = resolve))
  return { imported: 0, opened, release: () => release() }
})
vi.mock('../src/web-svelte/Insert.svelte', async (importOriginal) => {
  gate.imported++
  await gate.opened
  return importOriginal()
})

const cleanups: (() => void)[] = []
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  Element.prototype.scrollIntoView ??= () => {}
})
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

function ribbon(overrides: Partial<RibbonProps> = {}) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Ribbon target' }] }],
    },
  })
  const props: RibbonProps = createComponentProps({
    ...ribbonProps(editor, computeFormatState(editor)),
    lang: 'en',
    documentKey: {},
    active: true,
    pickImage: async () => null,
    windowCommands: { openNew: async () => undefined },
    ...overrides,
  })
  const container = document.body.appendChild(document.createElement('div'))
  const component = mount(Ribbon, { target: container, props })
  flushSync()
  const view = { container }
  cleanups.push(() => {
    flushSync(() => void unmount(component))
    editor.destroy()
  })
  const tab = (name: string) =>
    view.container.querySelector<HTMLButtonElement>(`[data-ribbon-tab="${name}"]`)!
  const body = view.container.querySelector<HTMLElement>('[data-ribbon-body]')!
  const content = () =>
    view.container.querySelector('.docs-ribbon-content')!.innerHTML.replaceAll('<!---->', '')
  return { view, tab, body, content }
}

/** Wait for `until`, up to 30 s: a module import takes long on a busy machine. */
async function settle(until: () => boolean) {
  for (const end = Date.now() + 30_000; !until() && Date.now() < end;) {
    await new Promise((resolve) => setTimeout(resolve, 5))
    await tick()
    flushSync()
  }
}

it('a ribbon tab other than Home loads on first use and renders as before', async () => {
  const first = ribbon()
  expect(gate.imported).toBe(0)
  // the ribbon keeps its height while a tab loads
  Object.defineProperty(first.body, 'offsetHeight', { configurable: true, value: 92 })
  first.tab('insert').click()
  flushSync()
  await settle(() => gate.imported > 0)
  expect(gate.imported).toBe(1)
  expect(first.tab('insert').getAttribute('aria-selected')).toBe('true')
  expect(first.body.getAttribute('aria-busy')).toBe('true')
  expect(first.body.style.minHeight).toBe('92px')
  expect(first.content()).toBe('')
  // the tab strip keeps its keyboard access while the tab loads
  first.tab('insert').focus()
  first
    .tab('insert')
    .dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
    )
  expect(document.activeElement).toBe(first.tab('draw'))
  gate.release()
  await settle(() => first.content() !== '')
  expect(first.body.hasAttribute('aria-busy')).toBe(false)
  expect(first.body.style.minHeight).toBe('')
  const loaded = first.content()
  expect(loaded).toContain('data-ribbon-group="insert-')

  // a tab already loaded renders at once, the same as the first time
  const second = ribbon({ tabRequest: { tab: 'insert', nonce: 1 } })
  flushSync()
  expect(second.content()).toBe(loaded.replaceAll(idOf(first), idOf(second)))
  expect(gate.imported).toBe(1)
}, 60_000)

it('Accept pressed right after the opening waits for the Review tab and then works', async () => {
  const onAcceptRevision = vi.fn()
  const { tab, body, view } = ribbon({ revisionCount: 1, onAcceptRevision })
  const press = (command: string) => {
    view.container.querySelector<HTMLButtonElement>(`[data-command="review.${command}"]`)!.click()
    flushSync()
  }
  tab('review').click()
  flushSync()
  // the tab is chosen and busy, and has no button that could do nothing
  expect(tab('review').getAttribute('aria-selected')).toBe('true')
  expect(body.getAttribute('aria-busy')).toBe('true')
  expect(view.container.querySelector('[data-command^="review."]')).toBeNull()
  await settle(() => !!view.container.querySelector('[data-command="review.acceptRev"]'))
  press('acceptRev')
  press('accept-one')
  expect(onAcceptRevision).toHaveBeenCalledWith(false, handleRevision)
}, 60_000)

/** The ribbon's own id prefix ($props.id), which each mount numbers anew. */
function idOf(view: { body: HTMLElement }) {
  return view.body.id.replace(/-body$/, '')
}
