// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The element rows of the timeline (docs/spec/video.md, 3).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createShape } from '../../utils/factory'
import { sceneRows } from '../../video/rows'
import ElementRows from './ElementRows.svelte'
import { timeline } from './state.svelte'

afterEach(() => document.body.replaceChildren())

it("a loop's segment sits in the bar and drags the bar", async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.elements = [
    createShape({
      id: 'box',
      time: { start: 1000, end: 3000 },
      animations: [{ effect: 'pulse', duration: 800, delay: 0, trigger: 'loop', order: 0 }],
    }),
  ]
  editor.loadDoc(doc)
  timeline.snap = false
  timeline.setZoom(100)
  const rows = () => sceneRows(editor.page, 5000)
  const view = render(ElementRows, {
    rows: rows(),
    offset: 0,
    scene: 5000,
    px: (ms: number) => ms / 10,
    label: 168,
  })
  flushSync()
  const seg = view.container.querySelector<HTMLElement>('[data-segment="box:0"]')!
  // drawn from the bar's start (left 0) for the bar's 2 s (200 px), not from the scene's start
  expect([seg.style.left, seg.style.width]).toEqual(['0px', '200px'])
  // a drag on it moves the element's time, as on the bar
  await fireEvent.pointerDown(seg, { button: 0, pointerId: 1, clientX: 300 })
  await fireEvent.pointerMove(seg, { pointerId: 1, clientX: 400 })
  await fireEvent.pointerUp(seg, { pointerId: 1, clientX: 400 })
  expect(editor.page.elements[0]!.time).toEqual({ start: 2000, end: 4000 })
  view.unmount()
})
