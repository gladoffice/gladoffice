// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'
import Tools from '../src/web-svelte/HeaderFooterTools.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'
import type { HeaderFooterToolsProps } from '../src/renderer/header-footer-ui'

vi.mock('react', () => {
  throw new Error('Header/footer Svelte tools must not import React')
})
const disposers: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
  localStorage.clear()
})
function setup() {
  const target = document.body.appendChild(document.createElement('div'))
  const onAction = vi.fn()
  const props = createComponentProps<HeaderFooterToolsProps>({
    lang: 'en',
    info: {
      kind: 'header',
      section: 0,
      sectionCount: 2,
      variant: 'default',
      linked: null,
      headerDistTwips: 720,
      footerDistTwips: 720,
      titlePg: false,
      evenOddHf: false,
    },
    dropdown: null,
    canEdit: true,
    setDropdown: (update) => {
      props.dropdown = update(props.dropdown)
    },
    onAction,
  })
  const component = flushSync(() => mount(Tools, { target, props }))
  disposers.push(() => unmount(component))
  const button = (key: StringKey) =>
    [...target.querySelectorAll('button')].find(
      (b) =>
        (b.querySelector(':scope > span:last-child')?.textContent ?? b.textContent)?.trim() ===
        translate(props.lang, key),
    )!
  const click = (key: StringKey) => {
    button(key).click()
    flushSync()
  }
  return { target, props, onAction, button, click }
}
it('dispatches every header/footer menu action and closes its owned menu', () => {
  const { props, click, onAction } = setup()
  const cases: [StringKey, StringKey, object][] = [
    ['ribbonHeader', 'ribbonHfEditHeader', { type: 'edit', kind: 'header' }],
    ['ribbonHeader', 'ribbonHfRemoveHeader', { type: 'remove', kind: 'header' }],
    ['ribbonFooter', 'ribbonHfEditFooter', { type: 'edit', kind: 'footer' }],
    ['ribbonFooter', 'ribbonHfRemoveFooter', { type: 'remove', kind: 'footer' }],
    ...(['header', 'footer'] as const).flatMap((kind, i) =>
      (['left', 'center', 'right'] as const).map(
        (align, j) =>
          [
            'ribbonPageNumber',
            [
              'ribbonPnTopLeft',
              'ribbonPnTopCenter',
              'ribbonPnTopRight',
              'ribbonPnBottomLeft',
              'ribbonPnBottomCenter',
              'ribbonPnBottomRight',
            ][i * 3 + j],
            { type: 'pageNumber', kind, align },
          ] as [StringKey, StringKey, object],
      ),
    ),
    ['ribbonPageNumber', 'ribbonHfPnCurrent', { type: 'pageNumberHere' }],
    ['ribbonPageNumber', 'ribbonHfNumPages', { type: 'numPages' }],
    ['ribbonPageNumber', 'ribbonPnFormat', { type: 'pageNumberFormat' }],
    ['ribbonPageNumber', 'ribbonPnRemove', { type: 'removePageNumbers' }],
    ['ribbonHfDateTime', 'ribbonHfDate', { type: 'field', instr: 'DATE' }],
    ['ribbonHfDateTime', 'ribbonHfTime', { type: 'field', instr: 'TIME' }],
  ]
  for (const [menu, item, action] of cases) {
    click(menu)
    click(item)
    expect(onAction).toHaveBeenLastCalledWith(action)
    expect(props.dropdown).toBeNull()
  }
  expect(onAction).toHaveBeenCalledTimes(cases.length)
})
it('retains navigation, section flags and first-section link restrictions', () => {
  const { props, click, button, onAction } = setup()
  expect(button('ribbonHfLinkPrev').disabled).toBe(true)
  click('ribbonHfGoToFooter')
  expect(onAction).toHaveBeenLastCalledWith({ type: 'goto', kind: 'footer' })
  flushSync(() => {
    props.info = {
      ...props.info,
      kind: 'footer',
      section: 1,
      linked: true,
      titlePg: true,
      evenOddHf: true,
    }
  })
  for (const [key, action] of [
    ['ribbonHfGoToHeader', { type: 'goto', kind: 'header' }],
    ['ribbonHfLinkPrev', { type: 'linkToPrevious', on: false }],
    ['ribbonDiffFirstPage', { type: 'titlePg', on: false }],
    ['ribbonDiffOddEven', { type: 'evenOddHf', on: false }],
  ] as [StringKey, object][]) {
    click(key)
    expect(onAction).toHaveBeenLastCalledWith(action)
  }
})
it('guards editing commands after permission loss and keeps Close available', () => {
  const { target, props, click, onAction } = setup()
  click('ribbonPageNumber')
  flushSync(() => {
    props.canEdit = false
  })
  for (const button of target.querySelectorAll('button'))
    if (!button.classList.contains('hf-close')) {
      expect(button.disabled).toBe(true)
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    }
  expect(onAction).not.toHaveBeenCalled()
  expect([...target.querySelectorAll('input')].every((input) => input.disabled)).toBe(true)
  click('ribbonHfClose')
  expect(onAction).toHaveBeenCalledExactlyOnceWith({ type: 'close' })
})
it('keeps distance drafts and focus across all 21 languages and clamps commits', () => {
  const { target, props, onAction } = setup()
  const input = target.querySelector<HTMLInputElement>('input')!
  input.focus()
  input.value = '1.'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  for (const code of LANGS) {
    flushSync(() => {
      props.lang = code
    })
    expect(target.querySelector('input')).toBe(input)
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('1.')
    expect(input.getAttribute('aria-label')).toBe(translate(code, 'ribbonHfHeaderFromTop'))
  }
  flushSync(() => {
    props.lang = 'en'
  })
  input.value = '999 in'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.blur()
  flushSync()
  expect(onAction).toHaveBeenLastCalledWith({ type: 'distance', kind: 'header', twips: 31680 })
  const footer = target.querySelectorAll<HTMLInputElement>('input')[1]
  footer.focus()
  footer.value = '-1 in'
  footer.dispatchEvent(new Event('input', { bubbles: true }))
  footer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  flushSync()
  expect(onAction).toHaveBeenLastCalledWith({ type: 'distance', kind: 'footer', twips: 0 })
})
it('closes an open header/footer menu with Escape', () => {
  const { target, props, click, onAction, button } = setup()
  click('ribbonHeader')
  target
    .querySelector('[data-rb-panel] button')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  flushSync()
  expect(props.dropdown).toBeNull()
  expect(document.activeElement).toBe(button('ribbonHeader'))
  expect(onAction).not.toHaveBeenCalled()
})

