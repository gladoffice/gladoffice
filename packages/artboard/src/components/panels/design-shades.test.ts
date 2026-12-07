// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Design panel's Shades (docs/spec/editors.md, Shades): Make shades from the selection
// adds a ramp of the selected element's colour, Remove shades takes a ramp away, each one
// undo step; through the mounted editor with stand-ins for stylepick.
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import { fakeDesignService } from '../../restyle/test-engine'
import { testPickerService } from '../../stylepicker/test-picker'
import { createShape } from '../../utils/factory'
import { makeRamp } from '../../utils/ramp'
import { loadLazyParts } from '../lazy-parts'

beforeAll(() => loadLazyParts(), 60_000)

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
})

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  flushSync()
}

async function shadesItem() {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(),
    design: fakeDesignService(),
    stylePicker: testPickerService(),
  } as unknown as ArtboardEditorContext)
  dispose = () => handle.dispose()
  if (editor.designService)
    editor.setDesignService(editor.designService, {
      loadFonts: async () => {},
      measurer: async () => undefined,
    })
  editor.addElements([createShape({ id: 'teal', fill: '#0f766e' })])
  editor.activePanel = 'design'
  await settle()
  return () => host.querySelector<HTMLElement>('[data-design-item="shades"]')!
}

it('Make shades from the selection adds a ramp of the selected colour, waiting for a selection', async () => {
  const item = await shadesItem()
  editor.clearSelection()
  await settle()
  const make = () =>
    item().querySelector<HTMLButtonElement>(
      '[data-command="panel.design.Make shades from the selection"]',
    )!
  expect(make().disabled).toBe(true)
  editor.select(['teal'])
  await settle()
  expect(make().disabled).toBe(false)
  make().click()
  await settle()
  const ramp = makeRamp('#0f766e')
  expect(editor.doc.ramps).toEqual([{ base: ramp[3], colors: ramp }])
  // the ramp's shades are in the panel, ready to colour the selection
  expect(
    [
      ...item().querySelectorAll<HTMLButtonElement>(
        '[data-ramp] [data-command="panel.design.shade"]',
      ),
    ].map((b) => b.title),
  ).toEqual(ramp)
  editor.undo()
  expect(editor.doc.ramps).toBeUndefined()
})

it('Remove shades removes that ramp alone, as one undo step', async () => {
  const item = await shadesItem()
  editor.addRamp('#0f766e')
  editor.addRamp('#b91c1c')
  await settle()
  const [teal, red] = editor.doc.ramps!.map((r) => r.base)
  const remove = item().querySelector<HTMLButtonElement>(
    `[data-ramp="${teal}"] [data-command="panel.design.Remove shades"]`,
  )!
  remove.click()
  await settle()
  expect(editor.doc.ramps!.map((r) => r.base)).toEqual([red])
  expect(item().querySelector(`[data-ramp="${teal}"]`)).toBeNull()
  editor.undo()
  expect(editor.doc.ramps!.map((r) => r.base)).toEqual([teal, red])
})
