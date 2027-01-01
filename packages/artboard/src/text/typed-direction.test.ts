// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { newElementOf, updateElementFields } from '../agent/design-element-fields'
import { turnTyped } from './typed-direction'

it('an Arabic text box the AI adds without an alignment reads from the right', () => {
  const box = { type: 'text', x: 0, y: 0, width: 300, height: 60 }
  const arabic = newElementOf({ ...box, text: 'أهلا وسهلا\n12:30' })
  expect(arabic).toMatchObject({
    text: 'أهلا وسهلا\n12:30',
    paragraphs: [{ rtl: true, align: 'right' }, {}],
  })
  if (typeof arabic === 'string') throw new Error(arabic)
  updateElementFields(arabic, { align: 'center' })
  expect(arabic).toMatchObject({ align: 'center', paragraphs: [{ rtl: true }, {}] })
  expect(JSON.stringify(arabic)).not.toContain('"align":"right"')
  expect(newElementOf({ ...box, text: 'أهلا', align: 'center' })).not.toHaveProperty('paragraphs')
  expect(newElementOf({ ...box, text: 'Hello' })).not.toHaveProperty('paragraphs')
})

/** the directions after `before` became `lines` (one that starts with '<' was right to left) */
function typed(before: string, ...lines: string[]) {
  const paragraphs = lines.map((line) => ({
    ...(line.startsWith('<') ? { rtl: true } : {}),
    runs: [{ text: line.replace('<', '') }],
  }))
  const turned = turnTyped(before, paragraphs, { align: 'left' })
  return [turned, ...paragraphs.map((p) => ('rtl' in p ? 'rtl' : 'ltr'))]
}

it('a typed paragraph takes the direction of its first letters, and one that keeps a letter stays', () => {
  expect(typed('', 'ש')).toEqual([true, 'rtl'])
  expect(typed('', 'A')).toEqual([false, 'ltr'])
  // digits and signs decide nothing
  expect(typed('12. ', '12. ت')).toEqual([true, 'rtl'])
  expect(typed('12', '12.')).toEqual([false, 'ltr'])
  // typed over the sample text
  expect(typed('Your headline', 'ש')).toEqual([true, 'rtl'])
  expect(typed('כותרת', '<A')).toEqual([true, 'ltr'])
  // an opened paragraph that keeps a letter
  expect(typed('שלום', 'שלום עולם')).toEqual([false, 'ltr'])
  expect(typed('Hello', '<Hello you')).toEqual([false, 'rtl'])
  expect(typed('ABC', 'ש ABC')).toEqual([false, 'ltr'])
  // the paragraph Enter made takes over the one above until its own letters come
  expect(typed('שלום', '<שלום', '<')).toEqual([false, 'rtl', 'rtl'])
  expect(typed('שלום\n', '<שלום', '<ש')).toEqual([false, 'rtl', 'rtl'])
  // a Latin word starts a new line of a right-to-left text: the line stays among the others
  expect(typed('שלום\n', '<שלום', '<AI')).toEqual([false, 'rtl', 'rtl'])
  // the whole text typed over: no right-to-left line is left
  expect(typed('שלום\nעולם', '<Hello', '<you')).toEqual([true, 'ltr', 'ltr'])
  // pasted lines, between two that stay
  expect(typed('One\n\nשלום', 'One', 'Two', 'שתיים', 'שלום')).toEqual([
    true,
    'ltr',
    'ltr',
    'rtl',
    'ltr',
  ])
})
