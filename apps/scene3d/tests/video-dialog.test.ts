// SPDX-License-Identifier: Apache-2.0
// The Export video dialog (docs/spec/scene3d.md, Phase 2: video export), with the formats and
// the export injected.
import { flushSync, tick } from 'svelte'
import { Group } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FramePlayer, RenderSource } from '@gladoffice/scene3d-core/render'
import { renderStrings } from '../src/render/strings.en'
import { openVideoDialog } from '../src/video/dialog'
import type { Video, VideoRequest } from '../src/video/encode'
import type { ExportFormat } from '../src/video/plan'
import { videoStrings } from '../src/video/strings.en'

const source: RenderSource = { root: new Group() }
const player: FramePlayer = { duration: 4, time: 0, seek: () => {} }
const strings = { ...renderStrings, ...videoStrings }

const ALL: ExportFormat[] = [
  { id: 'webm', mimeType: 'video/webm', extension: 'webm' },
  { id: 'mp4', mimeType: 'video/mp4', extension: 'mp4' },
  { id: 'gif', mimeType: 'image/gif', extension: 'gif' },
]

type Exporter = (s: RenderSource, p: FramePlayer, r: VideoRequest) => Promise<Video>

function setup(
  exportVideo: Exporter,
  formats: (w: number, h: number, s: number) => Promise<ExportFormat[]> = async () => ALL,
  fps = 25,
) {
  const target = document.createElement('div')
  document.body.append(target)
  const onVideo = vi.fn()
  const onClose = vi.fn()
  const onBusy = vi.fn()
  const probe = vi.fn(formats)
  const dialog = openVideoDialog({
    target,
    strings,
    source: () => source,
    player,
    fps,
    onVideo,
    onClose,
    onBusy,
    formats: probe,
    exportVideo,
  })
  flushSync()
  const el = <T extends HTMLElement>(id: string) =>
    target.querySelector<T>(`[data-testid="${id}"]`)!
  // the shared Select: open its list, pick the row, as the user does
  const rows = (id: string) => {
    const trigger = el<HTMLButtonElement>(id)
    trigger.click()
    flushSync()
    return [...trigger.closest('.menu-select')!.querySelectorAll<HTMLElement>('[role="option"]')]
  }
  const choose = (id: string, value: string) => {
    rows(id)
      .find((row) => row.dataset.value === value)!
      .click()
    flushSync()
  }
  /** the labels the list offers (it closes again) */
  const labels = (id: string) => {
    const texts = rows(id).map((row) => row.textContent!.trim())
    el<HTMLButtonElement>(id).click()
    flushSync()
    return texts
  }
  const type = (id: string, value: number) => {
    const input = el<HTMLInputElement>(id)
    input.value = String(value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  const settle = async () => {
    for (let i = 0; i < 5; i++) await tick()
    flushSync()
  }
  return { target, onVideo, onClose, onBusy, probe, dialog, el, choose, labels, type, settle }
}

const video = (r: VideoRequest): Video => ({
  bytes: new Uint8Array([7, 8, 9]),
  mimeType: r.format.mimeType,
  extension: r.format.extension,
})

afterEach(() => {
  document.body.replaceChildren()
})

describe('Export video dialog', () => {
  it('the tab is busy while the video is written, also when it fails', async () => {
    let fail!: (error: Error) => void
    const { el, onBusy, settle } = setup(() => new Promise((_, reject) => (fail = reject)))
    await settle()
    el<HTMLButtonElement>('video-start').click()
    await settle()
    expect(onBusy.mock.calls).toEqual([[true]])
    fail(new Error('no memory'))
    await settle()
    expect(onBusy.mock.calls).toEqual([[true], [false]])
  })

  it('the tab is busy until the video is saved', async () => {
    const { el, onBusy, onVideo, settle } = setup(async (_s, _p, r) => video(r))
    let saved!: () => void
    onVideo.mockReturnValueOnce(new Promise<void>((done) => (saved = done)))
    await settle()
    el<HTMLButtonElement>('video-start').click()
    await vi.waitFor(() => expect(onVideo).toHaveBeenCalledOnce())
    await settle()
    expect(onBusy.mock.calls).toEqual([[true]])
    saved()
    await vi.waitFor(() => expect(onBusy.mock.calls).toEqual([[true], [false]]))
  })

  it('exports the chosen size, rate, part and format and hands the bytes over', async () => {
    const exportVideo = vi.fn(async (_s: RenderSource, _p: FramePlayer, r: VideoRequest) =>
      video(r),
    )
    const { target, el, choose, labels, type, onVideo, onClose, probe, settle } = setup(exportVideo)
    await settle()
    expect(target.querySelector('h2')?.textContent).toBe('Export video')
    // the document's rate is the default; the formats are probed at the size and length
    expect(el<HTMLButtonElement>('video-fps').value).toBe('25')
    expect(probe).toHaveBeenLastCalledWith(1920, 1080, 4)
    expect(labels('video-format')).toEqual(['WebM', 'MP4', 'GIF'])
    choose('video-preset', 'square')
    choose('video-fps', '60')
    choose('video-range', 'part')
    type('video-from', 1)
    type('video-to', 2.5)
    await settle()
    expect(probe).toHaveBeenLastCalledWith(1080, 1080, 1.5)
    choose('video-format', 'mp4')
    el<HTMLButtonElement>('video-start').click()
    await settle()
    expect(exportVideo).toHaveBeenCalledTimes(1)
    const [s, p, request] = exportVideo.mock.calls[0]!
    expect(s).toBe(source)
    expect(p).toBe(player)
    expect(request).toMatchObject({
      format: ALL[1],
      width: 1080,
      height: 1080,
      fps: 60,
      range: { start: 1, end: 2.5 },
    })
    expect(request.signal).toBeInstanceOf(AbortSignal)
    expect(onVideo).toHaveBeenCalledWith(new Uint8Array([7, 8, 9]), 'video/mp4', 'mp4')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(target.querySelector('[role="dialog"]')).toBeNull()
  })

  it('Ground shadow asks the export for the shadow on the ground, and only when ticked', async () => {
    const exportVideo = vi.fn(async (_s: RenderSource, _p: FramePlayer, r: VideoRequest) =>
      video(r),
    )
    const first = setup(exportVideo)
    await first.settle()
    first.el<HTMLButtonElement>('video-start').click()
    await first.settle()
    expect(exportVideo.mock.calls[0]![2]).not.toHaveProperty('ground')
    const { el, settle } = setup(exportVideo)
    await settle()
    const ground = el<HTMLInputElement>('video-ground')
    expect(ground.checked).toBe(false)
    ground.click()
    flushSync()
    el<HTMLButtonElement>('video-start').click()
    await settle()
    expect(exportVideo.mock.calls[1]![2]).toMatchObject({ ground: true })
  })

  it('an odd custom size is exported with even sides', async () => {
    const exportVideo = vi.fn(async (_s: RenderSource, _p: FramePlayer, r: VideoRequest) =>
      video(r),
    )
    const { el, type, settle } = setup(exportVideo)
    type('video-width', 801)
    type('video-height', 600)
    expect(el<HTMLButtonElement>('video-preset').value).toBe('custom')
    await settle()
    el<HTMLButtonElement>('video-start').click()
    await settle()
    expect(exportVideo.mock.calls[0]![2]).toMatchObject({ width: 802, height: 600, fps: 25 })
  })

  it('shows progress, and Cancel stops the export and keeps the dialog open', async () => {
    let request!: VideoRequest
    const { el, onVideo, onClose, settle, target } = setup(
      (_s, _p, r) =>
        new Promise<Video>((_resolve, reject) => {
          request = r
          r.signal!.addEventListener('abort', () =>
            reject(new DOMException('cancelled', 'AbortError')),
          )
        }),
    )
    await settle()
    el<HTMLButtonElement>('video-start').click()
    flushSync()
    request.onProgress!(0.4)
    flushSync()
    expect(el<HTMLElement>('video-progress').getAttribute('aria-valuenow')).toBe('40')
    expect(el<HTMLButtonElement>('video-start').textContent).toBe('Exporting… 40 %')
    expect(el<HTMLButtonElement>('video-start').disabled).toBe(true)
    el<HTMLButtonElement>('video-cancel').click()
    await settle()
    expect(request.signal!.aborted).toBe(true)
    expect(onVideo).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(target.querySelector('[role="alert"]')).toBeNull()
    expect(el<HTMLButtonElement>('video-start').disabled).toBe(false)
    // Cancel without an export closes
    el<HTMLButtonElement>('video-cancel').click()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a browser that writes no format gets a notice and no Export', async () => {
    const { el, settle, target } = setup(vi.fn(), async () => [])
    await settle()
    expect(el('video-none').textContent).toContain('This browser cannot write videos')
    expect(target.querySelector('[data-testid="video-format"]')).toBeNull()
    expect(el<HTMLButtonElement>('video-start').disabled).toBe(true)
  })

  it('a bad part or a failed export shows its reason', async () => {
    const error = Object.assign(new Error('no'), { code: 'encode' })
    const { el, choose, type, settle, target } = setup(async () => {
      throw error
    })
    await settle()
    choose('video-range', 'part')
    type('video-from', 3)
    type('video-to', 2)
    expect(target.querySelector('[role="alert"]')?.textContent).toBe(
      'Choose a part that ends after it starts, within the animation.',
    )
    expect(el<HTMLButtonElement>('video-start').disabled).toBe(true)
    type('video-to', 4)
    await settle()
    el<HTMLButtonElement>('video-start').click()
    await settle()
    expect(target.querySelector('[role="alert"]')?.textContent).toBe(
      'This browser could not write the video in this format.',
    )
  })
})
