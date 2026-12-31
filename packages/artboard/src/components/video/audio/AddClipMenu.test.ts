// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The `+` on a video's audio lanes (docs/spec/video.md, 3. Audio rows).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import type { AudioClip } from '../../../types'
import { createDocument } from '../../../utils/factory'
import AddClipMenu from './AddClipMenu.svelte'

vi.mock('../../../sound/player', () => ({ previewSound: vi.fn() }))

const loadVideo = (audio?: AudioClip[]) =>
  editor.loadDoc({
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'video',
    ...(audio ? { audio } : {}),
  })

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('a built-in sound added on the Sound effects lane is a clip at the playhead', async () => {
  loadVideo()
  const add = vi.fn()
  const onclose = vi.fn()
  const menu = render(AddClipMenu, { lane: 'sfx', at: 1500, add, onclose })
  flushSync()
  const row = menu.container.querySelector('[data-add-sound="whoosh"]')!
  const { previewSound } = await import('../../../sound/player')
  await fireEvent.click(row.querySelector('[data-add-sound-preview]')!)
  expect(previewSound).toHaveBeenCalledWith('whoosh')
  expect(add).not.toHaveBeenCalled()
  await fireEvent.click(row.querySelector('[data-add-sound-choose]')!)
  // the click waits for the sounds' list
  await vi.waitFor(() => expect(add).toHaveBeenCalled())
  expect(add).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ track: 'sfx', src: 'whoosh', start: 1500, duration: 800 }),
  )
  expect(onclose).toHaveBeenCalled()
  menu.unmount()
})

it('a video of many clips still takes a sound', async () => {
  loadVideo(
    Array.from({ length: 100 }, (_, i) => ({
      id: `c${i}`,
      track: 'sfx' as const,
      src: 'pop',
      name: 'Pop',
      start: 0,
      duration: 150,
    })),
  )
  const add = vi.fn()
  const menu = render(AddClipMenu, { lane: 'sfx', at: 0, add, onclose: vi.fn() })
  flushSync()
  await fireEvent.click(menu.container.querySelector('[data-add-sound-choose]')!)
  await vi.waitFor(() => expect(add).toHaveBeenCalled())
  menu.unmount()
})

it('a sound whose list cannot load says so, and the next click tries again', async () => {
  loadVideo()
  const add = vi.fn()
  const menu = render(AddClipMenu, { lane: 'sfx', at: 0, add, onclose: vi.fn() })
  flushSync()
  const choose = menu.container.querySelector('[data-add-sound="whoosh"] [data-add-sound-choose]')!
  vi.resetModules()
  vi.doMock('@gladoffice/music-core/sfx-list', () => {
    throw new Error('offline')
  })
  await fireEvent.click(choose)
  await vi.waitFor(() =>
    expect(menu.container.querySelector('[data-add-clip-error]')?.textContent).toMatch(
      /^Could not import whoosh/i,
    ),
  )
  expect(add).not.toHaveBeenCalled()
  vi.doUnmock('@gladoffice/music-core/sfx-list')
  vi.resetModules()
  await fireEvent.click(choose)
  await vi.waitFor(() => expect(add).toHaveBeenCalledOnce())
  menu.unmount()
})

it('Esc closes the menu', async () => {
  loadVideo()
  const onclose = vi.fn()
  const menu = render(AddClipMenu, { lane: 'sfx', at: 0, add: vi.fn(), onclose })
  flushSync()
  await fireEvent.keyDown(window, { key: 'Escape' })
  expect(onclose).toHaveBeenCalled()
  menu.unmount()
})

it('Record asks for the microphone only when pressed, and a refusal is shown', async () => {
  loadVideo()
  const getUserMedia = vi.fn(() =>
    Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
  )
  vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia } })
  vi.stubGlobal('MediaRecorder', class {})
  const menu = render(AddClipMenu, { lane: 'voice', at: 0, add: vi.fn(), onclose: vi.fn() })
  flushSync()
  expect(getUserMedia).not.toHaveBeenCalled()
  await fireEvent.click(menu.container.querySelector('[data-voice-record]')!)
  await vi.waitFor(() => expect(menu.queryByRole('alert')).not.toBeNull())
  expect(getUserMedia).toHaveBeenCalledWith({ audio: true })
  expect(menu.getByRole('alert').textContent).toContain('denied')
  menu.unmount()
})
