// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What a Save, a recovery copy or bytes for elsewhere holds when it meets a dialog's preview
// or an agent's batch (docs/spec/image-editor.md, Busy; docs/spec/shell.md, Save state).
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { fireEvent } from '@testing-library/svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EditorNotReadyError, type EditorHandle } from '@gladoffice/platform'
import { decodeTga, encodeTga } from '../src/formats/tga'
import { mountEditor } from '../src/shell.svelte'
import { at, clickMenu, found, press, solid, stubBrowser } from './harness'

vi.mock('@gladoffice/fonts', () => ({ ensureFont: vi.fn() }))
// the default tools, not Pixel art's, on a small picture
vi.mock('../src/pixel/mode', async (actual) => ({
  ...(await actual<typeof import('../src/pixel/mode')>()),
  opened: async () => {},
}))
// the format worker's answers, on the page (jsdom has no Worker)
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: never) =>
    (await import('../src/formats/formats.worker')).answer(request),
}))

const white = [255, 255, 255, 255]
const black = [0, 0, 0, 255]

// a two-page PDF of red pages, without PDFium
vi.mock('../src/formats/pdf-page', () => ({
  openPdf: async () => ({
    count: 2,
    render: () => solid(20, 20, [255, 0, 0, 255]),
    close: closePdf,
  }),
}))
const closePdf = vi.hoisted(() => vi.fn())
const removeBackground = vi.hoisted(() =>
  vi.fn<(options: { signal: AbortSignal }) => Promise<null>>(),
)
vi.mock('@gladoffice/cutout', () => ({ openRemoveBackground: removeBackground }))

