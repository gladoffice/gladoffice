// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { flushSync } from 'svelte'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  defaultMeasurementUnit,
  formatLength,
  fromUnit,
  measurementUnit,
  setMeasurementUnit,
  toUnit,
} from '../src/renderer/units'
import LengthInput from '../src/web-svelte/LengthInput.svelte'
import MarginDialog from '../src/web-svelte/MarginDialog.svelte'
import ParagraphDialog from '../src/web-svelte/ParagraphDialog.svelte'
import { rulerTicks } from '../src/renderer/ruler-model'
import {
  firstLineFromSpecial,
  pickSpecial,
  specialFromFirstLine,
} from '../src/renderer/components/paragraph-special-indent'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { mountSvelte } from './helpers/mount-svelte'

vi.mock('react', () => {
  throw new Error('Measurement tests must mount native Svelte without React')
})

beforeAll(() => {
  Element.prototype.scrollTo ??= () => {}
})

afterEach(() => {
  setMeasurementUnit(null)
})

function typeAndBlur(input: HTMLInputElement, text: string) {
  flushSync(() => {
    input.focus()
    input.value = text
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  })
}

describe('measurement units', () => {
  it('defaults to inches only for the inch countries', () => {
    expect(defaultMeasurementUnit('en-US')).toBe('in')
    expect(defaultMeasurementUnit('en')).toBe('in')
    expect(defaultMeasurementUnit('en-LR')).toBe('in')
    expect(defaultMeasurementUnit('my-MM')).toBe('in')
    expect(defaultMeasurementUnit('en-GB')).toBe('cm')
    expect(defaultMeasurementUnit('zh-CN')).toBe('cm')
    expect(defaultMeasurementUnit('zh-Hant-TW')).toBe('cm')
    expect(defaultMeasurementUnit('de')).toBe('cm')
  })

  it('persists the user choice over the locale default', () => {
    setMeasurementUnit('pt')
    expect(measurementUnit()).toBe('pt')
    expect(localStorage.getItem('gladoffice.docs.measurementUnit')).toBe('pt')
    setMeasurementUnit(null)
    expect(localStorage.getItem('gladoffice.docs.measurementUnit')).toBeNull()
  })

  it('converts and rounds per unit', () => {
    expect(toUnit(1440, 'in')).toBe(1)
    expect(toUnit(1440, 'cm')).toBe(2.54)
    expect(toUnit(1440, 'mm')).toBe(25.4)
    expect(toUnit(1440, 'pt')).toBe(72)
    expect(toUnit(1440, 'pi')).toBe(6)
    expect(toUnit(1080, 'cm')).toBe(1.91)
    expect(toUnit(1000, 'mm')).toBe(17.6)
    expect(fromUnit(2.54, 'cm')).toBe(1440)
    expect(fromUnit(12, 'pt')).toBe(240)
    expect(fromUnit(3, 'pi')).toBe(720)
  })

  it('formats with the untranslated unit symbol', () => {
    expect(formatLength(1440, 'in')).toBe('1 in')
    expect(formatLength(720, 'in')).toBe('0.5 in')
    expect(formatLength(1440, 'cm')).toBe('2.54 cm')
    expect(formatLength(567, 'cm')).toBe('1 cm')
    expect(formatLength(1440, 'mm')).toBe('25.4 mm')
    expect(formatLength(240, 'pt')).toBe('12 pt')
    expect(formatLength(720, 'pi')).toBe('3 pi')
    expect(formatLength(-360, 'pt')).toBe('-18 pt')
    expect(formatLength(0, 'cm')).toBe('0 cm')
  })
})

