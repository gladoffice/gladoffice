// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: test shortcuts directly in the Svelte dialog.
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

function render(onClose = () => {}) {
  const { container, unmount } = mountSvelte(ShortcutsDialog, { onClose, lang: 'en' })
  return {
    container,
    rows: () => [...container.querySelectorAll('.sc-row')],
    type: (value: string) => {
      const input = container.querySelector<HTMLInputElement>('.sc-filter')!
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
    expect(view.container.querySelectorAll('.sc-group h3').length).toBeGreaterThan(3)
    view.unmount()
  })

  it('filters by command name and by chord', () => {
    const view = render()
    view.type(t('ribbonPageBreak'))
    expect(view.rows().length).toBe(1)
    view.type('F9')
    expect(view.rows().map((row) => row.querySelector('.sc-label')!.textContent)).toEqual([
      t('appUpdateField'),
      t('appToggleFieldCodes'),
    ])
    view.type('nothing here')
    expect(view.rows().length).toBe(0)
    expect(view.container.querySelector('.sc-empty')).not.toBeNull()
    view.unmount()
  })

  it('closes on Escape and on a backdrop click', () => {
    const onClose = vi.fn()
    const view = render(onClose)
    const backdrop = view.container.querySelector<HTMLElement>('.modal-backdrop')!
    act(() => {
      view.container
        .querySelector<HTMLElement>('[role=dialog]')!
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        )
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    act(() => {
      backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)
    view.unmount()
  })
})