/** the tabs close before the browser's stand-ins go: a closing dialog draws once more */
const tabs: EditorHandle[] = []
beforeEach(stubBrowser)
afterEach(async () => {
  for (const handle of tabs.splice(0)) handle.dispose()
  await new Promise((resolve) => setTimeout(resolve))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

async function openTab(agentHost?: unknown, opened = true) {
  const container = document.body.appendChild(document.createElement('div'))
  const onEdit = vi.fn<(rev: number) => void>()
  const handle = await mountEditor(container, {
    file: opened && {
      id: 'picture',
      name: 'picture.tga',
      mimeType: 'image/x-tga',
      bytes: encodeTga(solid(40, 30, white)),
      lastModified: 1,
    },
    lang: 'en',
    agentSessionId: 'session',
    platform: {},
    agentHost,
    onEdit,
    onDirty() {},
    onTitle() {},
  } as never)
  tabs.push(handle)
  const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
  await found($, '[data-pe-canvas]')
  await vi.dynamicImportSettled()
  $('[data-image-editor]')!.focus()
  return { handle, $, onEdit }
}
type Tab = Awaited<ReturnType<typeof openTab>>

/**
 * A picture filled black (an unedited one is handed back as it came, whatever shows), then
 * Layer Style open with Color Overlay on: its preview covers the picture in red
 */
async function styled({ $, onEdit }: Tab) {
  await press('Backspace', { altKey: true })
  await vi.waitFor(() => expect(onEdit).toHaveBeenCalled())
  await fireEvent.click(await found($, '[data-pe-layer-style]'))
  await fireEvent.click(await found($, '[data-pe-style-on="colorOverlay"]'))
}
const saved = async (tab: Tab) => decodeTga((await tab.handle.save()).bytes)

it('an undo back to the opened picture while a save writes is in the next save', async () => {
  const tab = await openTab()
  await press('Backspace', { altKey: true })
  const writing = await tab.handle.save()
  expect(at(decodeTga(writing.bytes), 20, 15)).toEqual(black)
  expect(tab.handle.undo!()).toBe(true)
  await vi.waitFor(() => expect(tab.onEdit.mock.lastCall![0]).toBeGreaterThan(writing.rev!))
  tab.handle.saved!(writing, writing.rev)
  expect(at(await saved(tab), 20, 15)).toEqual(white)
})

it('a Save requested while an agent batch holds the editor never writes the Layer Style preview', async () => {
  let answer!: () => void
  const readAttachment = () =>
    new Promise((resolve) => (answer = () => resolve({ ok: false, code: 'x', message: 'gone' })))
  const tab = await openTab({ readAttachment, requestAgent() {} })
  const agent = tab.handle.agent!
  const run = { runId: 'r', attachmentIds: ['a'] }
  await styled(tab)
  await agent.inspect({})
  await agent.beginRun(run)
  // the batch waits for the attached file, holding the editor, when the Save comes
  const batch = agent.execute({
    ...run,
    call: {
      id: 'c',
      name: 'image_apply',
      input: { ops: [{ op: 'insertPicture', name: 'attachment:0' }] },
    },
  })
  await vi.waitFor(() => expect(answer).toBeDefined())
  const saving = saved(tab)
  answer()
  await batch
  expect(at(await saving, 20, 15)).toEqual(black)
})

it('a command queued behind Save never copies the preview Save cancels', async () => {
  const tab = await openTab()
  await styled(tab)
  const saving = saved(tab)
  await press('j', { ctrlKey: true })
  expect(at(await saving, 20, 15)).toEqual(black)
  expect(at(await saved(tab), 20, 15)).toEqual(black)
})

it("a Save asked for while a new adjustment layer's dialog loads never writes its preview", async () => {
  const tab = await openTab()
  await fireEvent.click(await found(tab.$, '[data-pe-new-adjustment]'))
  // a photo filter tints white at its defaults
  ;(await found(tab.$, '[data-pe-adjustment-photoFilter]')).click()
  const capture = await tab.handle.save()
  expect(at(decodeTga(capture.bytes), 20, 15)).toEqual(white)
})

it('bytes for elsewhere requested behind a command still refuse the dialog it opens', async () => {
  const tab = await openTab()
  await press('Backspace', { altKey: true })
  await fireEvent.click(await found(tab.$, '[data-pe-layer-style]'))
  const copy = tab.handle.save({ copy: true, agent: true }).then(
    (file) => at(decodeTga(file.bytes), 20, 15),
    (error: Error) => error.name,
  )
  await fireEvent.click(await found(tab.$, '[data-pe-style-on="colorOverlay"]'))
  expect([black, 'EditorNotReadyError']).toContainEqual(await copy)
})

it("a recovery copy waits while a dialog's preview is on the picture", async () => {
  const tab = await openTab()
  await styled(tab)
  await tab.handle.save({ background: true }).then(
    (file) => expect(at(decodeTga(file.bytes), 20, 15)).toEqual(black),
    (error: Error) => expect(error.name).toBe('EditorNotReadyError'),
  )
  // Cancel: the shell is asked again, and the copy holds the committed picture
  tab.onEdit.mockClear()
  await press('Escape')
  await vi.waitFor(() => expect(tab.onEdit).toHaveBeenCalled(), { timeout: 3000 })
  const copy = await tab.handle.save({ background: true })
  expect(at(decodeTga(copy.bytes), 20, 15)).toEqual(black)
})

it('a recovery copy is made while a dialog without a preview on the picture is open', async () => {
  const tab = await openTab()
  await press('Backspace', { altKey: true })
  await clickMenu(tab.$, 'image')
  await fireEvent.click(await found(tab.$, '[data-pe-command-imageSize]'))
  await found(tab.$, '[data-pe-size-width]')
  const copy = await tab.handle.save({ background: true })
  expect(at(decodeTga(copy.bytes), 20, 15)).toEqual(black)
  expect(tab.$('[data-pe-size-width]')).not.toBeNull()
})

it("bytes for elsewhere behind a new adjustment layer are not ready while its dialog's preview shows", async () => {
  const tab = await openTab()
  await fireEvent.click(await found(tab.$, '[data-pe-new-adjustment]'))
  ;(await found(tab.$, '[data-pe-adjustment-photoFilter]')).click()
  await expect(tab.handle.save({ copy: true, agent: true })).rejects.toThrow(EditorNotReadyError)
})

/** a crop to 25 × 20 pending on the 40 × 30 picture, which shows at 800 % in the 400 × 300 viewport */
async function crop({ $ }: Tab) {
  await press('c')
  await found($, '[data-pe-crop-apply]')
  for (const [type, x, y] of [
    ['pointerdown', 40, 30],
    ['pointermove', 25, 20],
    ['pointerup', 25, 20],
  ] as const)
    $('[data-pe-canvas]')!.dispatchEvent(
      new PointerEvent(type, {
        clientX: 200 + 8 * (x - 20),
        clientY: 150 + 8 * (y - 15),
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        pointerId: 1,
        pointerType: 'mouse',
        bubbles: true,
      }),
    )
  await nextPaint()
}

it('Alt+Backspace after a pending crop fills the cropped canvas', async () => {
  const tab = await openTab()
  await crop(tab)
  await press('Backspace', { altKey: true })
  const picture = await saved(tab)
  expect([picture.width, picture.height]).toEqual([25, 20])
  expect(at(picture, 24, 19)).toEqual(black)
})

it('Delete after a pending crop clears the cropped canvas', async () => {
  const tab = await openTab()
  await press('a', { ctrlKey: true })
  await crop(tab)
  await press('Delete')
  const picture = await saved(tab)
  expect([picture.width, picture.height]).toEqual([25, 20])
  expect([at(picture, 0, 0)[3], at(picture, 24, 19)[3]]).toEqual([0, 0])
})

it('Layer via Copy after a pending crop copies the cropped canvas', async () => {
  const tab = await openTab()
  await crop(tab)
  await press('j', { ctrlKey: true })
  const picture = await saved(tab)
  expect([picture.width, picture.height]).toEqual([25, 20])
  // the crop, then the copy
  expect(tab.$('[data-pe-history-step="2"]')).not.toBeNull()
})

it("a Save asked for over Remove Background's open dialog cancels it and saves", async () => {
  const cancelled = vi.fn()
  removeBackground.mockImplementation(
    ({ signal }) =>
      new Promise((resolve) =>
        signal.addEventListener('abort', () => (cancelled(), resolve(null)), { once: true }),
      ),
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob()))
  const tab = await openTab()
  await press('Backspace', { altKey: true })
  await clickMenu(tab.$, 'image')
  await fireEvent.click(await found(tab.$, '[data-pe-remove-background]'))
  await vi.waitFor(() => expect(removeBackground).toHaveBeenCalled())
  expect(at(await saved(tab), 20, 15)).toEqual(black)
  expect(cancelled).toHaveBeenCalled()
})

/** the two-page PDF added as a layer: dropped under a picture's type, as Add picture's file chooser is the browser's */
const dropPdf = ({ $ }: Tab) => {
  const file = new File(['%PDF-1.4'], 'two.pdf', { type: 'image/png' })
  const event = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', {
    value: { files: [file], types: ['Files'], items: [{ kind: 'file', type: file.type }] },
  })
  $('[data-pe-canvas]')!.dispatchEvent(event)
}

