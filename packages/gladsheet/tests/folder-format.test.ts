// SPDX-License-Identifier: Apache-2.0
// What a folder save asks the .gladsheet format (docs/spec/gladdoc.md, Ownership): the entries
// the previous package lists, read with the real reader (owned.test.ts), and whether the
// folder as the save leaves it opens.
import { enc } from '@gladoffice/gladformat'
import { describe, expect, it } from 'vitest'
import { listingOf } from '@gladoffice/platform/package-entries'
import {
  checkGladsheet,
  gladsheetFolderFormat,
  gladsheetListedEntries,
  xlsxToGladsheet,
} from '../src/index'
import { orders, xlsxOf } from './book'

const book = () => xlsxToGladsheet(xlsxOf(orders({ rows: 6 })))

describe('the .gladsheet folder format', () => {
  it('a manifest its reader refuses owns nothing', () => {
    for (const manifest of ['[]', '{}', '{"format":"other"}', 'not json'])
      expect(
        gladsheetListedEntries(new Map(book()).set('workbook.json', enc(manifest))),
        manifest,
      ).toBeNull()
  })

  it('the folder as a save leaves it opens, and a broken one is refused', async () => {
    const saved = new Map(book()).set('notes.txt', enc('mine'))
    expect(await gladsheetFolderFormat.refuses(listingOf(saved))).toBeUndefined()
    saved.set('workbook.json', enc('[]'))
    expect(await gladsheetFolderFormat.refuses(listingOf(saved))).toMatch(/workbook\.json/)
  })

  it('only the manifest and the text entries its reader reads are read', async () => {
    const saved = new Map(book()).set('notes.txt', enc('mine')).set('big/log.txt', enc('x'))
    const listing = listingOf(saved)
    const reads: string[] = []
    const recorded = { names: listing.names, read: (p: string) => (reads.push(p), listing.read(p)) }
    expect(await gladsheetFolderFormat.listedEntries(recorded)).not.toBeNull()
    expect(await gladsheetFolderFormat.refuses(recorded)).toBeUndefined()
    expect(reads).not.toContain('notes.txt')
    expect(reads).not.toContain('big/log.txt')
    expect(reads).toContain('workbook.json')
  })

  it('a cache of a sheet that is not there is never read, owned or scanned for conflicts', async () => {
    // `zzzzzz` is a well-formed sheet id no sheet of the book has
    const stale = 'cache/zzzzzz.tsv'
    const saved = new Map(book()).set(stale, enc('<<<<<<< HEAD\nA1\tn\t1\n'))
    expect([...saved.keys()].some((p) => p === 'sheets/zzzzzz.gst')).toBe(false)
    const listing = listingOf(saved)
    const reads: string[] = []
    const guarded = {
      names: listing.names,
      read: (p: string) => {
        reads.push(p)
        if (p === stale) throw new Error('unreadable')
        return listing.read(p)
      },
    }
    expect((await gladsheetFolderFormat.listedEntries(guarded))?.has(stale)).toBe(false)
    expect(await gladsheetFolderFormat.refuses(guarded)).toBeUndefined()
    expect(reads).not.toContain(stale)
  })

  it('a conflict-marker line in a note beside the workbook never refuses it', () => {
    const saved = new Map(book()).set('notes.txt', enc('Summary\n=======\n'))
    expect(checkGladsheet(saved).filter((issue) => issue.severity === 'error')).toEqual([])
  })
})
