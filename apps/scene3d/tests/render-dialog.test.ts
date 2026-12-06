// SPDX-License-Identifier: Apache-2.0
import { flushSync, tick } from 'svelte'
import { Group } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Picture, RenderOptions, RenderSource } from '@gladoffice/scene3d-core/render'
import { openRenderDialog, type RenderSettings } from '../src/render/dialog'

// the busy state paints first (shell.md, Long actions); no frames here
vi.mock('@gladoffice/platform/yield-to-main', () => ({ nextPaint: async () => {} }))
import { renderStrings } from '../src/render/strings.en'

const source: RenderSource = { root: new Group() }

function setup(
  render: (source: RenderSource, options: RenderOptions) => Promise<Picture>,
  settings?: RenderSettings,
) {
  const target = document.createElement('div')
  document.body.append(target)
  const onPicture = vi.fn()
  const onClose = vi.fn()
  const dialog = openRenderDialog({
    target,
    strings: renderStrings,
    source: () => source,
    onPicture,
    onClose,
    render,
    ...(settings ? { settings } : {}),
  })
  flushSync()
  const el = <T extends HTMLElement>(id: string) =>
    target.querySelector<T>(`[data-testid="${id}"]`)!
  // the shared Select: open its list, pick the row, as the user does
  const choose = (id: string, value: string) => {
    const trigger = el<HTMLButtonElement>(id)
    trigger.click()
    flushSync()
    trigger
      .closest('.menu-select')!
      .querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`)!
      .click()
    flushSync()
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
  return { target, onPicture, onClose, dialog, el, choose, type, settle }
}

const picture = (options: RenderOptions): Picture => ({
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: `image/${options.format}`,
  extension: options.format === 'jpeg' ? 'jpg' : options.format,
  width: options.width,
  height: options.height,
})

afterEach(() => {
  document.body.replaceChildren()
})

describe('Render image dialog', () => {
  it('renders the chosen preset and format and hands the bytes over', async () => {
    const render = vi.fn(async (_s: RenderSource, o: RenderOptions) => picture(o))
    const { target, el, choose, onPicture, onClose, settle } = setup(render)
    expect(target.querySelector('h2')?.textContent).toBe('Render image')
    choose('render-preset', 'portrait')
    expect(el<HTMLInputElement>('render-width').value).toBe('1080')
    expect(el<HTMLInputElement>('render-height').value).toBe('1920')
    choose('render-format', 'webp')
    el<HTMLInputElement>('render-transparent').click()
    el<HTMLInputElement>('render-ground').click()
    flushSync()
    el<HTMLButtonElement>('render-start').click()
    await settle()
    expect(render).toHaveBeenCalledWith(source, {
      width: 1080,
      height: 1920,
      format: 'webp',
      background: 'transparent',
      ground: true,
    })
    expect(onPicture).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), 'image/webp', 'webp')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(target.querySelector('[role="dialog"]')).toBeNull()
  })

  it('a typed size becomes Custom and is passed through', async () => {
    const render = vi.fn(async (_s: RenderSource, o: RenderOptions) => picture(o))
    const { el, type, settle } = setup(render)
    type('render-width', 800)
    type('render-height', 600)
    expect(el<HTMLButtonElement>('render-preset').value).toBe('custom')
    el<HTMLButtonElement>('render-start').click()
    await settle()
    expect(render.mock.calls[0]![1]).toMatchObject({ width: 800, height: 600, format: 'png' })
  })

  it('JPEG turns the transparent background off and disables it', () => {
    const { el, choose } = setup(async (_s, o) => picture(o))
    el<HTMLInputElement>('render-transparent').click()
    flushSync()
    expect(el<HTMLInputElement>('render-transparent').checked).toBe(true)
    choose('render-format', 'jpeg')
    expect(el<HTMLInputElement>('render-transparent').checked).toBe(false)
    expect(el<HTMLInputElement>('render-transparent').disabled).toBe(true)
  })

  it('a failed render shows its reason and keeps the dialog open', async () => {
    const error = Object.assign(new Error('too big'), { code: 'size', limit: 4096 })
    const { target, el, onPicture, onClose, settle } = setup(async () => {
      throw error
    })
    el<HTMLButtonElement>('render-start').click()
    flushSync()
    await settle()
    expect(target.querySelector('[role="alert"]')?.textContent).toBe(
      'Width and height must be 16 to 4096 pixels on this device.',
    )
    expect(onPicture).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(el<HTMLButtonElement>('render-start').disabled).toBe(false)
  })

  it('shows the working text while rendering and closes once', async () => {
    let finish!: (p: Picture) => void
    const { target, el, onClose, dialog, settle } = setup(
      () => new Promise<Picture>((resolve) => (finish = resolve)),
    )
    el<HTMLButtonElement>('render-start').click()
    flushSync()
    expect(el<HTMLButtonElement>('render-start').textContent).toBe('Rendering…')
    expect(el<HTMLButtonElement>('render-start').disabled).toBe(true)
    await settle()
    finish(picture({ width: 16, height: 16, format: 'png' }))
    await settle()
    expect(onClose).toHaveBeenCalledTimes(1)
    dialog.close()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(target.childElementCount).toBe(0)
  })

  it('Cancel stays enabled while rendering and drops the picture', async () => {
    let finish!: (p: Picture) => void
    const { target, el, onPicture, onClose, settle } = setup(
      () => new Promise<Picture>((resolve) => (finish = resolve)),
    )
    const status = target.querySelector('[role="status"]')!
    expect(status.textContent).toBe('')
    el<HTMLButtonElement>('render-start').click()
    flushSync()
    // at once: the live region and the busy dialog
    expect(status.textContent).toBe('Rendering…')
    expect(target.querySelector('[role="dialog"]')!.getAttribute('aria-busy')).toBe('true')
    const cancel = [...target.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!
    expect(cancel.disabled).toBe(false)
    // the render has started
    await settle()
    cancel.click()
    flushSync()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(target.querySelector('[role="dialog"]')).toBeNull()
    finish(picture({ width: 16, height: 16, format: 'png' }))
    await settle()
    expect(onPicture).not.toHaveBeenCalled()
  })

  it('the dialog remembers its last settings and gives the focus back', async () => {
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    // the editor keeps one settings object for its session
    const settings: RenderSettings = {}
    const first = setup(async (_s, o) => picture(o), settings)
    expect(document.activeElement).not.toBe(opener)
    first.choose('render-preset', 'portrait')
    first.choose('render-format', 'webp')
    first.el<HTMLInputElement>('render-ground').click()
    flushSync()
    first.target
      .querySelector<HTMLElement>('[role="dialog"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(document.activeElement).toBe(opener)
    const again = setup(async (_s, o) => picture(o), settings)
    expect(again.el<HTMLButtonElement>('render-preset').value).toBe('portrait')
    expect(again.el<HTMLInputElement>('render-height').value).toBe('1920')
    expect(again.el<HTMLButtonElement>('render-format').value).toBe('webp')
    expect(again.el<HTMLInputElement>('render-ground').checked).toBe(true)
  })
})
