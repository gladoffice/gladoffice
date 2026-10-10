// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS } from '@gladoffice/i18n'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { installScreenTips } from '../../../packages/ui/src/screentip'
import Ribbon from '../src/web-svelte/Ribbon.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import type { RibbonProps } from '../src/renderer/ribbon-props'
import { ribbonProps } from './helpers/ribbon-props'

vi.mock('react', () => {
  throw new Error('Svelte ribbon Screen Tips must not import React')
})
const cleanups: (() => void | Promise<void>)[] = []
let clock = 0
beforeEach(() => {
  vi.useFakeTimers({ now: (clock += 60_000) })
  localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
async function settle() {
  flushSync()
  for (let index = 0; index < 6; index++) await tick()
}
function ui() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Tip target' }] }],
    },
  })
  editor.commands.setTextSelection({ from: 2, to: 7 })
  editor.view.setProps({ handleScrollToSelection: () => true })
  cleanups.push(() => editor.destroy())
  const props: RibbonProps = createComponentProps({
    ...ribbonProps(editor, computeFormatState(editor)),
    lang: 'en',
    active: true,
    documentKey: {},
    pickImage: vi.fn().mockResolvedValue(null),
    windowCommands: {
      openNew: vi.fn().mockResolvedValue(undefined),
      list: vi.fn().mockResolvedValue([]),
      focus: vi.fn().mockResolvedValue(undefined),
    },
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Ribbon, { target, props })
  const removeTips = installScreenTips()
  let disposed = false
  const dispose = async () => {
    if (disposed) return
    disposed = true
    removeTips()
    await unmount(component)
  }
  cleanups.push(dispose)
  flushSync()
  const button = (key: StringKey) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (element) => element.getAttribute('aria-label') === translate(props.lang, key),
    )!
  return { editor, target, props, button, dispose }
}
const tip = () => document.querySelector<HTMLElement>('.ui-screentip')
function hover(target: Element) {
  target.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
}
function expectVisible(control: Element, label: string) {
  expect(tip()?.style.visibility).toBe('visible')
  expect(tip()?.getAttribute('role')).toBe('tooltip')
  expect(tip()?.querySelector('.ui-screentip-name')?.textContent).toBe(label)
  expect(control.getAttribute('aria-describedby')).toBe(tip()!.id)
}

it('Svelte ribbon screen tips describe nested targets without editing the selection', () => {
  const view = ui()
  const before = view.editor.state.doc
  const selection = view.editor.state.selection
  const bold = view.button('ribbonBoldTip')
  hover(bold.querySelector('b')!)
  vi.advanceTimersByTime(499)
  expect(tip()?.style.visibility).not.toBe('visible')
  vi.advanceTimersByTime(1)
  expectVisible(bold, translate('en', 'ribbonBoldTip'))
  expect(view.editor.state.doc.eq(before)).toBe(true)
  expect(view.editor.state.selection.eq(selection)).toBe(true)
  expect(view.editor.can().undo()).toBe(false)
  document.dispatchEvent(new Event('scroll'))
  expect(tip()?.style.visibility).toBe('hidden')
  expect(bold.hasAttribute('aria-describedby')).toBe(false)
})

it('Svelte ribbon screen tips use the warm delay and suppress clicked controls', () => {
  const view = ui()
  const bold = view.button('ribbonBoldTip')
  const italic = view.button('ribbonItalicTip')
  hover(bold)
  vi.advanceTimersByTime(500)
  expectVisible(bold, translate('en', 'ribbonBoldTip'))
  hover(italic)
  expect(bold.hasAttribute('aria-describedby')).toBe(false)
  vi.advanceTimersByTime(99)
  expect(tip()?.style.visibility).toBe('hidden')
  vi.advanceTimersByTime(1)
  expectVisible(italic, translate('en', 'ribbonItalicTip'))
  italic.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  expect(tip()?.style.visibility).toBe('hidden')
  hover(italic.querySelector('i')!)
  vi.advanceTimersByTime(500)
  expect(tip()?.style.visibility).toBe('hidden')
  hover(document.body)
  hover(italic)
  vi.advanceTimersByTime(500)
  expectVisible(italic, translate('en', 'ribbonItalicTip'))
  vi.advanceTimersByTime(5000)
  expect(tip()?.style.visibility).toBe('hidden')
  expect(italic.hasAttribute('aria-describedby')).toBe(false)
})

it('Svelte ribbon screen tips support keyboard focus Escape and blur', () => {
  const view = ui()
  const bold = view.button('ribbonBoldTip')
  bold.focus()
  vi.advanceTimersByTime(500)
  expectVisible(bold, translate('en', 'ribbonBoldTip'))
  bold.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(tip()?.style.visibility).toBe('hidden')
  expect(bold.hasAttribute('aria-describedby')).toBe(false)
  const italic = view.button('ribbonItalicTip')
  italic.focus()
  vi.advanceTimersByTime(100)
  expectVisible(italic, translate('en', 'ribbonItalicTip'))
  italic.blur()
  expect(tip()?.style.visibility).toBe('hidden')
  expect(italic.hasAttribute('aria-describedby')).toBe(false)
})