it('a Save waiting behind an import cancels the page chooser it opens', async () => {
  const tab = await openTab()
  await press('Backspace', { altKey: true })
  dropPdf(tab)
  expect(at(await saved(tab), 20, 15)).toEqual(black)
  expect(closePdf).toHaveBeenCalled()
  expect(tab.$('[data-pe-pdf-page]')).toBeNull()
})

it('bytes for elsewhere wait for the page chooser an import opens', async () => {
  const tab = await openTab()
  dropPdf(tab)
  const copy = tab.handle.save({ copy: true, agent: true })
  await fireEvent.click(await found(tab.$, '[data-pe-pdf-page-ok]'))
  expect(at(decodeTga((await copy).bytes), 20, 15)).toEqual([255, 0, 0, 255])
})

/** the start card's Start drawing at 30 × 20 */
async function startDrawing({ $ }: Tab) {
  await fireEvent.input(await found($, '[data-pe-start-width]'), { target: { value: '30' } })
  await fireEvent.input($('[data-pe-start-height]')!, { target: { value: '20' } })
  await fireEvent.click($('[data-pe-start-draw]')!)
}

it('Start drawing on a picture no file holds is no change', async () => {
  const tab = await openTab(undefined, false)
  await startDrawing(tab)
  await nextPaint()
  expect(tab.onEdit).not.toHaveBeenCalled()
})

