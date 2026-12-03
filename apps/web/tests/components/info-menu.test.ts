// SPDX-License-Identifier: Apache-2.0
// The top bar's Information menu (docs/spec/shell.md, Header): the site's pages in the
// interface language, a menu button that opens on hover, tap and keyboard.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import { en } from '../../src/i18n/en'
import zh from '../../src/i18n/zh'
import { infoLinks } from '../../src/site-footer'

const { default: InfoMenu } = await import('../../src/components/InfoMenu.svelte')

let component: ReturnType<typeof mount> | undefined
let button: HTMLElement
let list: HTMLElement
beforeEach(() => {
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(InfoMenu, {
    target,
    props: { label: 'Information', links: infoLinks((key) => en[key], 'en') },
  })
  flushSync()
  button = document.querySelector<HTMLElement>('#info-button')!
  list = document.querySelector<HTMLElement>('#info-list')!
})
afterEach(async () => {
  vi.useRealTimers()
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

const expanded = () => button.getAttribute('aria-expanded')
const pointer = (type: string, element: Element, pointerType = 'mouse') => {
  const event = new Event(type, { bubbles: type === 'pointerdown' })
  Object.assign(event, { pointerType })
  element.dispatchEvent(event)
  flushSync()
}
const items = () => [...list.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]')]

it('the Information menu lists Styles, Help, Licenses, Privacy and About in the interface language', () => {
  expect(button.getAttribute('aria-label')).toBe('Information')
  expect(button.getAttribute('title')).toBe('Information')
  expect(button.getAttribute('aria-haspopup')).toBe('menu')
  expect(items().map((link) => link.textContent)).toEqual([
    'Styles',
    'Help',
    'Licenses',
    'Privacy',
    'About',
  ])
  for (const link of items()) {
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe('noopener noreferrer')
  }
  expect(items().map((link) => link.getAttribute('href'))).toEqual([
    'styles/',
    'help',
    'licenses',
    'privacy',
    'about',
  ])
  // Chinese: the Chinese labels and pages (the Help site and the style site have zh), the
  // language first (owner, 2026-12-01)
  const chinese = infoLinks((key) => zh[key], 'zh')
  expect(chinese.map((link) => link.label)).toEqual([
    zh.footerStyles,
    zh.footerHelp,
    zh.footerLicenses,
    zh.privacyLink,
    zh.footerAbout,
  ])
  expect(chinese[0]!.href).toBe('zh/styles/')
  expect(chinese[1]!.href).toBe('zh/help')
})

it('the Information menu opens on hover and stays open while the pointer crosses to it', () => {
  vi.useFakeTimers()
  const root = document.querySelector<HTMLElement>('.info-menu')!
  expect(list.hidden).toBe(true)
  pointer('pointerenter', root)
  expect(expanded()).toBe('true')
  expect(list.hidden).toBe(false)
  expect(list.getAttribute('role')).toBe('menu')
  // leaving starts a short delay; coming back over the menu keeps it open
  pointer('pointerleave', root)
  vi.advanceTimersByTime(150)
  flushSync()
  expect(expanded()).toBe('true')
  pointer('pointerenter', root)
  vi.advanceTimersByTime(1000)
  flushSync()
  expect(expanded()).toBe('true')
  // a click of the mouse that opened it by hovering does not close it
  fireEvent.click(button, { detail: 1 })
  flushSync()
  expect(expanded()).toBe('true')
  pointer('pointerleave', root)
  vi.advanceTimersByTime(300)
  flushSync()
  expect(expanded()).toBe('false')
  expect(list.hidden).toBe(true)
})

it('the Information menu is a menu button: arrow keys move, Escape closes and returns the focus', async () => {
  // a key press before the focus: the keyboard's focus opens the menu
  fireEvent.keyDown(window, { key: 'Tab' })
  button.focus()
  flushSync()
  expect(expanded()).toBe('true')
  fireEvent.keyDown(button, { key: 'ArrowDown' })
  flushSync()
  expect(document.activeElement).toBe(items()[0])
  fireEvent.keyDown(items()[0]!, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(items()[1])
  fireEvent.keyDown(items()[1]!, { key: 'End' })
  expect(document.activeElement).toBe(items()[4])
  fireEvent.keyDown(items()[4]!, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(items()[0])
  fireEvent.keyDown(items()[0]!, { key: 'ArrowUp' })
  expect(document.activeElement).toBe(items()[4])
  fireEvent.keyDown(items()[4]!, { key: 'Escape' })
  flushSync()
  expect(expanded()).toBe('false')
  expect(document.activeElement).toBe(button)
  // Enter on the button opens it with the first item focused
  fireEvent.click(button, { detail: 0 })
  flushSync()
  await Promise.resolve()
  expect(expanded()).toBe('true')
  expect(document.activeElement).toBe(items()[0])
})

it('a tap opens and closes the Information menu', () => {
  const root = document.querySelector<HTMLElement>('.info-menu')!
  pointer('pointerenter', root, 'touch')
  expect(expanded()).toBe('false')
  fireEvent.click(button, { detail: 1 })
  flushSync()
  expect(expanded()).toBe('true')
  fireEvent.click(button, { detail: 1 })
  flushSync()
  expect(expanded()).toBe('false')
  // a press outside closes it
  fireEvent.click(button, { detail: 1 })
  flushSync()
  expect(expanded()).toBe('true')
  pointer('pointerdown', document.body, 'touch')
  expect(expanded()).toBe('false')
})
