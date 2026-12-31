// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/accessibility.md, Keyboard › Composite widgets
import { afterEach, describe, expect, it } from 'vitest'
import { optionList, tabList, tabListKeydown } from '../src/tab-keys'

afterEach(() => document.body.replaceChildren())

function strip() {
  document.body.innerHTML = `<div role="tablist">${['a', 'b', 'c']
    .map((id) => `<button role="tab" id="${id}">${id}</button>`)
    .join('')}</div>`
  return [...document.querySelectorAll<HTMLElement>('[role="tab"]')]
}
const press = (tabs: HTMLElement[], key: string, target: HTMLElement, rtl = false) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  Object.defineProperty(event, 'target', { value: target })
  return { handled: tabListKeydown(event, tabs, rtl), prevented: event.defaultPrevented }
}

describe('tabListKeydown', () => {
  it('arrows move the focus to the next and previous tab and wrap at the ends', () => {
    const tabs = strip()
    expect(press(tabs, 'ArrowRight', tabs[0]!)).toEqual({ handled: true, prevented: true })
    expect(document.activeElement?.id).toBe('b')
    press(tabs, 'ArrowLeft', tabs[0]!)
    expect(document.activeElement?.id).toBe('c')
    press(tabs, 'ArrowRight', tabs[2]!)
    expect(document.activeElement?.id).toBe('a')
  })

  it('Home and End go to the ends; right-to-left mirrors the arrows', () => {
    const tabs = strip()
    press(tabs, 'End', tabs[0]!)
    expect(document.activeElement?.id).toBe('c')
    press(tabs, 'Home', tabs[2]!)
    expect(document.activeElement?.id).toBe('a')
    press(tabs, 'ArrowLeft', tabs[0]!, true)
    expect(document.activeElement?.id).toBe('b')
  })

  it('leaves other keys and modified arrows alone', () => {
    const tabs = strip()
    expect(press(tabs, 'Enter', tabs[0]!).handled).toBe(false)
    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true })
    Object.defineProperty(event, 'target', { value: tabs[0] })
    expect(tabListKeydown(event, tabs)).toBe(false)
  })
})

it('tabList gives a tab list the arrow keys and one Tab stop, the picked tab', async () => {
  const tabs = strip()
  const list = document.querySelector<HTMLElement>('[role="tablist"]')!
  const pick = (id: string) =>
    tabs.forEach((tab) => tab.setAttribute('aria-selected', String(tab.id === id)))
  const stops = () => tabs.map((tab) => tab.tabIndex)
  const right = (tab: HTMLElement) => {
    tab.focus()
    tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    return document.activeElement?.id
  }
  const settled = () => new Promise((resolve) => setTimeout(resolve))
  pick('b')
  const stop = tabList(list)
  expect(stops()).toEqual([-1, 0, -1])
  expect(right(tabs[1]!)).toBe('c')
  pick('c')
  await settled()
  expect(stops()).toEqual([-1, -1, 0])
  // the list stays reachable while its picked tab is off
  ;(tabs[2] as HTMLButtonElement).disabled = true
  await settled()
  expect(stops()[0]).toBe(0)
  expect(right(tabs[1]!)).toBe('a')
  stop()
  expect(right(tabs[0]!)).toBe('a')
})

it('optionList gives a list the arrow keys and one Tab stop, the option with the focus', () => {
  document.body.innerHTML = `<div role="listbox">${['a', 'b', 'c', 'd']
    .map((id) => `<button role="option" id="${id}" aria-selected="${id === 'c'}"></button>`)
    .join('')}</div>`
  const all = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')]
  all[1]!.disabled = true
  const stops = () => all.filter((o) => !o.disabled && o.tabIndex === 0).map((o) => o.id)
  const press = (key: string) => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    return document.activeElement?.id
  }
  const stop = optionList(document.querySelector<HTMLElement>('[role="listbox"]')!)
  expect(stops()).toEqual(['c'])
  all[2]!.focus()
  expect(press('ArrowUp')).toBe('a')
  expect(stops()).toEqual(['a'])
  expect(press('ArrowUp')).toBe('a')
  expect(press('End')).toBe('d')
  expect(press('ArrowDown')).toBe('d')
  expect(press('Home')).toBe('a')
  all[0]!.blur()
  expect(stops()).toEqual(['c'])
  stop()
})