describe('LengthInput', () => {
  it('docs: a length field shows its unit inside and takes typed units', () => {
    setMeasurementUnit('cm')
    const onCommit = vi.fn()
    const { container, cleanup: unmount } = mountSvelte(LengthInput, {
      value: 1440,
      onCommit,
      ariaLabel: 'Left',
    })
    const input = container.querySelector<HTMLInputElement>('input')!
    const unit = container.querySelector<HTMLElement>('.gladoffice-unit')!
    expect(input.value).toBe('2.54')
    expect(unit.textContent).toBe('cm')
    expect(input.getAttribute('aria-describedby')).toBe(unit.id)
    typeAndBlur(input, '1 in')
    expect(onCommit).not.toHaveBeenCalled()
    typeAndBlur(input, '36pt')
    expect(onCommit).toHaveBeenLastCalledWith(720)
    typeAndBlur(input, '2 厘米')
    expect(onCommit).toHaveBeenLastCalledWith(1134)
    typeAndBlur(input, '96px')
    expect(onCommit).toHaveBeenLastCalledWith(1440)
    typeAndBlur(input, '2 furlongs')
    expect(onCommit).toHaveBeenCalledTimes(3)
    expect(input.value).toBe('2.54')
    flushSync(() => input.blur())
    flushSync(() => setMeasurementUnit('in'))
    expect(unit.textContent).toBe('in')
    expect(input.value).toBe('1')
    unmount()
  })

  it('a live field typed back to its value before leaving applies that value', () => {
    setMeasurementUnit('in')
    const onCommit = vi.fn()
    const { container, cleanup: unmount } = mountSvelte(LengthInput, {
      value: 1440,
      onCommit,
      live: true,
      ariaLabel: 'Top',
    })
    const input = container.querySelector<HTMLInputElement>('input')!
    const type = (text: string) =>
      flushSync(() => {
        input.value = text
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    flushSync(() => input.focus())
    type('2')
    expect(onCommit).toHaveBeenLastCalledWith(2880)
    type('1')
    expect(onCommit).toHaveBeenLastCalledWith(1440)
    flushSync(() => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    expect(onCommit).toHaveBeenCalledTimes(2)
    expect(input.value).toBe('1')
    unmount()
  })

  it('a live field left with an unreadable value goes back to its value from before the typing', () => {
    setMeasurementUnit('in')
    const onCommit = vi.fn()
    const { container, cleanup: unmount } = mountSvelte(LengthInput, {
      value: 1440,
      onCommit,
      live: true,
      ariaLabel: 'Top',
    })
    const input = container.querySelector<HTMLInputElement>('input')!
    flushSync(() => input.focus())
    for (const text of ['2', '2e', '2em'])
      flushSync(() => {
        input.value = text
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    flushSync(() => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    expect(onCommit).toHaveBeenLastCalledWith(1440)
    expect(input.value).toBe('1')
    unmount()
  })

  it('shows the preferred unit, commits twips on blur and keeps untouched values exact', () => {
    setMeasurementUnit('cm')
    const onCommit = vi.fn()
    const { container, cleanup: unmount } = mountSvelte(LengthInput, {
      value: 1080,
      onCommit,
      ariaLabel: 'Left',
    })
    const input = container.querySelector<HTMLInputElement>('input')!
    expect(input.value).toBe('1.91')
    typeAndBlur(input, '1.91')
    expect(onCommit).not.toHaveBeenCalled()
    typeAndBlur(input, '1"')
    expect(onCommit).toHaveBeenLastCalledWith(1440)
    expect(input.value).toBe('2.54')
    typeAndBlur(input, 'nonsense')
    expect(onCommit).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('clamps to the bounds and steps on the unit grid with the arrow keys', () => {
    setMeasurementUnit('in')
    const onCommit = vi.fn()
    const { container, cleanup: unmount } = mountSvelte(LengthInput, {
      value: 1440,
      onCommit,
      min: -720,
      max: 2880,
    })
    const input = container.querySelector<HTMLInputElement>('input')!
    expect(input.value).toBe('1')
    typeAndBlur(input, '9')
    expect(onCommit).toHaveBeenLastCalledWith(2880)
    expect(input.value).toBe('2')
    typeAndBlur(input, '-3')
    expect(onCommit).toHaveBeenLastCalledWith(-720)
    flushSync(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    })
    expect(onCommit).toHaveBeenLastCalledWith(-576)
    expect(input.value).toBe('-0.4')
    unmount()
  })

  it('does not drift a committed value when Enter is followed by blur', () => {
    setMeasurementUnit('cm')
    const onCommit = vi.fn()
    const { container, cleanup: unmount } = mountSvelte(LengthInput, {
      value: 0,
      onCommit,
    })
    const input = container.querySelector<HTMLInputElement>('input')!
    flushSync(() => {
      input.focus()
      input.value = '0.7 in'
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    // 1008 twips shows as 1.78 cm, which would re-parse to 1009
    expect(input.value).toBe('1.78')
    flushSync(() => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(1008)
    unmount()
  })

  it('commits readable keystrokes live for dialogs, formatting only on blur', () => {
    setMeasurementUnit('cm')
    const onCommit = vi.fn()
    const { container, cleanup: unmount } = mountSvelte(LengthInput, {
      value: 0,
      onCommit,
      live: true,
    })
    const input = container.querySelector<HTMLInputElement>('input')!
    const type = (v: string) =>
      flushSync(() => {
        input.focus()
        input.value = v
        input.dispatchEvent(new InputEvent('input', { bubbles: true }))
      })
    type('0 ')
    expect(onCommit).not.toHaveBeenCalled()
    type('1"')
    expect(onCommit).toHaveBeenLastCalledWith(1440)
    type('1" x')
    expect(onCommit).toHaveBeenCalledTimes(1)
    type('2')
    expect(onCommit).toHaveBeenLastCalledWith(1134)
    expect(input.value).toBe('2')
    flushSync(() => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    expect(onCommit).toHaveBeenCalledTimes(2)
    expect(input.value).toBe('2')
    unmount()
  })

  it('re-renders in the new unit when the preference changes', () => {
    setMeasurementUnit('cm')
    const { container, cleanup: unmount } = mountSvelte(LengthInput, {
      value: 1440,
      onCommit: () => {},
    })
    const input = container.querySelector<HTMLInputElement>('input')!
    expect(input.value).toBe('2.54')
    flushSync(() => setMeasurementUnit('pt'))
    expect(input.value).toBe('72')
    expect(container.querySelector('.gladoffice-unit')!.textContent).toBe('pt')
    unmount()
  })
})

describe('ruler graduation', () => {
  const labels = (unit: Parameters<typeof rulerTicks>[2]) =>
    rulerTicks(12240, 1440, unit)
      .filter((t) => t.kind === 'num')
      .sort((a, b) => a.pos - b.pos)
      .map((t) => `${t.label}@${Math.round(t.pos)}`)

  it('numbers outward from the left margin per unit', () => {
    expect(labels('in')).toEqual([
      '1@0',
      '1@2880',
      '2@4320',
      '3@5760',
      '4@7200',
      '5@8640',
      '6@10080',
      '7@11520',
    ])
    expect(labels('pt').slice(0, 4)).toEqual(['72@0', '36@720', '36@2160', '72@2880'])
    expect(labels('pi').slice(0, 3)).toEqual(['6@0', '6@2880', '12@4320'])
    expect(labels('cm').slice(0, 5)).toEqual(['2@306', '1@873', '1@2007', '2@2574', '3@3141'])
    expect(labels('mm').slice(0, 3)).toEqual(['20@306', '10@873', '10@2007'])
  })

  it('places eighth-inch minors and half-inch mids for inches', () => {
    const ticks = rulerTicks(2880, 1440, 'in').sort((a, b) => a.pos - b.pos)
    expect(ticks.map((t) => t.kind)).toEqual([
      'num',
      'minor',
      'minor',
      'minor',
      'mid',
      'minor',
      'minor',
      'minor',
      'minor',
      'minor',
      'minor',
      'mid',
      'minor',
      'minor',
      'minor',
      'num',
    ])
  })
})

describe('MarginDialog', () => {
  it('shows the margins in the preferred unit and applies parsed twips', () => {
    setMeasurementUnit('in')
    const onApply = vi.fn()
    const { container, cleanup: unmount } = mountSvelte(MarginDialog, {
      lang: 'en',
      margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
      mirror: false,
      pageWidth: 12240,
      pageHeight: 15840,
      onApply,
      onClose: () => {},
    })
    const inputs = container.querySelectorAll<HTMLInputElement>('input')
    expect([...inputs].map((i) => i.value)).toEqual(['1', '1', '1', '1'])
    typeAndBlur(inputs[2], '2 cm')
    const ok = [...container.querySelectorAll('button')].find((b) => b.textContent === 'OK')!
    flushSync(() => ok.click())
    expect(onApply).toHaveBeenCalledWith(
      { top: 1440, right: 1440, bottom: 1440, left: 1134 },
      false,
    )
    unmount()
  })
})

describe('Paragraph dialog Special indents', () => {
  it('maps w:ind firstLine to Word’s Special dropdown and back', () => {
    expect(specialFromFirstLine(720)).toEqual({ special: 'firstLine', by: 720 })
    expect(specialFromFirstLine(-360)).toEqual({ special: 'hanging', by: 360 })
    expect(specialFromFirstLine(null)).toEqual({ special: 'none', by: 0 })
    expect(firstLineFromSpecial({ special: 'firstLine', by: 720 })).toBe(720)
    expect(firstLineFromSpecial({ special: 'hanging', by: 360 })).toBe(-360)
    expect(firstLineFromSpecial({ special: 'none', by: 360 })).toBeNull()
    expect(firstLineFromSpecial({ special: 'hanging', by: 0 })).toBeNull()
    expect(pickSpecial({ special: 'none', by: 0 }, 'hanging')).toEqual({
      special: 'hanging',
      by: 720,
    })
    expect(pickSpecial({ special: 'firstLine', by: 300 }, 'hanging')).toEqual({
      special: 'hanging',
      by: 300,
    })
    expect(pickSpecial({ special: 'hanging', by: 300 }, 'none')).toEqual({ special: 'none', by: 0 })
  })

  it('writes a hanging indent and a negative left indent through the dialog', () => {
    setMeasurementUnit('cm')
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            attrs: { docxIndex: 0, indentFirstLine: 720 },
            content: [{ type: 'text', text: 'Indented' }],
          },
        ],
      },
    })
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2, 2)))
    const { container, cleanup: unmount } = mountSvelte(ParagraphDialog, {
      lang: 'en',
      editor,
      onClose: () => {},
      pageWidth: 12240,
    })
    const special = container.querySelector<HTMLButtonElement>('.gs-dd-btn[aria-label="Special"]')!
    expect(special.dataset.value).toBe('firstLine')
    const by = container.querySelector<HTMLInputElement>('input[aria-label="By"]')!
    expect(by.value).toBe('1.27')
    flushSync(() => special.click())
    flushSync(() =>
      container.querySelector<HTMLButtonElement>('.gs-dd-item[data-value="hanging"]')!.click(),
    )
    typeAndBlur(container.querySelector<HTMLInputElement>('input[aria-label="By"]')!, '0.5"')
    typeAndBlur(
      container.querySelector<HTMLInputElement>('input[aria-label="Left indent"]')!,
      '-1 cm',
    )
    const ok = [...container.querySelectorAll('button')].find((b) => b.textContent === 'OK')!
    flushSync(() => ok.click())
    const attrs = editor.getAttributes('docParagraph')
    expect(attrs.indentFirstLine).toBe(-720)
    expect(attrs.indentLeft).toBe(-567)
    unmount()
    editor.destroy()
  })
})
