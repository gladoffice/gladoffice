// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The Keyboard Shortcuts sheet: renders the registry grouped,
 * filters as you type, and closes on Escape / backdrop like the other modals.
 */
import { describe, expect, it, vi } from 'vitest'
import ShortcutsDialog from '../src/web-svelte/Shortcuts.svelte'
import { act, render as mountSvelte } from './helpers/native-test-ui'
import { SHORTCUTS } from '../src/renderer/shortcuts'
import { translate } from '@gladoffice/docs-core/i18n/locale'
const t = (key: Parameters<typeof translate>[1]) => translate('en', key)

function render(onClose = () => {}, aiAvailable = true) {
  const { container, unmount } = mountSvelte(ShortcutsDialog, { onClose, lang: 'en', aiAvailable })
  return {
    container,
    rows: () => [...container.querySelectorAll('.shortcuts-row')],
    type: (value: string) => {
      const input = container.querySelector<HTMLInputElement>('.shortcuts-filter')!
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      act(() => {
        setter.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    },
    unmount,
  }
}

describe('ShortcutsDialog', () => {
  it('lists every registry entry under a group heading', () => {
    const view = render()
    expect(view.rows().length).toBe(SHORTCUTS.length)
    expect(view.container.querySelectorAll('.shortcuts-group h3').length).toBeGreaterThan(3)
    view.unmount()
  })

  it('Docs Shortcuts hides the AI shortcuts until AI is configured', () => {
    const labels = (view: ReturnType<typeof render>) =>
      view.rows().map((row) => row.querySelector('.shortcuts-label')!.textContent)
    const off = render(undefined, false)
    expect(labels(off)).not.toContain(t('appScProofread'))
    expect(off.rows().length).toBe(SHORTCUTS.filter((def) => !def.ai).length)
    off.unmount()
    const on = render()
    expect(labels(on)).toContain(t('appScProofread'))
    on.unmount()
  })

  it('filters by command name and by chord', () => {
    const view = render()
    view.type(t('ribbonPageBreak'))
    expect(view.rows().length).toBe(1)
    view.type('F9')
    expect(view.rows().map((row) => row.querySelector('.shortcuts-label')!.textContent)).toEqual([
      t('appUpdateField'),
      t('appToggleFieldCodes'),
    ])
    view.type('nothing here')
    expect(view.rows().length).toBe(0)
    expect(view.container.querySelector('.shortcuts-empty')).not.toBeNull()
    view.unmount()
  })

  it('closes on Escape and on a backdrop click', () => {
    const onClose = vi.fn()
    const view = render(onClose)
    const dialog = view.container.querySelector('dialog')!
    act(() => {
      view.container
        .querySelector<HTMLElement>('dialog')!
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        )
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    // the backdrop: the dialog itself, outside its box
    dialog.getBoundingClientRect = () => new DOMRect(100, 100, 400, 200)
    act(() => {
      dialog.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 5, clientY: 5 }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)
    view.unmount()
  })
})
