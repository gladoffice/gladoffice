// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The text toolbar's formatting commands (docs/spec/editors.md, Rich text), clicked in the
// context toolbar: each asserts the style the text really gets, not only the control's state.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { rangeStyle, textParagraphs } from '../../text/runs'
import type { TextElement } from '../../types'
import { createDocument, createText } from '../../utils/factory'
import { loadLazyParts } from '../lazy-parts'
import ContextToolbar from './ContextToolbar.svelte'

beforeAll(() => loadLazyParts(), 120_000)

let bar: ReturnType<typeof render> | undefined

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 800, height: 600 }))
})
afterEach(() => {
  bar?.unmount()
  bar = undefined
  document.body.replaceChildren()
})

/** a text box, selected, with the context toolbar drawn */
function textBox(partial: Partial<TextElement> = {}) {
  const box = createText({ text: 'Hello world', ...partial })
  editor.addElements([box])
  editor.select([box.id])
  bar = render(ContextToolbar)
  flushSync()
  return box.id
}

const el = (id: string) => editor.page.elements.find((e) => e.id === id) as TextElement
const whole = (id: string) => rangeStyle(el(id), 0, el(id).text.length)
/** the controls with this coverage id (docs/testing/coverage.md), compared as text: jsdom's
 * selector engine misreads an `&` inside a quoted attribute value */
const commands = (id: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLElement>('[data-command]')].filter(
    (e) => e.getAttribute('data-command') === `toolbar.text.${id}`,
  )
/** the one control with this coverage id, or the one `match` picks among several */
const command = <T extends HTMLElement = HTMLButtonElement>(
  id: string,
  match: (e: HTMLElement) => boolean = () => true,
): T => {
  const found = commands(id).filter(match)
  if (found.length !== 1) throw new Error(`${found.length} controls toolbar.text.${id}`)
  return found[0] as T
}
const click = async (id: string, match?: (e: HTMLElement) => boolean) => {
  await fireEvent.click(command(id, match))
  flushSync()
}
const slide = async (id: string, value: number) => {
  const input = command<HTMLInputElement>(id)
  input.value = String(value)
  await fireEvent.input(input)
  await fireEvent.change(input)
  flushSync()
}
/** a popover's trigger, beside the controls inside it that share its id (and say which they are) */
const trigger = (e: HTMLElement) =>
  !e.dataset.direction && !e.dataset.columns && !e.closest('[data-list-gallery]')
/** the document becomes a deck (sizes and spacing in points, 2 px each) */
const deck = () =>
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' })
/** the value a slider row shows beside its name */
const readout = (id: string) =>
  command<HTMLInputElement>(id).closest('.slider-row')!.querySelector('.value')!.textContent
/** the unit drawn inside a field: its accessible description */
const unitOf = (field: HTMLInputElement) =>
  document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent
/** types into a field and presses Enter */
const commit = async (field: HTMLInputElement, text: string) => {
  await fireEvent.input(field, { target: { value: text } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  flushSync()
}
/** select characters [start, end) of a box in the in-place editor */
const selectChars = (id: string, start: number, end: number) => {
  editor.startTextEdit(id)
  editor.textSelection = { id, start, end }
  flushSync()
}

describe('character formatting', () => {
  it('Bold sets weight 700 on the whole box and a second click sets 400 again', async () => {
    const id = textBox()
    await click('Bold')
    expect(el(id).fontWeight).toBe(700)
    await click('Bold')
    expect(el(id).fontWeight).toBe(400)
    editor.undo()
    expect(el(id).fontWeight).toBe(700)
  })

  it('Bold on a selection makes only the selected characters 700', async () => {
    const id = textBox()
    selectChars(id, 0, 5)
    await click('Bold')
    expect(rangeStyle(el(id), 0, 5).fontWeight).toBe(700)
    expect(rangeStyle(el(id), 6, 11).fontWeight).toBe(400)
    expect(el(id).fontWeight).toBe(400)
  })

  it('Italic, Underline and Strikethrough each switch their mark on and off', async () => {
    const id = textBox()
    for (const [label, key] of [
      ['Italic', 'italic'],
      ['Underline', 'underline'],
      ['Strikethrough', 'strike'],
    ] as const) {
      await click(label)
      expect(whole(id)[key], label).toBe(true)
      await click(label)
      expect(whole(id)[key], label).toBe(false)
    }
  })

  it('Subscript lowers the text and a second click sets it back to the baseline', async () => {
    const id = textBox()
    await click('Subscript')
    expect(el(id).baseline).toBe('sub')
    await click('Subscript')
    expect(el(id).baseline ?? 'none').toBe('none')
  })

  it('Decrease font size steps the box down one size', async () => {
    const id = textBox({ fontSize: 24 })
    await click('Decrease font size')
    expect(el(id).fontSize).toBeLessThan(24)
  })

  it('Text highlight color marks the selected characters and No color clears it', async () => {
    const id = textBox()
    selectChars(id, 0, 5)
    await click('Text highlight color', (e) => !e.dataset.highlight)
    await click('Text highlight color', (e) => e.dataset.highlight === '#00ff00')
    expect(rangeStyle(el(id), 0, 5).highlight).toBe('#00ff00')
    expect(rangeStyle(el(id), 6, 11).highlight ?? '').toBe('')
    await click('Text highlight color', (e) => !e.dataset.highlight)
    await click('No color')
    expect(rangeStyle(el(id), 0, 5).highlight ?? '').toBe('')
  })

  it('Weight and width: the Weight slider sets the weight and Width the font stretch', async () => {
    const id = textBox({ fontFamily: 'Anybody' })
    await click('Weight and width')
    await slide('Weight', 300)
    expect(el(id).fontWeight).toBe(300)
    // a family hosted with a width axis draws the Width slider
    expect(commands('Width'), 'Anybody has a width axis').toHaveLength(1)
    await slide('Width', 80)
    expect(el(id).fontStretch).toBe(80)
  })

  it('Weight and width on a family without a width axis says so', async () => {
    textBox({ fontFamily: 'Inter' })
    await click('Weight and width')
    expect(commands('Weight')).toHaveLength(1)
    expect(commands('Width')).toHaveLength(0)
    expect(document.querySelector('[data-no-width-axis]')).not.toBeNull()
  })

  it('Clear formatting with a selection removes only the selected characters’ own styles', async () => {
    const id = textBox()
    selectChars(id, 0, 8)
    await click('Bold')
    await click('Italic')
    expect(rangeStyle(el(id), 0, 8)).toMatchObject({ fontWeight: 700, italic: true })
    selectChars(id, 0, 5)
    await click('Clear formatting')
    expect(rangeStyle(el(id), 0, 5)).toMatchObject({ fontWeight: 400, italic: false })
    expect(rangeStyle(el(id), 6, 8)).toMatchObject({ fontWeight: 700, italic: true })
    expect(rangeStyle(el(id), 9, 11)).toMatchObject({ fontWeight: 400, italic: false })
  })
})

describe('paragraph formatting', () => {
  it('Decrease list level lowers the level Increase raised', async () => {
    const id = textBox()
    await click('Increase list level')
    await click('Increase list level')
    expect(textParagraphs(el(id))[0]!.level).toBe(2)
    await click('Decrease list level')
    expect(textParagraphs(el(id))[0]!.level).toBe(1)
  })

  it('Text direction: the vertical directions set the box’s direction and Horizontal removes it', async () => {
    const id = textBox()
    for (const dir of ['vert', 'vert270', 'stacked'] as const) {
      await click('Text direction', trigger)
      await click('Text direction', (e) => e.dataset.direction === dir)
      expect(el(id).vertical).toBe(dir)
      expect(el(id).autoHeight).toBe(false)
    }
    await click('Text direction', trigger)
    await click('Text direction', (e) => e.dataset.direction === 'horizontal')
    expect(el(id).vertical).toBeUndefined()
  })

  it('Left-to-right switches a right-to-left paragraph back', async () => {
    const id = textBox()
    await click('Text direction', trigger)
    await click('Right-to-left')
    expect(textParagraphs(el(id))[0]!.rtl).toBe(true)
    await click('Text direction', trigger)
    await click('Left-to-right')
    expect(textParagraphs(el(id))[0]!.rtl).toBeUndefined()
  })

  it('Columns sets two columns with a gap from Spacing, and one column removes both', async () => {
    deck()
    const id = textBox()
    await click('Columns', trigger)
    await click('Columns', (e) => e.dataset.columns === '2')
    expect(el(id)).toMatchObject({ columns: 2, autoHeight: false })
    // a deck's Spacing is in points, stored in px (2 px a point)
    await slide('Spacing', 12)
    expect(el(id).columnGap).toBe(24)
    await click('Columns', (e) => e.dataset.columns === '1')
    expect(el(id).columns).toBeUndefined()
    expect(el(id).columnGap).toBeUndefined()
  })

  it('Line height & letter spacing: line height, letter spacing, space before and after', async () => {
    deck()
    const id = textBox()
    await click('Line height & letter spacing')
    await slide('Line height', 1.8)
    expect(el(id).lineHeight).toBe(1.8)
    await slide('Letter spacing', 0.1)
    expect(whole(id).letterSpacing).toBe(0.1)
    // a deck's paragraph spacing is in points, stored in px (2 px a point)
    await slide('Space before', 6)
    expect(textParagraphs(el(id))[0]!.spaceBefore).toBe(12)
    expect(readout('Space before')).toBe('6 pt')
    await slide('Space after', 9)
    expect(textParagraphs(el(id))[0]!.spaceAfter).toBe(18)
  })
})

// docs/spec/editors/design-slides-more.md, Units in the fields
describe('units in the fields', () => {
  it('artboard: paragraph spacing shows px outside a deck', async () => {
    const id = textBox()
    await click('Line height & letter spacing')
    await slide('Space before', 6)
    expect(textParagraphs(el(id))[0]!.spaceBefore).toBe(6)
    expect(readout('Space before')).toBe('6 px')
    await slide('Space after', 9)
    expect(textParagraphs(el(id))[0]!.spaceAfter).toBe(9)
    expect(readout('Space after')).toBe('9 px')
    // the column gap and the box's margins too
    await click('Columns', trigger)
    await click('Columns', (e) => e.dataset.columns === '2')
    await slide('Spacing', 12)
    expect(el(id).columnGap).toBe(12)
    expect(readout('Spacing')).toBe('12 px')
    await fireEvent.click(
      document.querySelector<HTMLElement>('[data-command="toolbar.textbox.Text box options"]')!,
    )
    flushSync()
    const margin = document.querySelector<HTMLInputElement>('[data-inset="l"] input')!
    expect(unitOf(margin)).toBe('px')
    await commit(margin, '8')
    expect(el(id).insets?.l).toBe(8)
  })

  it('artboard: the font size field shows pt in a deck and px in a design', async () => {
    let id = textBox({ fontSize: 24 })
    let field = command<HTMLInputElement>('Font size value')
    expect(unitOf(field)).toBe('px')
    expect(field.value).toBe('24')
    await commit(field, '12pt')
    expect(el(id).fontSize).toBe(16)
    bar?.unmount()

    deck()
    id = textBox({ fontSize: 24 })
    field = command<HTMLInputElement>('Font size value')
    expect(unitOf(field)).toBe('pt')
    expect(field.value).toBe('12')
    await commit(field, '20')
    expect(el(id).fontSize).toBe(40)
    // a typed px is a deck px: 2 to the point
    await commit(field, '24px')
    expect(el(id).fontSize).toBe(24)
    // a deck's margins are points too
    await fireEvent.click(
      document.querySelector<HTMLElement>('[data-command="toolbar.textbox.Text box options"]')!,
    )
    flushSync()
    const margin = document.querySelector<HTMLInputElement>('[data-inset="l"] input')!
    expect(unitOf(margin)).toBe('pt')
    await commit(margin, '4')
    expect(el(id).insets?.l).toBe(8)
  })

  it("artboard: a design's X, Y, W and H show no unit, a deck's show px", async () => {
    const width = async () => {
      await fireEvent.click(document.querySelector<HTMLElement>('[data-toolbar-position]')!)
      flushSync()
      return document.querySelector<HTMLInputElement>('[data-command="toolbar.context.W"]')!
    }
    let id = textBox()
    let field = await width()
    expect(field.getAttribute('aria-describedby')).toBeNull()
    await commit(field, '120px')
    expect(el(id).width).toBe(120)
    bar?.unmount()

    deck()
    id = textBox()
    field = await width()
    expect(unitOf(field)).toBe('px')
    // a deck's inch is 144 px, as its PPTX
    await commit(field, '1in')
    expect(el(id).width).toBe(144)
  })
})

describe('lists', () => {
  it('Bulleted list and Numbered list switch the list style on and off', async () => {
    const id = textBox()
    await click('Bulleted list')
    expect(el(id).listStyle).toBe('bullet')
    await click('Numbered list')
    expect(el(id).listStyle).toBe('number')
    await click('Numbered list')
    expect(el(id).listStyle).toBe('none')
    await click('Bulleted list')
    await click('Bulleted list')
    expect(el(id).listStyle).toBe('none')
  })

  it('Bullets and numbering picks a bullet, a number style, its start, colour and size', async () => {
    const id = textBox()
    await click('Bullets and numbering', trigger)
    const second = commands('Bullets and numbering').filter((e) => e.dataset.bullet)[1]!
    await fireEvent.click(second)
    flushSync()
    expect(el(id)).toMatchObject({ listStyle: 'bullet', bulletChar: second.dataset.bullet })
    const pick = commands('Bullets and numbering')
      .filter((e) => e.dataset.numberStyle)
      .at(-1)!
    await fireEvent.click(pick)
    flushSync()
    expect(el(id)).toMatchObject({ listStyle: 'number', numberStyle: pick.dataset.numberStyle })
    const start = command<HTMLInputElement>(
      'Bullets and numbering',
      (e) => e.dataset.listField === 'start',
    )
    start.value = '5'
    await fireEvent.change(start)
    expect(el(id).numberStart).toBe(5)
    const size = command<HTMLInputElement>(
      'Bullets and numbering',
      (e) => e.dataset.listField === 'size',
    )
    size.value = '150'
    await fireEvent.change(size)
    expect(el(id).bulletSize).toBe(150)
    size.value = '9999'
    await fireEvent.change(size)
    expect(el(id).bulletSize).toBe(400)
    // the marker's own colour, from the lazily loaded colour picker's hex field
    await click(
      'Bullets and numbering',
      (e) => !trigger(e) && !e.dataset.bullet && !e.dataset.numberStyle && !e.dataset.listField,
    )
    const hex = await vi.waitFor(() => {
      const found = [...document.querySelectorAll<HTMLInputElement>('input[data-command]')].find(
        (e) => e.getAttribute('data-command') === 'picker.hex-alpha.Color',
      )
      if (!found) throw new Error('no colour picker yet')
      return found
    })
    hex.value = '#123abc'
    await fireEvent.input(hex)
    flushSync()
    expect(el(id).bulletColor).toBe('#123abc')
  })
})
