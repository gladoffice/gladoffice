// SPDX-License-Identifier: Apache-2.0
// What a folder save asks the .glad format (docs/spec/gladdoc.md, Ownership): the entries the
// previous design uses and whether the folder as the save leaves it opens, both from the
// design's JSON alone: no medium is read.
import { describe, expect, it } from 'vitest'
import { strToU8 } from 'fflate'
import {
  listingOf,
  PackageOverLimits,
  type PackageListing,
} from '@gladoffice/platform/package-entries'
import { gladEntries, gladFolderFormat, gladListedEntries, readGladEntries } from './glad-codec'
import { createDocument, createImage, createPage } from '../utils/factory'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

async function design() {
  const doc = createDocument({ name: 'Poster', width: 100, height: 100 })
  doc.pages[0]!.elements.push(createImage({ src: PNG }))
  return gladEntries(doc)
}

/** the listing of `entries`, recording each path read */
function recorded(entries: Map<string, Uint8Array>, reads: string[]): PackageListing {
  const listing = listingOf(entries)
  return { names: listing.names, read: (path) => (reads.push(path), listing.read(path)) }
}

describe('the .glad folder format', () => {
  it('a medium the design does not use is kept', async () => {
    const old = await design()
    const unused = 'media/0123456789abcdef.png'
    const listed = (await gladListedEntries(
      new Map(old).set(unused, new Uint8Array([1, 2, 3])).set('notes.txt', strToU8('mine')),
    ))!
    expect([...listed].sort()).toEqual([...old.keys()].sort())
  })

  it('a manifest its reader refuses owns nothing', async () => {
    for (const manifest of ['[]', '{}', 'not json'])
      expect(
        await gladListedEntries(new Map(await design()).set('document.json', strToU8(manifest))),
        manifest,
      ).toBeNull()
  })

  it('a kept file the reader would refuse, such as pages/notes.txt, refuses the save', async () => {
    const saved = await design()
    expect(await gladFolderFormat.refuses(listingOf(saved))).toBeUndefined()
    saved.set('pages/notes.txt', strToU8('mine'))
    expect(await gladFolderFormat.refuses(listingOf(saved))).toMatch(/pages\/notes\.txt/)
  })

  it('a manifest is checked as the reader checks it: format, schema and fields', async () => {
    const edits: ((json: Record<string, unknown>) => void)[] = [
      (json) => (json.format = 'other'),
      (json) => (json.schema = 0),
      (json) => (json.colour = 'red'),
      (json) => delete json.width,
    ]
    for (const edit of edits) {
      const entries = await design()
      const json = JSON.parse(new TextDecoder().decode(entries.get('document.json'))) as Record<
        string,
        unknown
      >
      edit(json)
      entries.set('document.json', strToU8(JSON.stringify(json)))
      await expect(readGladEntries(entries)).rejects.toThrow(/Not a valid/)
      expect(await gladListedEntries(entries), JSON.stringify(json)).toBeNull()
      expect(await gladFolderFormat.refuses(listingOf(entries))).toMatch(/Not a valid/)
    }
  })

  it('no medium is read: only the manifest and the pages', async () => {
    const entries = await design()
    const reads: string[] = []
    expect(await gladFolderFormat.listedEntries(recorded(entries, reads))).not.toBeNull()
    await gladFolderFormat.refuses(recorded(entries, reads))
    expect(reads.length).toBeGreaterThan(0)
    expect(reads.filter((path) => path.startsWith('media/'))).toEqual([])
  })

  it('pages over the limits by their listed sizes are refused before any is read', async () => {
    const doc = createDocument({ name: 'Big', width: 100, height: 100 })
    doc.pages.push(createPage(), createPage())
    const entries = await gladEntries(doc)
    const pages = [...entries.keys()].filter((path) => path.startsWith('pages/'))
    expect(pages).toHaveLength(3)
    const reads: string[] = []
    const listing = (): PackageListing => ({
      ...recorded(entries, reads),
      size: (path) =>
        path.startsWith('pages/')
          ? Promise.resolve(750 * 1024 ** 2)
          : entries.get(path)?.byteLength,
    })
    await expect(gladFolderFormat.listedEntries(listing())).rejects.toBeInstanceOf(
      PackageOverLimits,
    )
    expect(await gladFolderFormat.refuses(listing())).toMatch(/larger than its reader opens/)
    expect(reads.filter((path) => path.startsWith('pages/'))).toEqual([])
  })
})
