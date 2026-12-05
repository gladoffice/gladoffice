// SPDX-License-Identifier: Apache-2.0
// What a folder save asks the .gladdoc format (docs/spec/gladdoc.md, Ownership): the entries
// the previous package lists, read with the real reader (owned.test.ts), and whether the
// folder as the save leaves it opens.
import { readFileSync } from 'node:fs'
import { strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { listingOf, PackageOverLimits } from '@gladoffice/platform/package-entries'
import {
  checkGladdoc,
  docxToGladdoc,
  gladdocFolderFormat,
  gladdocListedEntries,
} from '../src/index'

const files = () =>
  docxToGladdoc(
    new Uint8Array(
      readFileSync(new URL('../../../fixtures/docs/01-styles-headings.docx', import.meta.url)),
    ),
  )

describe('the .gladdoc folder format', () => {
  it('a manifest its reader refuses owns nothing', () => {
    for (const manifest of ['[]', '{}', '{"parts":{}}', 'not json'])
      expect(
        gladdocListedEntries(new Map(files()).set('document.json', strToU8(manifest))),
        manifest,
      ).toBeNull()
  })

  it('the folder as a save leaves it opens, and a broken one is refused', async () => {
    const saved = new Map(files()).set('notes.txt', strToU8('mine'))
    expect(await gladdocFolderFormat.refuses(listingOf(saved))).toBeUndefined()
    saved.set('document.json', strToU8('[]'))
    expect(await gladdocFolderFormat.refuses(listingOf(saved))).toMatch(/document\.json/)
  })

  it('a raw fragment is owned when a block names it as the decoder reads it, never by prose', () => {
    const entries = new Map(files())
    const raws = [...entries.keys()].filter((path) => path.startsWith('raw/'))
    const listed = gladdocListedEntries(entries)!
    for (const path of raws) expect(listed.has(path), path).toBe(true)
    // a sentence that only looks like a reference, beside a fragment of that name
    const body = new TextDecoder().decode(entries.get('text/document.gdt'))
    entries.set(
      'text/document.gdt',
      strToU8(
        `${body.trimEnd()}\n0a1b2c3d p | Example x=0123456789abcdef and {x=fedcba9876543210}\n`,
      ),
    )
    entries.set('raw/0123456789abcdef.xml', strToU8('<w:r/>'))
    entries.set('raw/fedcba9876543210.xml', strToU8('<w:r/>'))
    const prose = gladdocListedEntries(entries)!
    expect(prose.has('raw/0123456789abcdef.xml')).toBe(false)
    expect(prose.has('raw/fedcba9876543210.xml')).toBe(false)
    for (const path of raws) expect(prose.has(path), path).toBe(true)
  })

  it('a sentence that looks like a raw reference never refuses open or save', async () => {
    const entries = new Map(files())
    const body = new TextDecoder().decode(entries.get('text/document.gdt'))
    entries.set(
      'text/document.gdt',
      strToU8(
        `${body.trimEnd()}\n0a1b2c3d p | Example x=0123456789abcdef and {x=fedcba9876543210}\n`,
      ),
    )
    expect(checkGladdoc(entries).filter((issue) => issue.severity === 'error')).toEqual([])
    expect(await gladdocFolderFormat.refuses(listingOf(entries))).toBeUndefined()
    // a real reference to a fragment that is not there still refuses, at its block's line
    const raw = [...entries.keys()].find((path) => path.startsWith('raw/'))!
    entries.delete(raw)
    expect(checkGladdoc(entries)).toContainEqual(
      expect.objectContaining({ code: 'missing', message: `no entry ${raw}` }),
    )
  })

  it('a file the reader does not read is no reference source of the check', async () => {
    // a kept note naming a picture the document no longer has (a save removed it)
    const saved = new Map(files()).set('notes.txt', strToU8('see media/0123456789abcdef.png'))
    expect(await gladdocFolderFormat.refuses(listingOf(saved))).toBeUndefined()
    // and it opens: the reader's own check does not read the note either
    expect(checkGladdoc(saved).filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('a malformed media name refuses the folder: only an unread hash is skipped', async () => {
    const saved = new Map(files()).set('media/cover.png', strToU8('png'))
    expect(await gladdocFolderFormat.refuses(listingOf(saved))).toMatch(/media\/cover\.png/)
    const hashed = new Map(files()).set('media/0123456789abcdef.png', strToU8('png'))
    expect(await gladdocFolderFormat.refuses(listingOf(hashed))).toBeUndefined()
  })

  it('a raw fragment no block names is never read, owned or scanned for conflicts', async () => {
    const stale = 'raw/aaaaaaaaaaaaaaaa.xml'
    const entries = new Map(files()).set(stale, strToU8('<<<<<<< HEAD\n<w:p/>\n'))
    const listing = listingOf(entries)
    const reads: string[] = []
    const guarded = {
      names: listing.names,
      read: (p: string) => {
        reads.push(p)
        if (p === stale) throw new Error('unreadable')
        return listing.read(p)
      },
    }
    expect((await gladdocFolderFormat.listedEntries(guarded))?.has(stale)).toBe(false)
    expect(await gladdocFolderFormat.refuses(guarded)).toBeUndefined()
    expect(reads).not.toContain(stale)
  })

  it('an unused medium of any listed size never refuses ownership: only what is read is held to the limits', async () => {
    const unused = 'media/0123456789abcdef.png'
    const entries = new Map(files()).set(unused, strToU8('x'))
    const listing = listingOf(entries)
    const sized = {
      ...listing,
      size: (p: string) => (p === unused ? 257 * 1024 ** 2 : 10),
    }
    const owned = await gladdocFolderFormat.listedEntries(sized)
    expect(owned?.has('document.json')).toBe(true)
    expect(owned?.has(unused)).toBe(false)
  })

  it('the files its reader reads are held to the total by their listed sizes before any is read', async () => {
    const entries = new Map(files())
    const listing = listingOf(entries)
    const reads: string[] = []
    // every part 200 MiB by its listing: over a .gladdoc's 512 MiB in all, each under 256 MiB
    const sized = {
      names: listing.names,
      size: (p: string) => (p.startsWith('parts/') ? 200 * 1024 ** 2 : 10),
      read: (p: string) => (reads.push(p), listing.read(p)),
    }
    expect(listing.names.filter((p) => p.startsWith('parts/')).length).toBeGreaterThan(2)
    await expect(gladdocFolderFormat.listedEntries(sized)).rejects.toBeInstanceOf(PackageOverLimits)
    expect(await gladdocFolderFormat.refuses(sized)).toMatch(/larger than|limit/i)
    expect(reads.filter((p) => p !== 'document.json')).toEqual([])
  })

  it('no medium is read: only the text entries', async () => {
    const entries = docxToGladdoc(
      new Uint8Array(
        readFileSync(new URL('../../../fixtures/docs/06-images-inline.docx', import.meta.url)),
      ),
    )
    expect([...entries.keys()].some((path) => path.startsWith('media/'))).toBe(true)
    const reads: string[] = []
    const listing = listingOf(entries)
    const recorded = { names: listing.names, read: (p: string) => (reads.push(p), listing.read(p)) }
    expect(await gladdocFolderFormat.listedEntries(recorded)).not.toBeNull()
    expect(await gladdocFolderFormat.refuses(recorded)).toBeUndefined()
    expect(reads.filter((path) => path.startsWith('media/'))).toEqual([])
  })
})
