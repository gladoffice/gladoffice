// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A picture that is still being read when another page is shown goes to the page it was
// started on (docs/spec/quality.md, Late results).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { insertLibraryItem } from '../../library-insert'
import { editor } from '../../store/editorStore.svelte'
import type { ImageElement } from '../../types'
import { createImage, createShape } from '../../utils/factory'
import { pickBackgroundPicture } from '../actions'
import { closeEditor, cmd, openEditor, stubBrowser } from '../test-editor'
import { setBackgroundPicture } from '../picture'

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"/>'
// vitest runs in packages/artboard
const ASSET = readFileSync(resolve('src/media/fixtures/objects-crate-shaded-game.svg'), 'utf8')
const svg = (text = PICTURE) => new File([text], 'p.svg', { type: 'image/svg+xml' })
const on = (page: number) => editor.doc.pages[page]!.elements
const image = (page: number, id: string) => on(page).find((e) => e.id === id) as ImageElement
/** a frame no picture filled yet */
const frame = () =>
  createImage({ id: 'frame', src: '', x: 300, y: 300, width: 200, height: 200, naturalAspect: 1 })

const paste = (file: File) =>
  document.dispatchEvent(
    Object.assign(new Event('paste', { cancelable: true }), {
      clipboardData: { types: ['Files'], items: [{ getAsFile: () => file }], getData: () => '' },
    }),
  )
const drop = (...files: File[]) =>
  cmd('canvas.marquee')!.dispatchEvent(
    Object.assign(new MouseEvent('drop', { bubbles: true, clientX: 500, clientY: 400 }), {
      dataTransfer: { files, getData: () => '' },
    }),
  )
const library = async (text = PICTURE, into?: 'background') => {
  const file = { bytes: new TextEncoder().encode(text), name: 'p.svg', mimeType: 'image/svg+xml' }
  const step = await insertLibraryItem({
    library: 'pictures',
    file,
    ...(into ? { into } : {}),
  } as Parameters<typeof insertLibraryItem>[0])
  return step && step()
}
/** what a person does while the picture is read: a new page, and a shape selected on it */
const showAnother = () => {
  editor.addPage()
  editor.addElements([createShape({ id: 'other' })])
}
const otherUntouched = (page = 1) => {
  expect(on(page).map((e) => e.id)).toEqual(['other'])
  expect(editor.selection).toEqual(['other'])
}

beforeAll(stubBrowser)
afterEach(closeEditor)

const starts: [string, (text?: string) => unknown][] = [
  ['pasted', (text) => paste(svg(text))],
  ['dropped', (text) => drop(svg(text))],
  ['library', (text) => void library(text)],
]
for (const [name, start] of starts) {
  for (const [kind, text, type] of [
    ['picture', PICTURE, 'image'],
    ['SVG asset', ASSET, 'group'],
  ] as const) {
    it(`a ${name} ${kind} goes to the page it was started on, and leaves the selection of the page shown`, async () => {
      await openEditor()
      start(text)
      showAnother()
      const steps = editor.past.length
      await vi.waitFor(() => expect(on(0)).toHaveLength(1), 10_000)
      expect(on(0)[0]!.type).toBe(name === 'pasted' && kind === 'SVG asset' ? 'image' : type)
      expect(editor.past.length).toBe(steps + 1)
      otherUntouched()
    })
  }

  it(`a ${name} picture lands on the page shown when its own page is gone`, async () => {
    await openEditor()
    editor.addPage()
    start()
    editor.deletePage(1)
    await vi.waitFor(() => expect(on(0)).toHaveLength(1))
    expect(editor.selection).toEqual([on(0)[0]!.id])
  })

  it(`a ${name} picture follows its page when pages are moved`, async () => {
    await openEditor()
    editor.addPage()
    editor.setPageIndex(0)
    const { id } = editor.page
    start()
    editor.movePage(0, 1)
    editor.setPageIndex(0)
    await vi.waitFor(() => expect(on(1)).toHaveLength(1))
    expect(editor.doc.pages[1]!.id).toBe(id)
    expect(on(0)).toEqual([])
  })
}

