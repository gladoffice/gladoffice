// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { tick } from 'svelte'
import { readFileSync } from 'node:fs'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  mountNativeRibbon,
  stubRibbonResizeObserver,
  type NativeRibbon,
} from './helpers/native-ribbon'

let editor: Editor
let view: NativeRibbon
const styles: HTMLStyleElement[] = []

beforeEach(() => {
  localStorage.clear()
  stubRibbonResizeObserver()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  // The production entry loads the inherited renderer rules after the Svelte rules.
  for (const path of ['../src/web-svelte/ribbon.css', '../src/renderer/styles.css']) {
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = readFileSync(new URL(path, import.meta.url), 'utf8')
    styles.push(style)
  }
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Ribbon target' }] }],
    },
  })
  editor.commands.setTextSelection({ from: 1, to: 7 })
})

afterEach(() => {
  view?.dispose()
  editor.destroy()
  styles.splice(0).forEach((style) => style.remove())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function settle() {
  for (let index = 0; index < 12; index++) await tick()
}

function measure(width: number, fold: boolean) {
  const root = view.container.querySelector<HTMLElement>('.docs-ribbon')!
  const body = root.querySelector<HTMLElement>('.ribbon-body')!
  const groups = [...root.querySelectorAll<HTMLElement>('.ribbon-group')]
  Object.defineProperty(body, 'clientWidth', { configurable: true, get: () => width })
  Object.defineProperty(body, 'scrollWidth', {
    configurable: true,
    get: () => {
      if (!fold) return root.classList.contains('ribbon-compact') ? width : width + 2
      return (
        groups.filter((group) => !group.classList.contains('docs-ribbon-group-folded')).length *
          (root.classList.contains('ribbon-compact') ? 100 : 200) +
        root.querySelectorAll('[data-ribbon-fold]').length * 20
      )
    },
  })
  window.dispatchEvent(new Event('resize'))
  return { root, body, groups, resize: (value: number) => (width = value) }
}

it.each(['manual', 'automatic'] as const)(
  'keeps all Insert link commands in a content-sized %s compact band',
  async (density) => {
    if (density === 'manual') localStorage.setItem('gladoffice.docs.ribbonCollapsed', 'compact')
    view = mountNativeRibbon(editor, 'en')
    view.container.querySelector<HTMLButtonElement>('[data-ribbon-tab="insert"]')!.click()
    await settle()
    const { root, body } = measure(1280, false)
    await settle()
    expect(root.classList.contains('ribbon-compact')).toBe(true)
    expect(root.dataset.autoCompact).toBe(String(density === 'automatic'))
    expect(getComputedStyle(body).height).toBe('auto')
    expect(getComputedStyle(body).minHeight).toBe('38px')
    const before = editor.getJSON()
    const selection = editor.state.selection.toJSON()
    for (const name of ['Link', 'Bookmark', 'Cross-reference']) {
      const button = [...body.querySelectorAll('button')].find(
        (element) => element.textContent?.trim() === name,
      )!
      expect(button).toBeDefined()
      expect(button.disabled).toBe(false)
      button.click()
      await settle()
      const dialog = document.querySelector('[role="dialog"]')!
      expect(dialog).not.toBeNull()
      dialog.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
      await settle()
      expect(document.querySelector('[role="dialog"]')).toBeNull()
      expect(document.activeElement).toBe(button)
    }
    expect(editor.getJSON()).toEqual(before)
    expect(editor.state.selection.toJSON()).toEqual(selection)
  },
)

it('draws the letters of its icons where they belong in a right-to-left interface', async () => {
  view = mountNativeRibbon(editor, 'ar')
  view.container.dir = 'rtl'
  view.container.querySelector<HTMLButtonElement>('[data-ribbon-tab="insert"]')!.click()
  await settle()
  const pi = [...view.container.querySelectorAll('svg text')].find(
    (letter) => letter.textContent?.trim() === 'π',
  )!
  expect(getComputedStyle(pi).direction).toBe('ltr')
})

it('keeps wrapped Home fold launchers in a content-sized band and restores their commands', async () => {
  const onFind = vi.fn()
  view = mountNativeRibbon(editor, 'en', { onFind })
  const before = editor.getJSON()
  const selection = editor.state.selection.toJSON()
  const { root, body, groups, resize } = measure(220, true)
  const find = [...body.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === 'Find',
  )!
  await settle()
  expect(root.classList.contains('ribbon-compact')).toBe(true)
  expect(root.classList.contains('docs-ribbon-has-folds')).toBe(true)
  expect(getComputedStyle(body).height).toBe('auto')
  expect(getComputedStyle(body.querySelector('.docs-ribbon-folds')!).flexWrap).toBe('wrap')
  const launcher = body.querySelector<HTMLButtonElement>(
    '[data-ribbon-fold][aria-label="Editing"]',
  )!
  expect(launcher).not.toBeNull()
  launcher.focus()
  launcher.click()
  await settle()
  expect(document.activeElement).toBe(find)
  find.click()
  expect(onFind).toHaveBeenCalledOnce()
  await settle()
  // Find closes the popup, which would cover its panel
  expect(launcher.getAttribute('aria-expanded')).toBe('false')
  launcher.click()
  await settle()
  expect(launcher.getAttribute('aria-expanded')).toBe('true')
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
  await settle()
  expect(document.activeElement).toBe(launcher)
  resize(2000)
  window.dispatchEvent(new Event('resize'))
  await settle()
  expect(root.querySelector('[data-ribbon-fold]')).toBeNull()
  expect([...root.querySelectorAll('.ribbon-group')]).toEqual(groups)
  expect(find.isConnected).toBe(true)
  expect(editor.getJSON()).toEqual(before)
  expect(editor.state.selection.toJSON()).toEqual(selection)
})