it.each(['header', 'footer'] as const)(
  'keeps the %s subeditor open when a distance commit refocuses it synchronously',
  async (kind) => {
    // Safari focuses immediately inside Tiptap's focus command. Keep its later
    // animation-frame scroll outside this jsdom test and exercise the real editor.
    const animationFrame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0)
    const { target, onAction } = setup()
    target.classList.add('ribbon')
    const host = document.body.appendChild(document.createElement('div'))
    const onCommit = vi.fn(),
      onExit = vi.fn()
    const handle = mountHfEditor(host, {
      value: { text: 'Uncommitted header or footer draft' },
      pageNo: '1',
      pageTotal: '1',
      spellcheck: false,
      onCommit,
      onExit,
    })
    try {
      handle.editor.view.focus()
      const input = target.querySelectorAll<HTMLInputElement>('input')[kind === 'header' ? 0 : 1]
      input.focus()
      expect(handle.editor.isDestroyed).toBe(false)
      onAction.mockImplementation(() => handle.editor.view.focus())
      input.value = '0.75 in'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
      await Promise.resolve()
      flushSync()
      expect(onAction).toHaveBeenCalledExactlyOnceWith({ type: 'distance', kind, twips: 1080 })
      expect(handle.editor.isDestroyed).toBe(false)
      expect(document.activeElement).toBe(handle.editor.view.dom)
      expect(handle.editor.getText()).toBe('Uncommitted header or footer draft')
      expect(onCommit).not.toHaveBeenCalled()
      expect(onExit).not.toHaveBeenCalled()
    } finally {
      handle.discard()
      animationFrame.mockRestore()
    }
  },
)
