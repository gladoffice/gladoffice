// SPDX-License-Identifier: Apache-2.0
import './helpers/lazy-parts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mount, unmount, tick, flushSync, type Component } from 'svelte'
import { LANGS, type Lang } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import {
  AUTOCORRECT_RULES,
  AUTOCORRECT_DEFAULTS,
  autocorrectPrefs,
} from '@gladoffice/docs-core/autocorrect-pref'
import { defaultPasteMode } from '@gladoffice/docs-core/editor/paste-options'
import {
  MEASUREMENT_UNITS,
  measurementUnit,
  setMeasurementUnit,
  MEASUREMENT_UNIT_KEY,
} from '../src/renderer/units'
import { SHORTCUTS, SHORTCUT_GROUPS, shortcutKeys } from '../src/renderer/shortcuts'
import Preferences from '../src/web-svelte/Preferences.svelte'
import Shortcuts from '../src/web-svelte/Shortcuts.svelte'
import AutoCorrect from '../src/web-svelte/AutoCorrect.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { pickOption } from './helpers/select'
vi.mock('react', () => {
  throw new Error('Svelte preference dialogs must not import React')
})
const disposers: (() => void | Promise<void>)[] = []
beforeEach(() => localStorage.clear())
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
function setup(
  View: Component<{ lang: Lang; onClose(): void }>,
  extra: { aiAvailable?: boolean } = {},
) {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.textContent = 'Open'
  opener.focus()
  const target = document.body.appendChild(document.createElement('div'))
  const close = vi.fn()
  const props = createComponentProps({ lang: 'en' as Lang, onClose: close, ...extra })
  const component = mount(View, { target, props })
  flushSync()
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  disposers.push(dispose)
  const change = async (input: HTMLInputElement | HTMLButtonElement, value: string) => {
    // the shared Select: pick the option, as the user does
    if (input.getAttribute('role') === 'combobox') pickOption(input, value)
    else {
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await tick()
  }
  return { target, props, close, opener, dispose, change }
}
it('Docs Svelte Preferences persists all measurement units and follows external changes', async () => {
  const ui = setup(Preferences)
  const select = ui.target.querySelector<HTMLButtonElement>('[role="combobox"]')!
  select.click()
  flushSync()
  expect(ui.target.querySelectorAll('[role="option"]')).toHaveLength(5)
  select.click()
  flushSync()
  // picking the unit already shown changes nothing, as on a select: start from the last one
  for (const unit of [...MEASUREMENT_UNITS].reverse()) {
    await ui.change(select, unit)
    expect(measurementUnit()).toBe(unit)
    expect(localStorage.getItem(MEASUREMENT_UNIT_KEY)).toBe(unit)
  }
  setMeasurementUnit('cm')
  await tick()
  expect(select.value).toBe('cm')
  localStorage.setItem(MEASUREMENT_UNIT_KEY, 'mm')
  window.dispatchEvent(new StorageEvent('storage', { key: MEASUREMENT_UNIT_KEY }))
  await tick()
  expect(select.value).toBe('mm')
  await ui.dispose()
  const reopened = setup(Preferences)
  expect(reopened.target.querySelector<HTMLButtonElement>('[role="combobox"]')!.value).toBe('mm')
})
it('Docs Svelte AutoCorrect persists every rule and paste mode and restores defaults', async () => {
  const ui = setup(AutoCorrect)
  const checks = [...ui.target.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
  expect(checks).toHaveLength(AUTOCORRECT_RULES.length)
  for (const [index, rule] of AUTOCORRECT_RULES.entries()) {
    expect(checks[index].checked).toBe(AUTOCORRECT_DEFAULTS[rule])
    checks[index].click()
    await tick()
    expect(autocorrectPrefs()[rule]).toBe(!AUTOCORRECT_DEFAULTS[rule])
  }
  const radios = [...ui.target.querySelectorAll<HTMLInputElement>('input[type=radio]')]
  for (const [index, mode] of ['source', 'merge', 'text'].entries()) {
    radios[index].click()
    await tick()
    expect(defaultPasteMode()).toBe(mode)
  }
  const restore = [...ui.target.querySelectorAll('button')].find(
    (button) => button.textContent === translate('en', 'appAcRestore'),
  )!
  restore.click()
  await tick()
  expect(autocorrectPrefs()).toEqual(AUTOCORRECT_DEFAULTS)
  expect(defaultPasteMode()).toBe('source')
  checks[0].click()
  await tick()
  checks[0].dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  expect(ui.close).toHaveBeenCalledOnce()
  expect(autocorrectPrefs().smartQuotes).toBe(false)
  await ui.dispose()
  const reopened = setup(AutoCorrect)
  expect(reopened.target.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(
    false,
  )
})
it('Docs Svelte Shortcuts lists the complete registry and filters names and platform chords', async () => {
  // AI commands (F7 Proofread) are listed only while an AI provider is configured
  const listed = (aiAvailable: boolean) => SHORTCUTS.filter((def) => aiAvailable || !def.ai)
  expect(listed(false)).toHaveLength(SHORTCUTS.length - 1)
  for (const aiAvailable of [true, false]) {
    const view = setup(Shortcuts, { aiAvailable })
    const rows = [...view.target.querySelectorAll('.shortcuts-row')]
    expect(rows.map((row) => row.querySelector('kbd')!.textContent)).toEqual(
      listed(aiAvailable).map((def) => shortcutKeys(def)),
    )
    expect(view.target.querySelectorAll('.shortcuts-group')).toHaveLength(SHORTCUT_GROUPS.length)
    const proofread = rows.findIndex(
      (row) =>
        row.querySelector('.shortcuts-label')!.textContent === translate('en', 'appScProofread'),
    )
    if (aiAvailable) {
      // in the Review group, after Word count and before Update field (F9)
      expect(rows[proofread - 1].querySelector('kbd')!.textContent).toBe(
        shortcutKeys(SHORTCUTS.find((def) => def.id === 'word-count')!),
      )
      expect(rows[proofread + 1].querySelector('kbd')!.textContent).toBe('F9')
    } else expect(proofread).toBe(-1)
    await view.dispose()
  }
  const ui = setup(Shortcuts)
  const input = ui.target.querySelector<HTMLInputElement>('input')!
  await ui.change(input, '  PAGE BREAK  ')
  expect(ui.target.querySelectorAll('.shortcuts-row')).toHaveLength(1)
  await ui.change(input, 'F9')
  expect(ui.target.querySelectorAll('.shortcuts-row')).toHaveLength(2)
  await ui.change(input, 'does-not-exist')
  expect(ui.target.querySelector('.shortcuts-empty')!.textContent).toBe(
    translate('en', 'appScNone'),
  )
})
it('Docs Svelte preference dialogs preserve focus and state across all 21 languages', async () => {
  for (const View of [Preferences, Shortcuts, AutoCorrect]) {
    const ui = setup(View)
    const control = ui.target.querySelector<HTMLInputElement | HTMLButtonElement>(
      'input, [role="combobox"]',
    )!
    if (control.getAttribute('role') === 'combobox') await ui.change(control, 'pi')
    else if (control.type === 'search') await ui.change(control, 'F9')
    else {
      control.click()
      await tick()
    }
    control.focus()
    for (const lang of LANGS) {
      ui.props.lang = lang
      await tick()
      expect(document.activeElement).toBe(control)
      const key =
        View === Preferences ? 'appPrefsTitle' : View === Shortcuts ? 'appScTitle' : 'appAcTitle'
      expect(ui.target.querySelector('dialog')!.getAttribute('aria-label')).toBe(
        translate(lang, key),
      )
      if (View === Preferences) expect(control.value).toBe('pi')
      else if (View === Shortcuts) {
        expect(control.value).toBe('F9')
        expect(ui.target.querySelectorAll('.shortcuts-row')).toHaveLength(2)
      } else expect((control as HTMLInputElement).checked).toBe(false)
    }
    await ui.dispose()
  }
})
it('Docs Svelte preference dialogs trap focus, respect composition and release listeners', async () => {
  for (const View of [Preferences, Shortcuts, AutoCorrect]) {
    const ui = setup(View)
    const controls = [
      ...ui.target.querySelectorAll<HTMLElement>('input, select, button:not([data-close])'),
    ]
    expect(document.activeElement).toBe(controls[0])
    const key = (element: HTMLElement, key: string, shiftKey = false, isComposing = false) =>
      element.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          shiftKey,
          isComposing,
          bubbles: true,
          cancelable: true,
        }),
      )
    // a native modal dialog keeps Tab inside (browser E2E covers it)
    expect(ui.target.querySelector('dialog')!.open).toBe(true)
    key(controls[0], 'Escape', false, true)
    expect(ui.close).not.toHaveBeenCalled()
    const next = vi.fn()
    ui.props.onClose = next
    await tick()
    key(controls[0], 'Escape')
    expect(next).toHaveBeenCalledOnce()
    // the backdrop: the dialog itself, outside its box
    const dialog = ui.target.querySelector('dialog')!
    dialog.getBoundingClientRect = () => new DOMRect(100, 100, 400, 200)
    dialog.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 5, clientY: 5 }))
    expect(next).toHaveBeenCalledTimes(2)
    await ui.dispose()
    expect(document.activeElement).toBe(ui.opener)
    key(ui.opener, 'Escape')
    expect(next).toHaveBeenCalledTimes(2)
  }
})