it('a copy of a picture no file holds leaves Start drawing no change', async () => {
  const tab = await openTab(undefined, false)
  await tab.handle.save({ format: 'tga', copy: true, agent: true })
  await startDrawing(tab)
  await nextPaint()
  expect(tab.onEdit).not.toHaveBeenCalled()
})

it('a copy taken before Start drawing never marks the new canvas saved', async () => {
  const tab = await openTab(undefined, false)
  const copy = await tab.handle.save({ format: 'tga', copy: true, agent: true })
  await startDrawing(tab)
  await nextPaint()
  tab.handle.saved!(copy, copy.rev)
  await vi.waitFor(() => expect(tab.onEdit.mock.lastCall?.[0]).toBeGreaterThan(copy.rev!))
  expect((await saved(tab)).width).toBe(30)
})

it('Start drawing after a copy marked saved is a change from it', async () => {
  const tab = await openTab(undefined, false)
  const copy = await tab.handle.save({ format: 'tga', copy: true, agent: true })
  tab.handle.saved!(copy, copy.rev)
  await startDrawing(tab)
  await vi.waitFor(() => expect(tab.onEdit.mock.lastCall?.[0]).toBeGreaterThan(copy.rev!))
  expect((await saved(tab)).width).toBe(30)
})

it('a Save after Start drawing writes the new canvas, not the one saved before', async () => {
  const tab = await openTab(undefined, false)
  const first = await tab.handle.save({ format: 'tga' })
  tab.handle.saved!(first, first.rev)
  await startDrawing(tab)
  await vi.waitFor(() => expect(tab.onEdit.mock.lastCall![0]).toBeGreaterThan(first.rev!))
  expect((await saved(tab)).width).toBe(30)
})

it('a Save captured before Start drawing never marks the new canvas saved', async () => {
  const tab = await openTab(undefined, false)
  const first = await tab.handle.save({ format: 'tga' })
  await startDrawing(tab)
  await vi.waitFor(() => expect(tab.onEdit.mock.lastCall![0]).toBeGreaterThan(first.rev!))
  tab.handle.saved!(first, first.rev)
  expect((await saved(tab)).width).toBe(30)
})

it('a second run the surface refuses leaves the first one running', async () => {
  const tab = await openTab()
  const agent = tab.handle.agent!
  const [first, second] = ['first', 'second'].map((runId) => ({ runId, attachmentIds: [] }))
  const call = { id: 'f', name: 'image_apply', input: { ops: [{ op: 'fill', color: '#000000' }] } }
  await agent.inspect({})
  expect(await agent.beginRun(first!)).toMatchObject({ ok: true })
  await agent.inspect({})
  expect(await agent.beginRun(second!)).toMatchObject({ ok: false, code: 'busy' })
  expect(await agent.execute({ ...second!, call })).toMatchObject({ ok: false, code: 'stale' })
  expect(await agent.execute({ ...first!, call })).toMatchObject({ ok: true })
  expect(at(await saved(tab), 20, 15)).toEqual(black)
  await agent.endRun(first!)
  expect(await agent.execute({ ...first!, call })).toMatchObject({ ok: false, code: 'stale' })
})
