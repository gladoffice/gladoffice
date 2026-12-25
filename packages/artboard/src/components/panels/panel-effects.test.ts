// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Side panel controls and what they change (docs/spec/editors.md, Uploads; Icons; Text;
// Video and audio, HyperFrames import): Remove upload, Import HyperFrames composition,
// Show more icons and the Text panel's font combinations.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { TextElement } from '../../types'
import { createDocument, createPage, createText } from '../../utils/factory'
import IconsSection from './IconsSection.svelte'
import LayersPanel from './LayersPanel.svelte'
import PanelContent from './PanelContent.svelte'
import TextPanel from './TextPanel.svelte'
import UploadsPanel from './UploadsPanel.svelte'
import { clearToast, lastToast } from '../../../dev/src/toasts'

const stored = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../config', () => ({
  getEditorConfig: () => ({
    storage: {
      get: async (key: string, fallback: unknown) => (stored.has(key) ? stored.get(key) : fallback),
      set: async (key: string, value: unknown) => void stored.set(key, value),
    },
  }),
}))
// jsdom cannot decode pictures: an upload becomes this
vi.mock('../../export/images', async (original) => ({
  ...(await original<object>()),
  importImageFile: async () => ({ src: 'data:image/png;base64,UPLOAD', aspect: 1.5 }),
}))
// a composition is laid out by a real browser; here it is this one-scene video
vi.mock('../../export/hyperframes/import', () => ({
  importHyperFrames: async () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
    doc.pages[0]!.elements = [createText({ text: 'From HyperFrames' })]
    return { doc, notes: [{ kind: 'script', gsap: true }] }
  },
}))

afterEach(() => {
  stored.clear()
  clearToast()
  document.body.replaceChildren()
})

const pick = async (input: HTMLInputElement, file: File) => {
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await fireEvent.change(input)
}

it('Remove upload takes the upload out of the panel and out of storage', async () => {
  editor.loadDoc(createDocument({ width: 800, height: 600 }))
  const panel = render(UploadsPanel)
  flushSync()
  const input = panel.container.querySelector<HTMLInputElement>(
    '[data-command="panel.uploads.Upload images, video or audio"]',
  )!
  await pick(input, new File(['a'], 'a.png', { type: 'image/png' }))
  await pick(input, new File(['b'], 'b.png', { type: 'image/png' }))
  await vi.waitFor(() =>
    expect(panel.container.querySelectorAll('[data-command="panel.uploads.insert"]')).toHaveLength(
      2,
    ),
  )
  expect(stored.get('artboard.uploads')).toHaveLength(2)
  const removes = panel.container.querySelectorAll<HTMLButtonElement>(
    '[data-command="panel.uploads.Remove upload"]',
  )
  const cards = panel.container.querySelectorAll('[data-command="panel.uploads.insert"]')
  expect([...cards].map((card) => card.getAttribute('aria-label'))).toEqual(['Image 1', 'Image 2'])
  // Enter on Remove upload is its own, not the card's
  await fireEvent.keyDown(removes[0]!, { key: 'Enter' })
  await fireEvent.click(removes[0]!)
  flushSync()
  expect(panel.container.querySelectorAll('[data-command="panel.uploads.insert"]')).toHaveLength(1)
  expect(stored.get('artboard.uploads')).toHaveLength(1)
  // removing is not inserting: the page stays empty
  expect(editor.doc.pages[0]!.elements).toHaveLength(0)
  panel.unmount()
})

it('Import HyperFrames composition adds the composition as a new scene after the last and says what was left out', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages = [createPage(), createPage()]
  editor.loadDoc(doc)
  const panel = render(UploadsPanel)
  flushSync()
  const input = panel.container.querySelector<HTMLInputElement>(
    'input[data-command="panel.uploads.Import HyperFrames composition"]',
  )!
  const opened = vi.spyOn(input, 'click').mockImplementation(() => {})
  await fireEvent.click(
    panel.container.querySelector(
      'button[data-command="panel.uploads.Import HyperFrames composition"]',
    )!,
  )
  expect(opened).toHaveBeenCalled()
  await pick(input, new File(['<html></html>'], 'intro.html', { type: 'text/html' }))
  await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(3))
  expect((editor.doc.pages[2]!.elements[0] as TextElement).text).toBe('From HyperFrames')
  expect(editor.pageIndex).toBe(2)
  expect(lastToast()?.text).toBe(
    'Imported as a new scene. Left out: Scripted motion (GSAP and other scripts)',
  )
  // one undo step takes the scene away
  editor.undo()
  expect(editor.doc.pages).toHaveLength(2)
  panel.unmount()
})

