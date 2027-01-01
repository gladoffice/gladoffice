// SPDX-License-Identifier: Apache-2.0
// The letters an export names are those the timeline counts (docs/spec/video.md, 13, Motion).
// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { animatedSegments } from '../../animation/segment'
import { splitLetters } from './letters'

it.each([
  ['word', true, '<p>don’t <b>go</b></p>'],
  ['word', undefined, '<p>do<b>n’t</b> go</p>'],
  ['grapheme', undefined, '<p>س<b>لام</b> جميل</p>'],
  ['grapheme', true, '<p>س<b>لام</b> جميل</p>'],
  ['word', undefined, '<p data-para-index="0">one</p><p data-para-index="1">two</p>'],
] as const)('by %s (inline: %s), %s is cut once', (by, i, html) => {
  const page = document.createElement('template')
  page.innerHTML = `<div data-el-id="t">${html}</div>`
  const text = Array.from(page.content.querySelectorAll('p'), (p) => p.textContent).join('\n')
  splitLetters(page.content, new Map([['t', { by, i }]]))
  const named: string[] = []
  for (const n of page.content.querySelectorAll('[data-letter]')) {
    const k = Number(n.getAttribute('data-letter')!.split('~')[1])
    named[k] = (named[k] ?? '') + n.textContent!.replace(/[\s\u200d]/g, '')
  }
  expect(named).toEqual(animatedSegments(text, by).map((s) => s.s))
})
