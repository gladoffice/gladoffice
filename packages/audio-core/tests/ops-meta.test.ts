// SPDX-License-Identifier: Apache-2.0
// The catalogue's setDocumentInfo (docs/spec/audio.md, AI): the project's tags as an edit of
// the document, shared by the editor, the in-app agent, a live tab and the CLI.
import { describe, expect, it } from 'vitest'
import { describeAudio } from '../src/inspect'
import type { AudioDoc } from '../src/model'
import { applyAudioOpsSync as applySync, prepareAudioOps } from '../src/ops'
import { audioOpCatalogBody } from '../src/ops-catalog'
import * as info from '../src/ops-meta'
import { twoTracks } from './project-helpers'

const op = (fields: Record<string, unknown>) => ({ op: 'setDocumentInfo', ...fields })
/** a batch with the op's code loaded, as `prepareAudioOps` loads it */
const applyAudioOpsSync = (doc: AudioDoc, ops: readonly unknown[]) =>
  applySync(doc, ops, {}, { info })

describe('setDocumentInfo in the audio catalogue', () => {
  it('setDocumentInfo sets the tags as one undo step the editor undoes and redoes', () => {
    const doc = twoTracks()
    const tracks = doc.tracks
    const r = applyAudioOpsSync(doc, [
      op({ title: 'Interview', authors: [{ name: 'Ana', role: 'artist' }], album: 'Talks' }),
      op({ keywords: ['radio'], date: '2026-12-02' }),
    ])
    expect('failure' in r).toBe(false)
    expect(doc.meta).toEqual({
      title: 'Interview',
      keywords: ['radio'],
      authors: [{ name: 'Ana', role: 'artist' }],
      album: 'Talks',
      date: '2026-12-02',
    })
    // the sound is untouched, the document unsaved
    expect(doc.tracks).toBe(tracks)
    expect(doc.dirty).toBe(true)
    // "" and [] remove a field, the others stay
    applyAudioOpsSync(doc, [op({ album: '', keywords: [] })])
    expect(doc.meta).toEqual({
      title: 'Interview',
      authors: [{ name: 'Ana', role: 'artist' }],
      date: '2026-12-02',
    })
    // each batch is one undo step
    doc.undo()
    expect(doc.meta.album).toBe('Talks')
    doc.undo()
    expect(doc.meta).toEqual({})
    expect(doc.dirty).toBe(false)
    doc.redo()
    expect(doc.meta.title).toBe('Interview')
    // the catalogue lists it in its own group
    const body = audioOpCatalogBody()
    expect(body.groups.find((g) => g.name === 'info')?.ops).toEqual(['setDocumentInfo'])
    expect(
      Object.keys(body.ops.find((e) => e.op === 'setDocumentInfo')!.schema!.properties!),
    ).toEqual([
      'op',
      'title',
      'description',
      'keywords',
      'authors',
      'license',
      'licenseText',
      'source',
      'language',
      'album',
      'date',
    ])
  })

  it("setDocumentInfo refuses what every domain's setDocumentInfo refuses", () => {
    const doc = twoTracks()
    const refused = (fields: Record<string, unknown>) => {
      const r = applyAudioOpsSync(doc, [op(fields)])
      if (!('failure' in r)) throw new Error('not refused')
      return r.failure
    }
    expect(refused({ license: 'not a license!' }).error).toContain('license')
    expect(refused({ language: ['not a tag!'] }).error).toContain('language')
    expect(refused({ authors: [{ name: 'A', mail: 'a' }] }).error).toContain('mail')
    expect(refused({ company: 'Acme' }).error).toContain('company')
    expect(refused({ artist: 'Ana' }).error).toContain('artist')
    expect(refused({ album: 'x'.repeat(1001) }).error).toContain('album')
    expect(refused({ date: 2026 }).error).toContain('date')
    expect(refused({}).error).toContain('give at least one')
    // the shared check's types: a list is no title, a string is no author list
    expect(refused({ title: [] }).error).toContain('title')
    expect(refused({ authors: '' }).error).toContain('authors')
    // a sound's own fields hold no character a tag cannot store
    expect(refused({ album: 'Side\u0000B' }).error).toContain('album')
    // nothing changed: a refused batch is no undo step
    expect(doc.meta).toEqual({})
    expect(doc.canUndo).toBe(false)
  })

  it('a batch loads the code of setDocumentInfo only when it has the op', async () => {
    const plain = await prepareAudioOps([{ op: 'setTrack', name: 'A' }])
    expect('modules' in plain && plain.modules.info).toBeUndefined()
    const batch = await prepareAudioOps([op({ title: 'T' })])
    expect('modules' in batch && batch.modules.info?.applyMetaOp).toBe(info.applyMetaOp)
    // the refusal still lists every field, though the first open holds none of them
    const refused = await prepareAudioOps([op({ licence: 'MIT' })])
    expect('failure' in refused && refused.failure.usage).toMatch(/^Usage: .*licenseText.*album/)
    // without its code the op is refused, never run unchecked
    const doc = twoTracks()
    const r = applySync(doc, [op({ title: 'T' })])
    expect('failure' in r && r.failure.error).toBe('setDocumentInfo is not loaded')
    expect(doc.meta).toEqual({})
  })

  it("the agent's view of the document gives the tags", () => {
    const doc = twoTracks()
    expect(describeAudio(doc).meta).toBeUndefined()
    applyAudioOpsSync(doc, [op({ title: 'Interview', license: 'CC0-1.0' })])
    expect(describeAudio(doc).meta).toEqual({ title: 'Interview', license: 'CC0-1.0' })
  })

  it('a read-only project refuses setDocumentInfo', () => {
    const doc = twoTracks()
    doc.readOnly = true
    const r = applyAudioOpsSync(doc, [op({ title: 'T' })])
    expect('failure' in r && r.failure.error).toContain('read-only')
    expect(doc.meta).toEqual({})
  })

  it('a sound whose Info is locked refuses setDocumentInfo and says why, and takes every other edit', () => {
    const doc = twoTracks()
    doc.infoLocked = 'its ID3 tag uses unsynchronisation'
    const r = applyAudioOpsSync(doc, [op({ title: 'T' })])
    expect('failure' in r && r.failure.error).toMatch(/unsynchronisation/)
    expect(doc.meta).toEqual({})
    expect(doc.canUndo).toBe(false)
    expect(describeAudio(doc).infoLocked).toBe('its ID3 tag uses unsynchronisation')
    expect('failure' in applyAudioOpsSync(doc, [{ op: 'setTrack', name: 'A' }])).toBe(false)
  })

  it('setDocumentInfo is refused whole when the sound file cannot take all of it', () => {
    // review r6: never a title saved and the source silently left out
    const doc = twoTracks()
    doc.infoCheck = (meta) => (meta.source ? 'its tags cannot hold source as asked' : undefined)
    const r = applyAudioOpsSync(doc, [op({ title: 'T', source: 'https://example.com' })])
    expect('failure' in r && r.failure.error).toMatch(/source/)
    expect(doc.meta).toEqual({})
    expect('failure' in applyAudioOpsSync(doc, [op({ title: 'T' })])).toBe(false)
    expect(doc.meta).toEqual({ title: 'T' })
  })

  it("a sound's own fields are limited in UTF-16 units, as the reader cuts them", () => {
    // review r5: 750 musical notes are 1,500 units, cut to 500 notes on reopen
    const doc = twoTracks()
    const r = applyAudioOpsSync(doc, [op({ album: '\u{1F3B5}'.repeat(750) })])
    expect('failure' in r && r.failure.error).toContain('album')
    expect('failure' in applyAudioOpsSync(doc, [op({ album: '\u{1F3B5}'.repeat(500) })])).toBe(
      false,
    )
  })
})