it('Add a QR code inserts a QR code to the GladOffice site in one undo step', async () => {
  editor.loadDoc(createDocument({ width: 800, height: 600 }))
  const panel = render(IconsSection)
  const before = editor.past.length
  await fireEvent.click(
    panel.container.querySelector('[data-command="panel.icons.Add a QR code"]')!,
  )
  const [qr] = editor.page.elements
  expect(qr).toMatchObject({
    type: 'image',
    name: 'QR code',
    generated: { kind: 'qr', text: 'https://gladoffice.com' },
    src: expect.stringMatching(/^data:image\/svg\+xml/),
  })
  expect(qr!.width).toBe(qr!.height)
  expect(editor.selection).toEqual([qr!.id])
  expect(editor.past.length).toBe(before + 1)
  editor.undo()
  expect(editor.page.elements).toHaveLength(0)
  panel.unmount()
})

it('Show more icons lists every featured icon, not the first 18', async () => {
  editor.loadDoc(createDocument({ width: 800, height: 600 }))
  const panel = render(IconsSection)
  const icons = () => panel.container.querySelectorAll('[data-command="panel.icons.insert"]').length
  await vi.waitFor(() => expect(icons()).toBe(18))
  const more = panel.container.querySelector('[data-command="panel.icons.Show more icons"]')!
  await fireEvent.click(more)
  await tick()
  expect(icons()).toBeGreaterThan(18)
  // once shown, the button goes
  expect(panel.container.querySelector('[data-command="panel.icons.Show more icons"]')).toBeNull()
  panel.unmount()
})

it('each font combination adds a heading and body text in its two fonts, as one step', async () => {
  editor.loadDoc(createDocument({ width: 1080, height: 1080 }))
  const panel = render(TextPanel)
  flushSync()
  const combos = [
    ...panel.container.querySelectorAll<HTMLButtonElement>(
      '[data-command="panel.text.font-combination"]',
    ),
  ]
  expect(combos).toHaveLength(6)
  const pairs: string[] = []
  for (const combo of combos) {
    await fireEvent.click(combo)
    flushSync()
    editor.stopTextEdit()
    const added = editor.doc.pages[0]!.elements as TextElement[]
    expect(added).toHaveLength(2)
    const [heading, body] = added
    expect(heading!.text).toBe('Add a heading')
    // the heading above the body, larger, in another family
    expect(heading!.y).toBeLessThan(body!.y)
    expect(heading!.fontSize).toBeGreaterThan(body!.fontSize)
    pairs.push(`${heading!.fontFamily} + ${body!.fontFamily}`)
    // one undo step takes both away
    editor.undo()
    expect(editor.doc.pages[0]!.elements).toHaveLength(0)
  }
  expect(pairs).toEqual([
    'Playfair Display + Inter',
    'Bebas Neue + Open Sans',
    'Space Grotesk + Work Sans',
    'Abril Fatface + Lato',
    'DM Serif Display + Sora',
    'Caveat + Montserrat',
  ])
  panel.unmount()
})

it('a deleted comment hands the keyboard focus to the next one, the last to what follows the list', async () => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.comments = ['a', 'b', 'c'].map((id) => ({
    ...{ id, author: 'Ada', text: id, at: '2026-10-01T15:30:00Z', x: 0, y: 0 },
  }))
  editor.loadDoc(doc)
  const panel = render(PanelContent, { id: 'comments' })
  const all = () => [...panel.container.querySelectorAll<HTMLElement>('[data-comment]')]
  // the panel's module loads first
  await vi.waitFor(() => expect(all()).toHaveLength(3), { timeout: 4000 })
  const press = async (row: number) => {
    const button = all()[row]!.querySelector<HTMLElement>('.delete')!
    button.focus()
    await fireEvent.keyDown(button, { key: 'Enter' })
    await fireEvent.click(button)
    await new Promise((resolve) => setTimeout(resolve))
    return document.activeElement
  }
  expect(await press(1)).toBe(all()[1]!.querySelector('.delete'))
  expect(await press(1)).toBe(panel.container.querySelector('[data-comment-author]'))
  panel.unmount()
})

it('Delete on a layer hands the focus to the row that takes its place', async () => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = ['a', 'b', 'c'].map((id) => createText({ id, text: id }))
  editor.loadDoc(doc)
  const panel = render(LayersPanel)
  flushSync()
  const row = (id: string) => panel.container.querySelector<HTMLElement>(`[data-layer-id="${id}"]`)!
  vi.stubGlobal('CSS', { escape: (id: string) => id }) // jsdom has none
  // the editor's own shortcut, on the window
  const remove = () => editor.deleteElements(editor.selection)
  window.addEventListener('keydown', remove)
  const press = async (id: string) => {
    editor.select([id])
    row(id).focus()
    await fireEvent.keyDown(row(id), { key: 'Delete' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    return (document.activeElement as HTMLElement).dataset.layerId
  }
  // top first: c, b, a
  expect(await press('b')).toBe('a')
  expect(await press('a')).toBe('c')
  window.removeEventListener('keydown', remove)
  vi.unstubAllGlobals()
  panel.unmount()
})
