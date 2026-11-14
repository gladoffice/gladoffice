// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { univerMenuShift } from '../src/renderer/univer-menu-fit'

afterEach(() => {
  document.body.innerHTML = ''
})

const view = { width: 480, height: 664 }

it('Univer menu that runs off the bottom moves back inside the window', () => {
  // the narrow window of e2e/web/menus-in-window.spec.ts: Univer measured before its items came
  expect(univerMenuShift({ left: 250, top: 230, right: 480, bottom: 674 }, view)).toEqual({
    x: -8,
    y: -18,
  })
})

it('Univer menu inside the window stays where Univer put it', () => {
  expect(univerMenuShift({ left: 20, top: 30, right: 220, bottom: 300 }, view)).toEqual({
    x: 0,
    y: 0,
  })
})

it('Univer menu taller than the window keeps its top in the window', () => {
  expect(univerMenuShift({ left: 20, top: 100, right: 220, bottom: 900 }, view).y).toBe(-92)
})

it('a hidden Univer popup far off screen is left alone', () => {
  expect(univerMenuShift({ left: -9997, top: -9997, right: -9700, bottom: -9600 }, view)).toEqual({
    x: 0,
    y: 0,
  })
})