it('a pasted table goes to the page it was pasted on', async () => {
  await openEditor()
  const html = '<table><tr><td>A</td><td>B</td></tr><tr><td>1</td><td>2</td></tr></table>'
  const data: Record<string, string> = { 'text/html': html, 'text/plain': 'A\tB\n1\t2' }
  document.dispatchEvent(
    Object.assign(new Event('paste', { cancelable: true }), {
      clipboardData: { types: Object.keys(data), items: [], getData: (t: string) => data[t] ?? '' },
    }),
  )
  showAnother()
  await vi.waitFor(() => expect(on(0).map((e) => e.type)).toEqual(['table']), 10_000)
  otherUntouched()
})

it('dropped pictures keep their place and order on the page they were dropped on', async () => {
  await openEditor()
  drop(svg(), svg(PICTURE.replace('0 0 2 1', '0 0 1 1')))
  showAnother()
  await vi.waitFor(() => expect(on(0)).toHaveLength(2))
  expect(on(0)).toMatchObject([
    { x: 260, y: 280, width: 480, height: 240 },
    { x: 260, y: 160, width: 480, height: 480 },
  ])
  otherUntouched()
})

it('a library picture stands in what was seen of its page, beside the one already there', async () => {
  await openEditor()
  await library()
  const first = { ...on(0)[0]! }
  void library()
  showAnother()
  editor.setViewport(1, { x: -300, y: -300 })
  await vi.waitFor(() => expect(on(0)).toHaveLength(2))
  const second = on(0)[1]!
  expect(second.x).toBeGreaterThan(first.x)
  expect(second.x - first.x).toBeLessThan(100)
  expect(second.y - first.y).toBe(second.x - first.x)
})

it('a library picture fills the frame selected when it was chosen', async () => {
  for (const text of [PICTURE, ASSET]) {
    await openEditor([frame()])
    editor.select(['frame'])
    void library(text)
    showAnother()
    if (text === PICTURE) await vi.waitFor(() => expect(image(0, 'frame').src).not.toBe(''))
    else await vi.waitFor(() => expect(on(0)[0]!.type).toBe('group'), 10_000)
    expect(on(0)).toHaveLength(1)
    otherUntouched()
  }
})

it('a library picture whose frame is gone, or filled meanwhile, is a new picture of that page', async () => {
  for (const change of [
    () => editor.deleteElements(['frame']),
    () => editor.setImageSource(['frame'], 'data:image/png;base64,AA', 1),
  ]) {
    await openEditor([frame()])
    editor.select(['frame'])
    void library()
    change()
    const left = on(0).length
    showAnother()
    await vi.waitFor(() => expect(on(0)).toHaveLength(left + 1))
    otherUntouched()
  }
})

it('an SVG asset dropped or pasted on a frame goes into it, also when another page is shown', async () => {
  for (const start of [paste, drop]) {
    await openEditor([frame()])
    editor.select(['frame'])
    if (start === paste) paste(svg(ASSET))
    else
      document.querySelector('[data-el-id="frame"]')!.dispatchEvent(
        Object.assign(new MouseEvent('drop', { bubbles: true, clientX: 400, clientY: 400 }), {
          dataTransfer: { files: [svg(ASSET)], getData: () => '' },
        }),
      )
    showAnother()
    await vi.waitFor(() => expect(on(0)[0]!.type).toBe('group'), 10_000)
    expect(on(0)).toHaveLength(1)
    otherUntouched()
  }
})