it('Svelte ribbon screen tips read live labels while preserving a font draft', async () => {
  const view = ui()
  const before = view.editor.state.doc
  const font = view.target.querySelector<HTMLInputElement>('.rb-font-family')!
  font.focus()
  font.value = 'Uncommitted font draft'
  font.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
  font.setSelectionRange(3, 8)
  for (const lang of LANGS) {
    hover(document.body)
    view.props.lang = lang
    await settle()
    const bold = view.button('ribbonBoldTip')
    hover(bold)
    vi.advanceTimersByTime(500)
    expectVisible(bold, translate(lang, 'ribbonBoldTip'))
    expect(document.activeElement).toBe(font)
    expect(font.value).toBe('Uncommitted font draft')
    expect([font.selectionStart, font.selectionEnd]).toEqual([3, 8])
  }
  expect(view.editor.state.doc.eq(before)).toBe(true)
  expect(view.editor.can().undo()).toBe(false)
})

it('Svelte ribbon screen tips ignore removed controls and release pending work', async () => {
  const view = ui()
  const bold = view.button('ribbonBoldTip')
  hover(bold)
  view.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="insert"]')!.click()
  await settle()
  expect(bold.isConnected).toBe(false)
  vi.advanceTimersByTime(500)
  expect(tip()?.style.visibility).not.toBe('visible')
  const tab = view.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="home"]')!
  hover(tab)
  await view.dispose()
  vi.advanceTimersByTime(1000)
  expect(tip()).toBeNull()
  hover(document.body)
  window.dispatchEvent(new Event('resize'))
  expect(tip()).toBeNull()
})

it('Visible Svelte ribbon screen tips update through every live language without moving focus', async () => {
  const view = ui()
  const font = view.target.querySelector<HTMLInputElement>('.rb-font-family')!
  font.focus()
  font.value = 'Retained draft'
  font.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
  font.setSelectionRange(2, 6)
  const bold = view.button('ribbonBoldTip')
  hover(bold)
  vi.advanceTimersByTime(500)
  const visible = tip()
  for (const lang of LANGS) {
    view.props.lang = lang
    await settle()
    expect(tip()).toBe(visible)
    expectVisible(bold, translate(lang, 'ribbonBoldTip'))
    expect(document.activeElement).toBe(font)
    expect(font.value).toBe('Retained draft')
    expect([font.selectionStart, font.selectionEnd]).toEqual([2, 6])
  }
  expect(view.editor.getText()).toBe('Tip target')
  expect(view.editor.can().undo()).toBe(false)
})

it('Visible Svelte ribbon screen tips retain their dismissal deadline after label updates', async () => {
  const view = ui()
  const bold = view.button('ribbonBoldTip')
  hover(bold)
  vi.advanceTimersByTime(500)
  vi.advanceTimersByTime(4000)
  view.props.lang = 'fr'
  await settle()
  expectVisible(bold, translate('fr', 'ribbonBoldTip'))
  vi.advanceTimersByTime(999)
  expect(tip()?.style.visibility).toBe('visible')
  vi.advanceTimersByTime(1)
  expect(tip()?.style.visibility).toBe('hidden')
  expect(bold.hasAttribute('aria-describedby')).toBe(false)
})

it('Visible Svelte ribbon screen tips stop observing hidden removed and disposed anchors', async () => {
  const observe = vi.spyOn(MutationObserver.prototype, 'observe')
  const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
  const observerFor = (element: Element) => {
    let owner: unknown
    observe.mock.calls.forEach(([target, options], index) => {
      if (target === element && options?.attributeFilter?.includes('data-tip'))
        owner = observe.mock.contexts[index]
    })
    expect(owner).toBeDefined()
    return owner
  }
  const view = ui()
  const bold = view.button('ribbonBoldTip')
  hover(bold)
  vi.advanceTimersByTime(500)
  const firstObserver = observerFor(bold)
  document.dispatchEvent(new Event('scroll'))
  expect(disconnect.mock.contexts).toContain(firstObserver)
  view.props.lang = 'fr'
  await settle()
  expect(tip()?.style.visibility).toBe('hidden')
  hover(bold)
  vi.advanceTimersByTime(100)
  expectVisible(bold, translate('fr', 'ribbonBoldTip'))
  const nextObserver = observerFor(bold)
  view.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="insert"]')!.click()
  await settle()
  expect(bold.isConnected).toBe(false)
  expect(tip()?.style.visibility).toBe('hidden')
  expect(bold.hasAttribute('aria-describedby')).toBe(false)
  expect(disconnect.mock.contexts).toContain(nextObserver)
  bold.setAttribute('data-tip', 'Detached control')
  await settle()
  expect(tip()?.style.visibility).toBe('hidden')
  const tab = view.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="insert"]')!
  hover(tab)
  vi.advanceTimersByTime(100)
  expect(tip()?.style.visibility).toBe('visible')
  const finalObserver = observerFor(tab)
  await view.dispose()
  expect(disconnect.mock.contexts).toContain(finalObserver)
  tab.setAttribute('data-tip', 'Disposed control')
  await settle()
  expect(tip()).toBeNull()
})
