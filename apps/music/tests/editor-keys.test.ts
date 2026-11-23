// SPDX-License-Identifier: Apache-2.0
// The music editor's keys wherever focus is in it (docs/spec/music.md, Keyboard; editors.md,
// Zoom keys): Undo and Redo, and the zoom keys.
import { describe, expect, it, vi } from 'vitest'
import { en } from '../src/strings'
import { flushSync } from 'svelte'
import { open, setupEditor } from './editor-open'

// Keep the real layout and SVG drawing; jsdom supplies neither fonts nor canvas metrics.
vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))

setupEditor()

describe('music editor keys', () => {
  it('Undo and Redo work while a slider or a checkbox has focus; the tempo field keeps them', async () => {
    const { controller, host, key } = await open()
    const field = host.querySelector<HTMLInputElement>(`input[aria-label="${en.tempo}"]`)!
    const before = controller.doc.global.bpm
    field.value = '150'
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(controller.doc.global.bpm).toBe(150)
    // the tempo field is a number field: its own text keeps Ctrl+Z
    expect(key('z', { ctrlKey: true }, field).defaultPrevented).toBe(false)
    expect(controller.doc.global.bpm).toBe(150)
    // the position slider (a range) does not
    const slider = host.querySelector<HTMLInputElement>('.music-scrubber')!
    expect(slider.type).toBe('range')
    expect(key('z', { ctrlKey: true }, slider).defaultPrevented).toBe(true)
    expect(controller.doc.global.bpm).toBe(before)
    // nor does a checkbox
    const box = host
      .querySelector<HTMLElement>('.music-status')!
      .appendChild(Object.assign(document.createElement('input'), { type: 'checkbox' }))
    expect(key('y', { ctrlKey: true }, box).defaultPrevented).toBe(true)
    expect(controller.doc.global.bpm).toBe(150)
    box.remove()
  })

  it('music zoom keys work wherever focus is in the editor, even where a control keeps its keys', async () => {
    const { host, key, actualSize } = await open()
    await actualSize()
    const percent = () => host.querySelector('[data-zoom-percent]')!.textContent!.trim()
    // the keys, and never the browser's own zoom
    const zoomIn = key('=', { code: 'Equal', ctrlKey: true })
    expect(zoomIn.defaultPrevented).toBe(true)
    expect(percent()).toBe('110%')
    const zoomOut = host.querySelector<HTMLElement>('[data-command="zoom.out"]')!
    key('1', { code: 'Digit1', ctrlKey: true, altKey: true }, zoomOut)
    expect(percent()).toBe('100%')
    key('-', { code: 'Minus', ctrlKey: true })
    expect(percent()).toBe('90%')
    // Ctrl+0 is Fit width (up to 100 %): a full page in 960 px is 87 %
    key('0', { code: 'Digit0', ctrlKey: true })
    expect(percent()).toBe('87%')
    key('1', { code: 'Digit1', ctrlKey: true, altKey: true })
    expect(percent()).toBe('100%')
    // a control that stops its keys on their way up (a popover's own keys) still zooms
    const sealed = host
      .querySelector<HTMLElement>('.music-status')!
      .appendChild(document.createElement('button'))
    sealed.addEventListener('keydown', (event) => event.stopPropagation())
    const sealedKey = key('=', { code: 'NumpadAdd', ctrlKey: true }, sealed)
    expect(sealedKey.defaultPrevented).toBe(true)
    expect(percent()).toBe('110%')
    // focus on nothing (the page's body) is the visible editor's
    key('-', { code: 'Minus', ctrlKey: true }, document.body)
    expect(percent()).toBe('100%')
    // a text field keeps them
    const field = host
      .querySelector<HTMLElement>('.music-status')!
      .appendChild(document.createElement('input'))
    expect(key('=', { code: 'Equal', ctrlKey: true }, field).defaultPrevented).toBe(false)
    expect(percent()).toBe('100%')
    sealed.remove()
    field.remove()
  })
})
