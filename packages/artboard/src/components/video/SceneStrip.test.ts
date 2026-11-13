// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The scene strip of the timeline (docs/spec/video.md, 3).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { sceneBlocks } from '../../video/rows'
import { overlays } from '../overlays.svelte'
import SceneStrip from './SceneStrip.svelte'

afterEach(() => document.body.replaceChildren())

it('Delete on a focused scene block deletes the scene, with Undo', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages.push(createPage(), createPage())
  editor.loadDoc(doc)
  const second = editor.doc.pages[1]!.id
  const strip = render(SceneStrip, { blocks: sceneBlocks(editor.doc), px: (ms: number) => ms / 10 })
  flushSync()
  await fireEvent.keyDown(strip.container.querySelector('[data-scene="1"]')!, { key: 'Delete' })
  expect(editor.doc.pages.map((p) => p.id)).not.toContain(second)
  expect(overlays.toast?.message).toBe('Scene deleted')
  overlays.toast!.action!.onClick()
  expect(editor.doc.pages[1]!.id).toBe(second)
  // the last scene stays
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  strip.unmount()
  const one = render(SceneStrip, { blocks: sceneBlocks(editor.doc), px: (ms: number) => ms / 10 })
  flushSync()
  await fireEvent.keyDown(one.container.querySelector('[data-scene="0"]')!, { key: 'Backspace' })
  expect(editor.doc.pages).toHaveLength(1)
  one.unmount()
})
