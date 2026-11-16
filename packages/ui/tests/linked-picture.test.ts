// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import { openLinkedPicture } from '../src/linked-picture'

function opener() {
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  return { opened, openLinked: (file: OfficeFile, link: EditorLink) => opened.push({ file, link }) }
}

it('opens a data URL picture as a PNG file named after the picture, without fetching it', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  try {
    const { opened, openLinked } = opener()
    const save = vi.fn(async () => 'saved' as const)
    await openLinkedPicture({
      openLinked,
      src: 'data:image/png;base64,AQID',
      name: 'Picture',
      save,
    })
    expect(fetch).not.toHaveBeenCalled()
    const [{ file, link }] = opened as [{ file: OfficeFile; link: EditorLink }]
    expect(file.name).toBe('Picture.png')
    expect(file.mimeType).toBe('image/png')
    expect([...file.bytes]).toEqual([1, 2, 3])
    expect(link.label).toBe('Picture.png')
    expect(link.unsaved).toBeUndefined()
    expect(await link.save(file)).toBe('saved')
    expect(save).toHaveBeenCalledWith(file)
  } finally {
    vi.unstubAllGlobals()
  }
})

it("opens the modal's JPEG with its changes as an unsaved .jpg tab", async () => {
  const { opened, openLinked } = opener()
  await openLinkedPicture({
    openLinked,
    src: 'blob:ignored',
    name: 'Photo',
    from: { blob: new Blob([new Uint8Array([9])], { type: 'image/jpeg' }), unsaved: true },
    save: async () => 'gone',
  })
  const [{ file, link }] = opened as [{ file: OfficeFile; link: EditorLink }]
  expect(file.name).toBe('Photo.jpg')
  expect(file.mimeType).toBe('image/jpeg')
  expect(link.unsaved).toBe(true)
  expect(await link.save(file)).toBe('gone')
})

it('reads a percent-encoded SVG data URL as text', async () => {
  const { opened, openLinked } = opener()
  await openLinkedPicture({
    openLinked,
    src: 'data:image/svg+xml,%3Csvg%2F%3E',
    name: 'Drawing',
    save: async () => 'saved',
  })
  const [{ file }] = opened as [{ file: OfficeFile; link: EditorLink }]
  expect(new TextDecoder().decode(file.bytes)).toBe('<svg/>')
  expect(file.name).toBe('Drawing.png')
  expect(file.mimeType).toBe('image/svg+xml')
})
