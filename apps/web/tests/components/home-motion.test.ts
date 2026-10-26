// SPDX-License-Identifier: Apache-2.0
// Home's hide and restore motion (docs/spec/shell.md, Home choices › Hide motion).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('../../src/lib/workspace.svelte', async () => {
  const { workspace } = await import('./fake-shell.svelte')
  return {
    workspace,
    recent: { files: [], loaded: false, sort: 'date', starred: [] },
    clearRecent: vi.fn(),
    forgetRecent: vi.fn(),
    setRecentSort: vi.fn(),
    toggleStar: vi.fn(),
    createTab: vi.fn(),
    activate: vi.fn(),
    openFile: vi.fn(),
    openFiles: vi.fn(),
  }
})
vi.mock('../../src/components/TemplateShelf.svelte', () => ({ default: () => {} }))
vi.mock('@gladoffice/templates', () => ({ templateLibrary: { index: [] } }))

import Home from '../../src/components/Home.svelte'
import { workspace } from './fake-shell.svelte'

let component: ReturnType<typeof mount> | undefined
let target: HTMLElement
let reduced = false
/** each transition's names before and after its update, as the browser would see them */
let transitions: { before: Map<string, Element>; after: Map<string, Element> }[]
let finish: (() => void)[]

function names(): Map<string, Element> {
  const found = new Map<string, Element>()
  for (const element of document.querySelectorAll<HTMLElement>('*')) {
    const name = element.style.viewTransitionName
    // like the browser, an element that is not rendered takes no part
    if (name && !element.closest('[hidden]')) found.set(name, element)
  }
  return found
}

function stubTransitions(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && /reduce/.test(query) }))
  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    value: (update: () => Promise<void>) => {
      const entry = { before: names(), after: new Map<string, Element>() }
      transitions.push(entry)
      let done!: () => void
      const finished = new Promise<void>((resolve) => (done = resolve))
      const updateCallbackDone = Promise.resolve()
        .then(update)
        .then(() => {
          entry.after = names()
        })
      finish.push(() => done())
      return { updateCallbackDone, ready: updateCallbackDone, finished, skipTransition() {} }
    },
  })
}

beforeEach(() => {
  localStorage.clear()
  transitions = []
  finish = []
  reduced = false
  workspace.active = 'home'
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'requestIdleCallback',
    vi.fn(() => 1),
  )
  vi.stubGlobal('cancelIdleCallback', vi.fn())
  target = document.createElement('div')
  document.body.append(target)
  component = mount(Home, { target })
  flushSync()
})

afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  delete (document as { startViewTransition?: unknown }).startViewTransition
  vi.unstubAllGlobals()
})

const slot = (id: string) => target.querySelector(`.create-card.${id}`)?.closest('.create-slot')
const pill = () => target.querySelector('.hidden-items-trigger')

it('hiding morphs the item into the hidden pill and moves the rest', async () => {
  stubTransitions()
  const card = slot('docs')!
  const sheets = slot('sheets')!
  const recent = target.querySelector('[data-home-section="recent"]')!
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Document' }))
  await vi.waitFor(() => expect(transitions[0]?.after.size).toBeGreaterThan(0))
  const [{ before, after }] = transitions
  expect(before.get('home-item')).toBe(card)
  expect(after.get('home-item')).toBe(pill())
  expect(slot('docs')).toBeUndefined()
  // every other card and section keeps one name for its move
  const name = [...before].find(([, element]) => element === sheets)![0]
  expect(after.get(name)).toBe(sheets)
  const section = [...before].find(([, element]) => element === recent)![0]
  expect(after.get(section)).toBe(recent)
  expect(document.documentElement.classList).toContain('home-motion')
  // the layout is saved as without motion
  expect(JSON.parse(localStorage.getItem('gladoffice-home-layout')!).hidden).toEqual(['docs'])
  finish[0]!()
  await vi.waitFor(() => expect(names().size).toBe(0))
  expect(document.documentElement.classList).not.toContain('home-motion')
})

it('restoring grows the item out of the hidden pill', async () => {
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Recent files' }))
  flushSync()
  stubTransitions()
  const section = target.querySelector('[data-home-section="recent"]')!
  ;(pill() as HTMLElement).focus()
  flushSync()
  const trigger = pill()
  fireEvent.click(within(target).getByRole('button', { name: 'Restore' }))
  await vi.waitFor(() => expect(transitions[0]?.after.size).toBeGreaterThan(0))
  const [{ before, after }] = transitions
  expect(before.get('home-item')).toBe(trigger)
  expect(after.get('home-item')).toBe(section)
  expect([...after.values()]).not.toContain(trigger)
  finish[0]!()
})

it('Home changes at once without View Transitions or with reduced motion', () => {
  // jsdom has no View Transitions
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Document' }))
  flushSync()
  expect(slot('docs')).toBeUndefined()
  reduced = true
  stubTransitions()
  fireEvent.click(within(target).getByRole('button', { name: 'Hide Spreadsheet' }))
  flushSync()
  expect(slot('sheets')).toBeUndefined()
  expect(transitions).toHaveLength(0)
  expect(names().size).toBe(0)
})
