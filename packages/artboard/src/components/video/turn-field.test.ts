// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A 3D clip's Turn speed (docs/spec/video.md, 12; owner decision 2026-11-12).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { toBase64 } from '@gladoffice/platform/base64'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, Model3dElement } from '../../types'
import { createDocument } from '../../utils/factory'
import { createModel3d } from '../../model3d/camera'
import Model3dControls from '../../model3d/Model3dControls.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))

const GLB = (() => {
  const text = new TextEncoder().encode('{"asset":{"version":"2.0"}}  '.slice(0, 28))
  const out = new Uint8Array(20 + text.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, text.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(text, 20)
  return `data:model/gltf-binary;base64,${toBase64(out)}`
})()

function load(kind: ArtboardDocument['kind']) {
  const el = { ...createModel3d({ src: GLB, bounds: { center: [0, 0, 0], radius: 1 } }), id: 'm' }
  const doc = createDocument({ width: 640, height: 360 })
  doc.kind = kind
  doc.pages[0]!.elements = [el]
  editor.loadDoc(doc)
  return () => editor.doc.pages[0]!.elements[0] as Model3dElement
}

const field = (c: HTMLElement) => c.querySelector<HTMLInputElement>('[data-model3d-turn-speed]')

// the field and its op load with import(): loaded once here, so the test's own waits
// (vi.waitFor, 1 s) time the field, not a cold transform on a loaded machine
beforeAll(async () => {
  await import('./TurnField.svelte')
  await import('../../agent/model3d-ops')
}, 60_000)

afterEach(() => document.body.replaceChildren())

it("the Turn speed field sets a 3D clip's turn in one undo step and only in a video", async () => {
  const model = load('video')
  const view = render(Model3dControls, { el: model() })
  await vi.waitFor(() => expect(field(view.container)).not.toBeNull())
  const input = field(view.container)!
  expect(input.value).toBe('0')
  await fireEvent.change(input, { target: { value: '45' } })
  await vi.waitFor(() => expect(model().turn).toBe(45))
  editor.undo()
  expect(model().turn).toBeUndefined()
  // beyond the clamp: 360
  await fireEvent.change(input, { target: { value: '400' } })
  await vi.waitFor(() => expect(model().turn).toBe(360))
  expect(input.value).toBe('360')
  // already at the clamp: the field still shows the kept value, not what was typed
  await fireEvent.change(input, { target: { value: '999' } })
  expect(input.value).toBe('360')
  expect(model().turn).toBe(360)
  // the field's name is its label's text
  expect(input.closest('label')!.textContent).toContain('Turn speed')
  expect(input.hasAttribute('aria-label')).toBe(false)
  // its unit is inside the field and describes it (docs/spec/shell.md, Units inside number fields)
  expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe('°/s')
  // 0 is no turn: the field removes it
  await fireEvent.change(input, { target: { value: '0' } })
  await vi.waitFor(() => expect(model().turn).toBeUndefined())
  view.unmount()

  // a deck or a design has no turn speed
  const still = load('deck')
  const deck = render(Model3dControls, { el: still() })
  flushSync()
  await tick()
  await new Promise((r) => setTimeout(r, 50))
  expect(field(deck.container)).toBeNull()
})
