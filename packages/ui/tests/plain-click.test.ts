// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { plainClick } from '../src/plain-click'

const click = (init: Partial<MouseEvent> = {}) =>
  ({
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    ...init,
  }) as MouseEvent

it('a plain primary click is the only click an app link handles', () => {
  expect(plainClick(click())).toBe(true)
  // Enter on a link is a click too
  expect(plainClick(click({ detail: 0 } as Partial<MouseEvent>))).toBe(true)
  for (const modified of [
    { button: 1 },
    { button: 2 },
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { defaultPrevented: true },
  ])
    expect(plainClick(click(modified))).toBe(false)
})
