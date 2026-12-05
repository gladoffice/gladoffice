// SPDX-License-Identifier: Apache-2.0
// A project's meta: the common metadata plus album and date (docs/format/gladaudio.md, The
// project's tags).
import { describe, expect, it } from 'vitest'
import { decodeProject, projectBytes, readProject, writeProject } from '../src/project'
import { parseProjectJson, projectJsonText } from '../src/project-json'
import type { ProjectMeta } from '../src/project-meta'
import { twoTracks } from './project-helpers'

const META = {
  title: 'Interview',
  description: 'The second take',
  keywords: ['talk', 'radio'],
  authors: [{ name: 'Ana Löw', role: 'artist' }, { name: 'Bo' }],
  license: 'CC-BY-4.0',
  licenseText: 'Ask first',
  source: 'https://example.com/talks',
  language: ['de', 'en'],
  album: 'Talks',
  date: '2026-12-02',
}

const minimal = (meta: unknown, minor?: number) =>
  JSON.stringify({
    format: 'gladaudio',
    schema: 1,
    ...(minor !== undefined ? { minor } : {}),
    sampleRate: 48000,
    channels: 1,
    meta,
    sources: [],
    tracks: [],
  })

/** the two-track project with these tags, set as the editor sets them */
function tagged(meta: ProjectMeta) {
  const doc = twoTracks()
  doc.setMeta(meta)
  return doc
}

describe('a project meta', () => {
  it('meta keeps the common metadata, album and date through a save and an open', async () => {
    const bytes = await projectBytes(tagged(META), { bits: 16 })
    const { doc, info } = await decodeProject(await readProject(bytes))
    expect(doc.meta).toEqual(META)
    expect(info).toEqual({ bits: 16 })
    // opened, the tags are the document's as it is on disk: no unsaved change, no undo step
    expect(doc.dirty).toBe(false)
    expect(doc.canUndo).toBe(false)
    const entries = await writeProject(tagged(META), { bits: 16 })
    const json = new TextDecoder().decode(entries.get('project.json'))
    // the fields in the order of the field list; the version stays 1.0
    expect(Object.keys(JSON.parse(json).meta)).toEqual(Object.keys(META))
    expect(json).not.toContain('"minor"')
    // empty values are left out, and an empty block is no block
    const empty = projectJsonText(parseProjectJson(minimal({ title: '', keywords: [] })).project)
    expect(empty).not.toContain('"meta"')
  })

  it('a malformed common field or an unknown key of meta or of an author is refused with its path', async () => {
    const bad = (meta: unknown) => () => parseProjectJson(minimal(meta))
    expect(bad({ license: 'not a license!' })).toThrow('meta.license')
    expect(bad({ language: 'en' })).toThrow('meta.language')
    expect(bad({ authors: [{ name: '' }] })).toThrow('meta.authors[0].name')
    expect(bad({ authors: [{ name: 'A', email: 'a@b' }] })).toThrow('meta.authors[0].email')
    expect(bad({ composer: 'A' })).toThrow('meta.composer: unknown field')
    // the draft's artist and comment are not fields of the format
    expect(bad({ artist: 'Ana' })).toThrow('meta.artist: unknown field')
    expect(bad({ comment: 'take 2' })).toThrow('meta.comment: unknown field')
    expect(bad({ album: 'x'.repeat(1001) })).toThrow('meta.album')
    // review r6: counted in UTF-16 units, as a sound file's tags count them
    expect(bad({ date: '\u{1F3B5}'.repeat(750) })).toThrow('meta.date: longer than 1000 UTF-16')
    expect(parseProjectJson(minimal({ album: '\u{1F3B5}'.repeat(500) })).project.meta).toEqual({
      album: '\u{1F3B5}'.repeat(500),
    })
    // the writer refuses what the reader would refuse
    await expect(writeProject(tagged({ license: 'not a license!' }), { bits: 16 })).rejects.toThrow(
      'meta.license',
    )
    // a newer minor's unknown meta key is ignored
    expect(parseProjectJson(minimal({ title: 'T', mood: 'calm' }, 9)).project.meta).toEqual({
      title: 'T',
    })
  })
})
