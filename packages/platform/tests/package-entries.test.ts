// SPDX-License-Identifier: Apache-2.0
// The entries each package's reader reads: one copy for the folder save and the checkers
// (docs/spec/gladdoc.md, Ownership).
import { describe, expect, it } from 'vitest'
import { GLAD_MEDIA, ownedBy, PACKAGE_ENTRY } from '../src/package-entries'
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE } from '../src/zip-head'

describe('package entries', () => {
  it("a manifest owns the entries its package's reader reads, and no other", () => {
    const doc = ownedBy(GLADDOC_MIMETYPE, {
      parts: [{ file: 'body.gdt' }, { dir: 'comments' }, { entities: 'styles' }, null],
    })
    for (const path of [
      'mimetype',
      'document.json',
      'body.gdt',
      'comments/0001.gdt',
      'styles/Heading1.xml',
      'raw/0123456789abcdef.xml',
      'media/a.png',
    ])
      expect(doc(path), path).toBe(true)
    for (const path of ['notes.txt', 'comments/x.json', 'styles/a.gdt', 'raw/1.xml'])
      expect(doc(path), path).toBe(false)
    const sheet = ownedBy(GLADSHEET_MIMETYPE, {})
    expect(sheet('sheets/k3f9qa.gst')).toBe(true)
    expect(sheet('notes.txt')).toBe(false)
    expect(PACKAGE_ENTRY[GLADSHEET_MIMETYPE]!.test('workbook.json')).toBe(true)
    const glad = ownedBy(GLAD_MIMETYPE, {})
    expect(glad('pages/p1.json') && glad('media/0123456789abcdef.png')).toBe(true)
    expect(glad('media/cover.png') || glad('notes.txt')).toBe(false)
    expect(GLAD_MEDIA.test('media/0123456789abcdef.webp')).toBe(true)
    expect(ownedBy('application/zip', {})('mimetype')).toBe(false)
  })
})
