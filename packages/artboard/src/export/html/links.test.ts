// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Links around links in exported pages (docs/spec/motion.md, 9.19).
import { describe, expect, it } from 'vitest'
import { LINKS_SOURCE, linksNeeded } from './links'

// the serialized source, as an exported page runs it (installed once: its listeners stay)
describe('LINKS_SOURCE', () => {
  it('a group around a link follows its own link on a click outside it and on Enter', () => {
    document.body.innerHTML =
      '<div data-el-id="card" data-href="about.html" role="link" tabindex="0">' +
      '<div data-el-id="title"><span>Card</span></div>' +
      '<a data-el-id="more" href="https://example.com">More</a></div>'
    new Function(LINKS_SOURCE)()
    const followed: string[] = []
    let turned = 0
    const follow = (e: Event) => {
      const a = (e.target as HTMLElement).closest('a')
      if (a) {
        followed.push(a.getAttribute('href')!)
        e.preventDefault()
      } else turned++
    }
    document.addEventListener('click', follow)
    document.querySelector<HTMLElement>('[data-el-id="title"] span')!.click()
    expect(followed).toEqual(['about.html'])
    // the original click goes no further: a deck would not also turn the slide
    expect(turned).toBe(0)
    document.querySelector<HTMLElement>('[data-el-id="more"]')!.click()
    expect(followed).toEqual(['about.html', 'https://example.com'])
    const card = document.querySelector<HTMLElement>('[data-el-id="card"]')!
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    expect(followed).toEqual(['about.html', 'https://example.com', 'about.html'])
    // the anchor it clicked is gone again
    expect(card.querySelectorAll('a')).toHaveLength(1)
    document.removeEventListener('click', follow)
  })
})

it('only pages with a link around links carry it', () => {
  expect(linksNeeded('<a href="x.html">x</a>')).toBe(false)
  expect(linksNeeded('<div data-href="x.html"></div>')).toBe(true)
})
