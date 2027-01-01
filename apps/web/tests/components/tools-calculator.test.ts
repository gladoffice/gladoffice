// SPDX-License-Identifier: Apache-2.0
// The calculator of the Tools page (docs/spec/tools.md, Calculator).
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { setLanguage } from '../../src/i18n/runtime.svelte'
import { results } from '../../src/tools/calculator/results.svelte'
import Calculator from '../../src/tools/calculator/Tool.svelte'
import { forgetKept } from '../../src/tools/kept.svelte'

let app: Record<string, unknown> | undefined

function open(query = '') {
  history.replaceState(null, '', `#/tools/calculator${query}`)
  app = mount(Calculator, { target: document.body })
  flushSync()
}
beforeEach(() => {
  results.clear()
  forgetKept()
})
afterEach(async () => {
  if (app) await unmount(app)
  app = undefined
  await setLanguage('en')
})

const one = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const line = () => one<HTMLInputElement>('input')
const answer = () => one('output').textContent
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) => (each.getAttribute('aria-label') || each.textContent!.trim()) === name,
  )!

/** as a browser writes typed or pasted text: over the selection, one input event */
function write(text: string, input = line()) {
  input.setRangeText(text, input.selectionStart!, input.selectionEnd!, 'end')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
async function key(name: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key: name,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  line().dispatchEvent(event)
  if (!event.defaultPrevented && name.length === 1) write(name)
  await tick()
}
async function press(...names: string[]) {
  for (const name of names) {
    button(name).click()
    await tick()
  }
}
async function keys(text: string) {
  for (const each of text) await key(each)
}

test('the result follows what is typed, and waits for a number that is still to come', async () => {
  open()
  expect(document.activeElement).toBe(line())
  await keys('200+10%')
  expect(answer()).toBe('220')
  await keys('*')
  expect(line().value).toBe('200+10%×')
  expect(answer()).toBe('220')
  await keys('2')
  expect(answer()).toBe('200.2')
})

test('the keys write at the caret', async () => {
  open()
  await press('1', '2', 'Divide', '4')
  expect(line().value).toBe('12÷4')
  expect(answer()).toBe('3')
  line().setSelectionRange(1, 1)
  await press('0')
  expect(line().value).toBe('102÷4')
  await press('Delete the last character', 'Change the sign')
  expect(line().value).toBe('12÷−4')
  await press('Clear')
  expect(line().value).toBe('')
  expect(answer()).toBe('0')
})

test('after Enter a digit begins anew and an operator goes on, without the rounding', async () => {
  open()
  await keys('1/3')
  await key('Enter')
  expect(one('[data-calculator-said]').textContent).toMatch(/^Result: 0\.333/)
  await keys('*3')
  expect(answer()).toBe('1')
  await key('Enter')
  await keys('7')
  expect(line().value).toBe('7')
  await press('Equals', 'Add', '1')
  expect(line().value).toBe('7+1')
})

test('last results are kept, newest first, and put back at the caret', async () => {
  open()
  await keys('1000*3')
  await key('Enter')
  // Enter once more keeps nothing new
  await key('Enter')
  await keys('5-7')
  await key('Enter')
  const list = () => [...document.querySelectorAll('.results li')].map((each) => each.textContent)
  expect(list()).toEqual(['5−7 = -2', '1000×3 = 3,000'])
  await key('Escape')
  await keys('2*')
  one('.results li:last-child button').click()
  await tick()
  expect(line().value).toBe('2×3000')
  await press('Clear the list')
  expect(list()).toEqual([])
})

test('mistakes are said in plain words', async () => {
  open()
  write('5/0')
  expect(one('#calculator-problem').textContent).toBe('A number cannot be divided by zero.')
  await key('Enter')
  expect(one('[data-calculator-said]').textContent).toBe('A number cannot be divided by zero.')
  expect(results.list).toEqual([])
  await key('Escape')
  await keys('5+')
  expect(one('#calculator-problem').textContent).toBe('')
  await key('Enter')
  expect(one('[data-calculator-said]').textContent).toBe('Something is missing at the end.')
})

test('numbers are written as the interface language writes them', async () => {
  open()
  await setLanguage('de')
  await tick()
  write('1.234,5 * 2')
  expect(answer()).toBe('2.469')
  await key('Escape')
  await keys('1')
  await key('.', { code: 'NumpadDecimal' })
  await keys('5')
  expect(line().value).toBe('1,5')
  expect(button(',')).toBeTruthy()
})

test('Copy takes the result without the thousands signs', async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }))
  open()
  write('1000*3')
  await press('Copy')
  expect(writeText).toHaveBeenCalledWith('3000')
  vi.unstubAllGlobals()
})

function fill(panel: ParentNode, ...values: string[]) {
  const inputs = panel.querySelectorAll('input')
  values.forEach((value, at) => {
    inputs[at]!.value = value
    inputs[at]!.dispatchEvent(new Event('input', { bubbles: true }))
  })
  flushSync()
}

test('Percent answers four questions', async () => {
  open()
  await press('Percent')
  expect(location.hash).toBe('#/tools/calculator?part=percent')
  const panels = [...document.querySelectorAll('.tool-panel')]
  const answers = [
    ['15', '80', '12'],
    ['12', '80', '15%'],
    ['80', '100', '25%'],
    ['59.90', '20', '47.92 You save 11.98.'],
  ]
  answers.forEach(([a, b, expected], at) => {
    fill(panels[at]!, a!, b!)
    expect(panels[at]!.querySelector('[role="status"]')!.textContent!.trim()).toBe(expected)
  })
  fill(panels[1]!, '5', '0')
  expect(panels[1]!.textContent).toContain('There is no percentage of zero.')
  fill(panels[0]!, 'five')
  expect(panels[0]!.querySelector('input')!.getAttribute('aria-invalid')).toBe('true')
})

test('Loan gives the monthly payment, and says what is wrong with the term or the rate', () => {
  open('?part=loan')
  fill(document, '200,000', '6', '30')
  expect(one('.tool-result').textContent).toBe('1,199.10')
  expect([...document.querySelectorAll('dd')].map((each) => each.textContent)).toEqual([
    '231,676.38',
    '431,676.38',
  ])
  fill(document, '200,000', '6', '0.3')
  expect(document.body.textContent).toContain('Enter a term of whole months, up to 100 years.')
  fill(document, '200,000', '-6', '30')
  expect(document.body.textContent).toContain('Enter a rate from 0 to 1,000.')
  expect(one('.tool-result').textContent).toBe('–')
  fill(document, '-5', '6', '30')
  expect(document.body.textContent).toContain('Enter a number.')
  expect(document.body.textContent).not.toContain('Enter a rate')
})