it('a file dropped on a frame that is gone, or filled meanwhile, is new at the drop point', async () => {
  const photo = 'data:image/png;base64,AA'
  for (const text of [PICTURE, ASSET])
    for (const change of [
      () => editor.deleteElements(['frame']),
      () => editor.setImageSource(['frame'], photo, 1),
    ]) {
      await openEditor([frame()])
      document.querySelector('[data-el-id="frame"]')!.dispatchEvent(
        Object.assign(new MouseEvent('drop', { bubbles: true, clientX: 320, clientY: 340 }), {
          dataTransfer: { files: [svg(text)], getData: () => '' },
        }),
      )
      change()
      const left = structuredClone(on(0))
      await vi.waitFor(() => expect(on(0)).toHaveLength(left.length + 1), 10_000)
      expect(on(0).slice(0, -1)).toEqual(left)
      const added = on(0).at(-1)!
      expect(Math.abs(added.x + added.width / 2 - 320)).toBeLessThan(2)
      expect(Math.abs(added.y + added.height / 2 - 340)).toBeLessThan(2)
      expect(editor.selection).toEqual([added.id])
    }
})

it('a picture pasted into a frame that is deleted while it is read is a new picture', async () => {
  await openEditor([frame()])
  editor.select(['frame'])
  paste(svg())
  editor.deleteElements(['frame'])
  await vi.waitFor(() => expect(on(0)).toMatchObject([{ type: 'image', x: 120, y: 120 }]))
})

it('a library picture stands in the middle of a page that is smaller by then', async () => {
  await openEditor()
  void library()
  editor.resizeDoc(300, 400, false)
  showAnother()
  await vi.waitFor(() => expect(on(0)).toHaveLength(1))
  const { x, y, width, height } = on(0)[0]!
  expect([x + width / 2, y + height / 2]).toEqual([150, 200])
})

it('Change background image goes to the slide it was chosen for', async () => {
  await openEditor()
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockReturnValue()
  pickBackgroundPicture()
  const input = click.mock.contexts[0] as HTMLInputElement
  click.mockRestore()
  Object.defineProperty(input, 'files', { value: [svg()] })
  input.dispatchEvent(new Event('change'))
  showAnother()
  await vi.waitFor(() =>
    expect(editor.doc.pages.map((p) => p.backgroundImage?.mode)).toContain('fill'),
  )
  expect(editor.doc.pages[0]!.backgroundImage?.mode).toBe('fill')
  expect(editor.page.backgroundImage).toBeUndefined()
  otherUntouched()
})

it('a picture that lands during a drag is an Undo step of its own', async () => {
  for (const start of [paste, drop]) {
    await openEditor([createShape({ id: 'dragged', x: 0, y: 0 })])
    start(svg())
    editor.beginGesture()
    editor.updateElements(['dragged'], { x: 50 })
    await vi.waitFor(() => expect(on(0)).toHaveLength(2))
    editor.updateElements(['dragged'], { x: 90 })
    editor.endGesture()
    editor.undo()
    expect(on(0)).toMatchObject([{ x: 50 }, { type: 'image' }])
    editor.undo()
    expect(on(0)).toMatchObject([{ x: 50 }])
  }
})

it('an SVG asset and pictures dropped together keep their order', async () => {
  await openEditor()
  drop(svg(), svg(ASSET), svg())
  await vi.waitFor(() => expect(on(0)).toHaveLength(3), 10_000)
  expect(on(0).map((e) => e.type)).toEqual(['image', 'group', 'image'])
})

it('a background picture goes to the page it was chosen for, else to the page shown', async () => {
  for (const start of [() => library(PICTURE, 'background'), () => setBackgroundPicture(svg())]) {
    await openEditor()
    const reading = start()
    showAnother()
    await reading
    expect(editor.doc.pages[0]!.backgroundImage?.src).toContain('data:image/svg+xml')
    expect(editor.page.backgroundImage).toBeUndefined()
    otherUntouched()

    const again = start()
    editor.deletePage(1)
    editor.setPageBackgroundImage(undefined)
    await again
    expect(editor.doc.pages).toHaveLength(1)
    expect(editor.page.backgroundImage?.src).toContain('data:image/svg+xml')
  }
})
