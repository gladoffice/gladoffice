// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Import HyperFrames composition in a video's Uploads panel (docs/spec/video.md, 5, Import):
// the chosen file becomes a new scene after the last one, and what it left out is listed.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { overlays } from '../overlays.svelte'
import UploadsPanel from './UploadsPanel.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({}) }))
vi.mock('@gladoffice/platform/error-report', () => ({
  canCopyEditorError: () => false,
  copyEditorError: vi.fn(),
}))
// the composition reader needs a browser's layout; its document model is read.test.ts's
const read = vi.hoisted(() => ({ files: [] as string[], fail: false }))
vi.mock('../../export/hyperframes/import', async () => {
  const {
    createDocument: doc,
    createPage: page,
    createShape: shape,
  } = await import('../../utils/factory')
  return {
    importHyperFrames: async (file: File) => {
      read.files.push(file.name)
      if (read.fail) throw new Error('no composition')
      const d = { ...doc({ width: 1920, height: 1080 }), kind: 'video' as const }
      const p = page()
      p.advanceAfter = 3000
      p.elements = [shape({ id: 'imported' })]
      d.pages = [p]
      return { doc: d, notes: [{ kind: 'script', gsap: true }] }
    },
  }
})

afterEach(() => {
  read.fail = false
  document.body.replaceChildren()
})

function panelOnVideo() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages.push(createPage())
  doc.pages[0]!.elements = [createShape({ id: 'mine' })]
  editor.loadDoc(doc)
  editor.setPageIndex(0)
  overlays.toast = null
  const panel = render(UploadsPanel)
  flushSync()
  const choose = async (file: File) => {
    const input = panel.container.querySelector<HTMLInputElement>('[data-hyperframes-input]')!
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await fireEvent.change(input)
  }
  return { panel, choose }
}

it('the button opens the file chooser, and the composition becomes a scene after the last one', async () => {
  const { panel, choose } = panelOnVideo()
  const input = panel.container.querySelector<HTMLInputElement>('[data-hyperframes-input]')!
  const click = vi.spyOn(input, 'click').mockImplementation(() => {})
  await fireEvent.click(panel.container.querySelector('[data-import-hyperframes]')!)
  expect(click).toHaveBeenCalled()
  const before = editor.doc.pages.map((p) => p.id)
  await choose(new File(['<html></html>'], 'intro.html', { type: 'text/html' }))
  await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(3))
  expect(read.files.at(-1)).toBe('intro.html')
  expect(editor.doc.pages.slice(0, 2).map((p) => p.id)).toEqual(before)
  expect(editor.doc.pages[2]!.elements.map((e) => e.id)).toContain('imported')
  expect(editor.pageIndex).toBe(2)
  expect(overlays.toast?.message).toBe(
    'Imported as a new scene. Left out: Scripted motion (GSAP and other scripts)',
  )
  // one undo step takes the scene away again
  editor.undo()
  expect(editor.doc.pages.map((p) => p.id)).toEqual(before)
  panel.unmount()
})

it('a file with no composition changes nothing and says so', async () => {
  read.fail = true
  const { panel, choose } = panelOnVideo()
  await choose(new File(['x'], 'notes.zip', { type: 'application/zip' }))
  await vi.waitFor(() =>
    expect(overlays.toast?.message).toBe('This file holds no HyperFrames composition.'),
  )
  expect(editor.doc.pages).toHaveLength(2)
  panel.unmount()
})
