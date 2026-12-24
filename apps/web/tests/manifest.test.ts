// SPDX-License-Identifier: Apache-2.0
// The installed app (PWA) offers to open every document format it edits.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { editors, readHashRoute } from '../src/file-kind'
import { newRoute } from '../src/new-links'

const manifest = JSON.parse(
  readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
) as { file_handlers: { accept: Record<string, string[]> }[] }

describe('web app manifest', () => {
  it('handles every document editor’s file types', () => {
    const handled = manifest.file_handlers.flatMap((handler) =>
      Object.values(handler.accept).flat(),
    )
    // except .pub: on Linux and macOS it is usually an SSH public key, so the installed app
    // never offers to open one; Publisher files open through Open and a drop (viewers.md, More formats)
    for (const kind of ['docs', 'sheets', 'slides', 'pdf', 'design', 'music'] as const)
      for (const extension of editors[kind].extensions.filter((ext) => ext !== 'pub'))
        expect(handled, kind).toContain(`.${extension}`)
    expect(handled).not.toContain('.pub')
    // pictures: only those the system's own viewers often cannot open (image-editor.md)
    for (const extension of [
      '.heic',
      '.heif',
      '.tif',
      '.tiff',
      '.psd',
      '.tga',
      '.jxl',
      '.dng',
      '.cr2',
      '.cr3',
      '.nef',
      '.arw',
      '.orf',
      '.rw2',
      '.raf',
    ])
      expect(handled, 'image').toContain(extension)
    expect(handled).not.toContain('.png')
    // the viewers, Audio and Keynote (viewers.md, Shell); archives stay with the
    // system, which opens zip files itself. Pages, Numbers, Visio and Publisher are Docs',
    // Sheets' and Design's (viewers.md, More formats)
    for (const kind of [
      'ebook',
      'font',
      'email',
      'calendar',
      'notebook',
      'video',
      'model',
      'paged',
      'cad',
      'audio',
      'subtitles',
    ] as const)
      for (const extension of editors[kind].extensions)
        expect(handled, kind).toContain(`.${extension}`)
    expect(handled).toContain('.key')
    // a zipped FictionBook under its own type, not a plain zip (viewers.md, Kinds)
    const types = Object.assign({}, ...manifest.file_handlers.map((handler) => handler.accept))
    expect(types['application/x-zip-compressed-fb2']).toEqual(['.fbz'])
    for (const extension of editors.archive.extensions)
      expect(handled).not.toContain(`.${extension}`)
    // one type per extension
    expect(new Set(handled).size).toBe(handled.length)
  })
})

it('desktop music associations register each notation MIME type', () => {
  const config = JSON.parse(
    readFileSync(new URL('../../desktop/electron-builder.json', import.meta.url), 'utf8'),
  )
  const associations = config.fileAssociations as { ext: string[]; mimeType: string }[]
  for (const [ext, mime] of [
    ['musicxml', 'application/vnd.recordare.musicxml+xml'],
    ['mxl', 'application/vnd.recordare.musicxml'],
    ['mid', 'audio/midi'],
    ['midi', 'audio/midi'],
    ['abc', 'text/vnd.abc'],
  ]) {
    expect(associations.find((item) => item.ext.includes(ext!))?.mimeType).toBe(mime)
  }
})

it('the manifest has the install shortcuts', () => {
  const { shortcuts } = JSON.parse(
    readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
  ) as { shortcuts: { name: string; url: string }[] }
  expect(shortcuts.map((shortcut) => shortcut.url)).toEqual([
    './#/new/doc',
    './#/new/sheet',
    './#/new/slides',
    './#/new/design',
    './#/new/music',
  ])
  // each shortcut is a new link the app understands; no brand name of another suite
  for (const { name, url } of shortcuts) {
    expect(
      newRoute(readHashRoute(new URL(url, 'https://gladoffice.test/').hash))?.target,
      url,
    ).toBeDefined()
    expect(name).not.toMatch(/word|excel|powerpoint/i)
  }
})
