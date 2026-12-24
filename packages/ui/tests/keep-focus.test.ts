// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest'
import { keepFocus } from '../src/keep-focus'

let stop: (() => void) | undefined
const button = (id: string) => document.getElementById(id) as HTMLButtonElement
/** the button's own press: the keyboard is on it */
const press = (id: string) => {
  button(id).focus()
  button(id).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
}
const settled = () => new Promise((resolve) => setTimeout(resolve))
beforeEach(() => {
  document.body.innerHTML =
    '<main tabindex="-1"><button id="a"></button><button id="b"></button><button id="c"></button></main>'
  stop = keepFocus(document.querySelector('main')!)
})
afterEach(() => stop?.())

it('a control that its own press turns off or removes hands the focus to the next one, else the one before', async () => {
  press('b')
  button('b').disabled = true
  await settled()
  expect(document.activeElement).toBe(button('c'))
  press('c')
  button('c').remove()
  await settled()
  expect(document.activeElement).toBe(button('a'))
  press('a')
  button('a').remove()
  await settled()
  expect(document.activeElement).toBe(document.querySelector('main'))
})

it('a control that its own press moves keeps the focus', async () => {
  press('a')
  document.querySelector('main')!.append(button('a'))
  await settled()
  expect(document.activeElement).toBe(button('a'))
})

it("leaves the focus alone when it went elsewhere, after a mouse press and on another control's end", async () => {
  press('a')
  button('c').focus()
  button('a').remove()
  await settled()
  expect(document.activeElement).toBe(button('c'))
  button('b').remove()
  button('c').blur()
  document.querySelector('main')!.append(document.createElement('p'))
  await settled()
  expect(document.activeElement).toBe(document.body)
  press('c')
  document.dispatchEvent(new Event('pointerdown'))
  button('c').remove()
  await settled()
  expect(document.activeElement).toBe(document.body)
})

it('Tab out of a menu that closes on it is left to the browser, a Tab the menu took is not', async () => {
  const tab = (id: string) =>
    button(id).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    )
  button('b').addEventListener('keydown', () => button('b').remove())
  button('b').focus()
  tab('b')
  await settled()
  expect(document.activeElement).toBe(document.body)
  button('a').addEventListener('keydown', (event) => {
    event.preventDefault()
    button('a').remove()
  })
  button('a').focus()
  tab('a')
  await settled()
  expect(document.activeElement).toBe(button('c'))
})

it('a modal dialog keeps the focus of its own controls, and home takes the rest', async () => {
  const main = document.querySelector('main')!
  stop?.()
  stop = keepFocus(main, main)
  main.insertAdjacentHTML(
    'beforeend',
    '<div role="dialog" aria-modal="true"><button id="run"></button><button id="cancel"></button></div>',
  )
  press('run')
  button('run').disabled = true
  await settled()
  expect(document.activeElement).toBe(button('cancel'))
  press('a')
  button('a').remove()
  await settled()
  expect(document.activeElement).toBe(main)
})

it('a removed list row hands the focus to the same control of the next row, else of the one before, else home', async () => {
  stop?.()
  const row = (n: number) =>
    `<li id="row${n}"><button class="fold"></button><button id="name${n}" class="name"></button><button class="eye"></button></li>`
  document.body.innerHTML = `<main tabindex="-1"></main><ul>${row(1)}${row(2)}${row(3)}</ul>`
  const main = document.querySelector('main')!
  stop = keepFocus(document.querySelector('ul')!, main)
  button('name2').focus()
  for (const [gone, next] of [
    [2, button('name3')],
    [3, button('name1')],
    [1, main],
  ] as const) {
    document.getElementById(`row${gone}`)!.remove()
    await settled()
    expect(document.activeElement).toBe(next)
  }
})

it('a key still held does not press the control that was handed the focus', async () => {
  const hold = (key: string, repeat: boolean) => {
    const event = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true })
    document.activeElement!.dispatchEvent(event)
    return event.defaultPrevented
  }
  button('a').focus()
  hold('Enter', false)
  button('a').disabled = true
  await settled()
  expect(document.activeElement).toBe(button('b'))
  expect(hold('Enter', true)).toBe(true)
  expect(hold('ArrowDown', true)).toBe(false)
  // pressed anew, it is the control's own press
  expect(hold('Enter', false)).toBe(false)
  expect(hold('Enter', true)).toBe(false)
})
