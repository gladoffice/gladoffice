// SPDX-License-Identifier: Apache-2.0
// Unknown keys inside a field and entries that are not part of the package (docs/format/
// glad.md, Unknown keys inside a field; Validation): kept or left out, and always named.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { readGlad, writeGlad } from './glad-package'
import { newNotes } from './glad-files'
import { unknownNestedKeys } from './glad-nested'
import { parseGladModel, serializeDoc } from './gladoffice-file'
import { createDocument, createText } from '../utils/factory'
import type { ArtboardDocument } from '../types'

/** the package with `edit` applied to its unpacked JSON entries */
async function edited(
  doc: ArtboardDocument,
  edit: (json: Record<string, any>) => void,
  extra: Zippable = {},
): Promise<Uint8Array> {
  const entries = unzipSync(await writeGlad(doc))
  const json: Record<string, any> = {}
  for (const name of Object.keys(entries))
    if (name.endsWith('.json')) json[name] = JSON.parse(strFromU8(entries[name]!))
  edit(json)
  const zippable: Zippable = {}
  for (const [name, bytes] of Object.entries(entries))
    zippable[name] = [json[name] ? strToU8(JSON.stringify(json[name])) : bytes, { level: 0 }]
  return zipSync({ ...zippable, ...extra })
}

function video(): ArtboardDocument {
  const doc = createDocument({ name: 'Clip', width: 640, height: 360 })
  doc.kind = 'video'
  doc.pages[0]!.elements.push({
    ...createText({ text: 'Hello' }),
    animation: { effect: 'fade', duration: 400, delay: 0, trigger: 'auto', order: 0 },
  })
  doc.pages[0]!.transition = { effect: 'fade', duration: 500 }
  doc.captions = { cues: [{ id: 'c1', start: 0, end: 1000, text: 'Hello' }] }
  return doc
}

describe('.glad unknown keys inside a field', () => {
  it('a key inside a field the format does not define is kept, written back and named', async () => {
    const bytes = await edited(video(), (json) => {
      const page = Object.entries(json).find(([name]) => name.startsWith('pages/'))![1]
      page.elements[0].animation.glow = 2
      page.transition.wobble = true
      json['document.json'].captions.cues[0].lang = 'fr'
    })
    const notes = newNotes()
    const doc = await readGlad(bytes, notes)
    expect(notes.unknown).toEqual([
      'document.json: captions.cues[0].lang',
      expect.stringMatching(/^pages\/.+\.json: transition\.wobble$/),
      expect.stringMatching(/^pages\/.+\.json: elements\[0\]\.animation\.glow$/),
    ])
    // nothing else was reset, and the keys survive a save
    expect(notes.resets).toEqual([])
    const again = newNotes()
    const saved = await readGlad(await writeGlad(doc), again)
    expect(again.unknown).toHaveLength(3)
    expect((saved.captions!.cues[0] as unknown as Record<string, unknown>).lang).toBe('fr')
  })

  it('a document with only the keys the format defines has none', async () => {
    const notes = newNotes()
    await readGlad(await writeGlad(video()), notes)
    expect(notes.unknown).toEqual([])
    expect(notes.extra).toEqual([])
  })

  it('a file with very many unknown keys still opens: the first thousand are named, the rest counted', () => {
    const raw = JSON.parse(serializeDoc(video()))
    const animation = raw.pages[0].elements[0].animation
    for (let n = 0; n < 150_000; n++) animation[`k${n}`] = 1
    const notes = newNotes()
    expect(() => parseGladModel(raw, { notes })).not.toThrow()
    expect(notes.unknown).toHaveLength(1001)
    expect(notes.unknown!.at(-1)).toBe(
      '(and 149000 more keys inside fields the format does not define)',
    )
  })

  it('maps, extensions and elements of an unknown type are not looked into', () => {
    const doc = video() as unknown as Record<string, any>
    doc.extensions = { 'com.example': { anything: 1 } }
    doc.pages[0].elements[0].animation.params = { anyName: 1 }
    doc.pages[0].elements.push({ type: 'hologram', x: 0, y: 0, width: 1, height: 1, beam: {} })
    expect(unknownNestedKeys(doc)).toEqual([])
  })

  it('a key of an embedded font face is dropped when the file opens, and named', () => {
    // a face's `weight` is reserved for a later minor (glad.md, Embedded fonts)
    const raw = JSON.parse(serializeDoc(createDocument({ name: 'F', width: 10, height: 10 })))
    const src = 'data:font/ttf;base64,AAEAAA=='
    raw.fonts = { embed: true, files: [{ family: 'Inter', style: 'regular', src, weight: 300 }] }
    const notes = newNotes()
    const doc = parseGladModel(raw, { notes })
    expect(doc.fonts?.files).toEqual([{ family: 'Inter', style: 'regular', src }])
    expect(notes.resets).toEqual(['fonts.files[0].weight: 300 was dropped'])
  })
})

describe('.glad entries that are not part of the package', () => {
  it('a file someone put in the package is named: a save leaves it out', async () => {
    const bytes = await edited(video(), () => {}, {
      'notes.txt': [strToU8('to do'), { level: 0 }],
      'media/0123456789abcdef.png': [new Uint8Array([1, 2, 3]), { level: 0 }],
    })
    const notes = newNotes()
    const doc = await readGlad(bytes, notes)
    expect(notes.extra?.sort()).toEqual(['media/0123456789abcdef.png', 'notes.txt'])
    expect(Object.keys(unzipSync(await writeGlad(doc)))).not.toContain('notes.txt')
  })
})
