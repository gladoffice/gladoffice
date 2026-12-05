// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import type { EditorHandle, OfficeFile } from '@gladoffice/platform'
import { captureEditor, createCaptureKeeper } from '../src/capture-editor'

const file: OfficeFile = {
  id: 'capture-source',
  name: 'Notes.md',
  mimeType: 'text/markdown',
  bytes: new TextEncoder().encode('Source'),
  lastModified: 1234,
}

it('editor capture forwards background recovery without acknowledging persistence', async () => {
  const handle: EditorHandle = {
    save: vi.fn(async () => file),
    saved: vi.fn(),
    dispose: vi.fn(),
  }
  expect(await captureEditor(handle, { background: true })).toBe(file)
  expect(handle.save).toHaveBeenCalledExactlyOnceWith({ background: true })
  expect(handle.saved).not.toHaveBeenCalled()
  expect(handle.dispose).not.toHaveBeenCalled()
})

it('editor capture forwards explicit and omitted user-save purposes', async () => {
  const handle = { save: vi.fn(async () => file) }
  expect(await captureEditor(handle, { background: false })).toBe(file)
  expect(await captureEditor(handle, {})).toBe(file)
  expect(handle.save.mock.calls).toEqual([[{ background: false }], [{ background: undefined }]])
})

it('the capture keeper hands its bytes over once, and only for the capture it keeps', () => {
  const keeper = createCaptureKeeper()
  keeper.keep({ requestId: 'r1', background: false }, file)
  const meta = { id: 'b', name: 'B.md', mimeType: 'text/markdown', lastModified: 1 }
  expect(keeper.savedFile({ type: 'saved', file: meta, capture: 'r0', clean: true })).toBe(
    undefined,
  )
  expect(keeper.savedFile({ type: 'saved', file: meta, capture: 'r1', clean: true })?.bytes).toBe(
    file.bytes,
  )
  expect(keeper.savedFile({ type: 'saved', file: meta, capture: 'r1', clean: true })).toBe(
    undefined,
  )
  // bytes the shell sent go to the editor as they are
  const sent = { ...meta, bytes: new Uint8Array([1]) }
  expect(keeper.savedFile({ type: 'saved', file: sent, clean: true })).toBe(sent)
})

it('a timed-out Save that answers late never replaces the newer Save the shell names', () => {
  // Codex r11 P2: kept by the editor's counter
  const keeper = createCaptureKeeper()
  const meta = { id: 'b', name: 'B.md', mimeType: 'text/markdown', lastModified: 1 }
  keeper.keep({ requestId: 'second', background: false }, { ...file, revision: 4 })
  // the first Save, given up on by the shell, finishes before `saved` for the second arrives
  keeper.keep(
    { requestId: 'first', background: false },
    { ...file, bytes: new Uint8Array([7]), revision: 3 },
  )
  expect(
    keeper.savedFile({ type: 'saved', file: meta, capture: 'second', clean: true })?.bytes,
  ).toBe(file.bytes)
  // two Saves of an unchanged document: either can be named
  keeper.keep({ requestId: 'a', background: false }, { ...file, revision: 4 })
  keeper.keep({ requestId: 'b', background: false }, { ...file, revision: 4 })
  expect(keeper.savedFile({ type: 'saved', file: meta, capture: 'a', clean: true })).toBeDefined()
  // a newer counter releases the older captures
  keeper.keep({ requestId: 'c', background: false }, { ...file, revision: 4 })
  keeper.keep({ requestId: 'd', background: false }, { ...file, revision: 5 })
  expect(keeper.savedFile({ type: 'saved', file: meta, capture: 'c', clean: true })).toBe(undefined)
})

it('a copy that answers late never replaces the bytes a Save keeps', () => {
  const keeper = createCaptureKeeper()
  keeper.keep({ requestId: 'save', background: false }, file)
  // a slow copy for elsewhere (timed out in the shell) finishes before `saved` arrives
  keeper.keep({ requestId: 'copy', copy: true }, { ...file, bytes: new Uint8Array([9]) })
  keeper.keep({ requestId: 'recovery', background: true }, { ...file, bytes: new Uint8Array([8]) })
  const meta = { id: 'b', name: 'B.md', mimeType: 'text/markdown', lastModified: 1 }
  expect(keeper.savedFile({ type: 'saved', file: meta, capture: 'save', clean: true })?.bytes).toBe(
    file.bytes,
  )
})

it('editor capture supports existing zero-argument saves', async () => {
  let calls = 0
  const handle: EditorHandle = {
    async save() {
      calls++
      return file
    },
    dispose() {},
  }
  expect(await captureEditor(handle, { background: true })).toBe(file)
  expect(await captureEditor(handle, {})).toBe(file)
  expect(calls).toBe(2)
})

it('editor capture preserves serialization failures for the host', async () => {
  const error = new Error('Unsupported document content')
  const handle = {
    save: vi.fn(async () => {
      throw error
    }),
  }
  await expect(captureEditor(handle, { background: true })).rejects.toBe(error)
  expect(handle.save).toHaveBeenCalledOnce()
})

it('editor capture forwards a chosen Save As format only when one was chosen', async () => {
  const handle = { save: vi.fn(async () => file) }
  expect(await captureEditor(handle, { background: false, format: 'md' })).toBe(file)
  expect(await captureEditor(handle, { background: false })).toBe(file)
  expect(handle.save.mock.calls).toEqual([
    [{ background: false, format: 'md' }],
    [{ background: false }],
  ])
})

it('editor capture forwards the font embedding Save As chose', async () => {
  const handle = { save: vi.fn(async () => file) }
  const fonts = { embed: true, scope: 'slices' as const, families: ['Lora'] }
  expect(await captureEditor(handle, { background: false, format: 'docx', fonts })).toBe(file)
  expect(handle.save).toHaveBeenCalledExactlyOnceWith({ background: false, format: 'docx', fonts })
})

it('editor capture forwards a progress report only when the host listens', async () => {
  const handle = { save: vi.fn(async () => file) }
  const onProgress = vi.fn()
  expect(await captureEditor(handle, { background: false }, onProgress)).toBe(file)
  expect(handle.save).toHaveBeenCalledExactlyOnceWith({ background: false, onProgress })
})

it('editor capture forwards an AI save', async () => {
  const handle = { save: vi.fn(async () => file) }
  expect(await captureEditor(handle, { background: false, format: 'md', agent: true })).toBe(file)
  expect(await captureEditor(handle, { background: false })).toBe(file)
  expect(handle.save.mock.calls).toEqual([
    [{ background: false, format: 'md', agent: true }],
    [{ background: false }],
  ])
})

it('editor capture forwards the settings a batch chose', async () => {
  const handle = { save: vi.fn(async () => file) }
  await captureEditor(handle, { format: 'mp3', agent: true, settings: { bitrate: 128 } })
  expect(handle.save).toHaveBeenCalledExactlyOnceWith({
    background: undefined,
    format: 'mp3',
    agent: true,
    settings: { bitrate: 128 },
  })
})
