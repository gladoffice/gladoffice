// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Export dialog's page range (docs/spec/video.md, 4): a video exports whole.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { overlays } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import ExportDialog from './ExportDialog.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
/** the video being made: its abort signal, and how to end it */
const running: { signal?: AbortSignal; finish?: () => void } = {}
vi.mock('../../export/video', () => ({
  exportVideo: (
    _doc: unknown,
    _opts: unknown,
    ctx: { signal: AbortSignal; onProgress: (d: number, t: number, r: boolean) => void },
  ) =>
    new Promise((resolve, reject) => {
      running.signal = ctx.signal
      ctx.onProgress(1, 10, false)
      ctx.signal.addEventListener('abort', () =>
        reject(new DOMException('Cancelled', 'AbortError')),
      )
      running.finish = () =>
        resolve({ blob: new Blob(), ext: 'mp4', notes: [], simplified: [], skipped: [] })
    }),
}))

afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
})

const pagesChoice = async (kind: 'video' | undefined) => {
  const doc = createDocument({ width: 1920, height: 1080 })
  editor.loadDoc({
    ...doc,
    ...(kind ? { kind } : {}),
    pages: [doc.pages[0]!, createPage('#ffffff')],
  })
  render(ExportDialog)
  ui.dialog = 'export'
  flushSync()
  await fireEvent.click(document.querySelector('[title="Export as Video"]')!)
  await tick()
  const pressed = (label: RegExp) =>
    [...document.querySelectorAll('button')]
      .find((b) => label.test(b.textContent ?? ''))
      ?.getAttribute('aria-pressed')
  return { all: pressed(/^All \(2\)$/), current: pressed(/^Current (page|scene)$/) }
}

it('choosing Video in a video document picks all its scenes', async () => {
  expect(await pagesChoice('video')).toEqual({ all: 'true', current: 'false' })
})

it('a design exports its current page by default', async () => {
  expect(await pagesChoice(undefined)).toEqual({ all: 'false', current: 'true' })
})

const openOn = async (kind: 'video' | undefined) => {
  const doc = createDocument({ width: 1920, height: 1080 })
  editor.loadDoc({
    ...doc,
    ...(kind ? { kind } : {}),
    pages: [doc.pages[0]!, createPage('#ffffff')],
  })
  render(ExportDialog)
  ui.dialog = 'export'
  flushSync()
  await tick()
}
const text = () => document.querySelector('dialog')?.textContent ?? ''
const pressed = (label: RegExp) =>
  [...document.querySelectorAll('button')]
    .find((b) => label.test(b.textContent ?? ''))
    ?.getAttribute('aria-pressed')

it('a video document opens Export on Video with all its scenes', async () => {
  await openOn('video')
  expect(text()).toContain('Frame rate')
  expect(pressed(/^All \(2\)$/)).toBe('true')
})

it('a design still opens Export on PNG', async () => {
  await openOn(undefined)
  expect(text()).not.toContain('Frame rate')
  expect(text()).toContain('Quality')
})

it('Seconds per page is offered for a design but not in a video document', async () => {
  await openOn('video')
  expect(text()).not.toContain('Seconds per page')
  ui.dialog = null
  document.body.replaceChildren()
  await openOn(undefined)
  await fireEvent.click(document.querySelector('[title="Export as Video"]')!)
  await tick()
  expect(text()).toContain('Seconds per page')
})

it('the Export button sits in the dialog fixed footer', async () => {
  await openOn(undefined)
  const footer = document.querySelector('dialog .modal-footer')
  expect(footer?.querySelector('button')?.textContent?.trim()).toBe('Export')
  // the options scroll above it
  expect(document.querySelector('dialog .modal-body')?.textContent).toContain('PNG')
})

it('closing the dialog while a video exports does not cancel it', async () => {
  await openOn('video')
  const exportButton = document.querySelector<HTMLButtonElement>('dialog .modal-footer button')!
  await fireEvent.click(exportButton)
  await vi.waitFor(() => expect(document.querySelector('[data-video-progress]')).not.toBeNull())
  // Escape (the dialog's cancel), the close button
  document.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }))
  await fireEvent.click(document.querySelector('dialog [data-close]')!)
  flushSync()
  expect(ui.dialog).toBe('export')
  expect(running.signal?.aborted).toBe(false)
  // the progress row's Cancel stops it
  const cancel = [...document.querySelectorAll('[data-video-progress] button')].find(
    (b) => b.textContent?.trim() === 'Cancel',
  )!
  await fireEvent.click(cancel)
  expect(running.signal?.aborted).toBe(true)
  // and says so
  await vi.waitFor(() => expect(overlays.toast?.message).toBe('Export cancelled'))
})

it('HyperFrames and Remotion sit under For developers at the end of the formats', async () => {
  await openOn('video')
  const titles = [...document.querySelectorAll<HTMLElement>('[data-export-format]')].map(
    (b) => b.dataset.exportFormat,
  )
  const dev = [
    ...document.querySelectorAll<HTMLElement>('[data-developer-formats] [data-export-format]'),
  ].map((b) => b.dataset.exportFormat)
  expect(dev).toEqual(['hyperframes', 'remotion'])
  expect(titles.slice(-2)).toEqual(['hyperframes', 'remotion'])
  expect(titles).toContain('png')
  expect(document.querySelector('[data-developer-formats]')?.textContent).toContain(
    'For developers',
  )
})
