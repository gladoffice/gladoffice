// SPDX-License-Identifier: Apache-2.0
// A project's meta: the common metadata plus album and date (docs/format/gladaudio.md, The
// project's tags), its older fields and the minor it makes a file say.
import { describe, expect, it } from 'vitest'
import { decodeProject, projectBytes, readProject, writeProject } from '../src/project'
import { parseProjectJson, projectJsonText } from '../src/project-json'
import { editJson, twoTracks } from './project-helpers'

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

describe('a project meta', () => {
  it('meta keeps the common metadata, album and date through a save and an open', async () => {
    const bytes = await projectBytes(twoTracks(), { bits: 16, meta: META })
    const { info } = await decodeProject(await readProject(bytes))
    expect(info.meta).toEqual(META)
    const entries = await writeProject(twoTracks(), { bits: 16, meta: META })
    const json = new TextDecoder().decode(entries.get('project.json'))
    // the fields in the order of the field list, the block laid out as the rest of the file
    expect(Object.keys(JSON.parse(json).meta)).toEqual(Object.keys(META))
    expect(json).toContain('"minor": 1,')
  })

  it("an older meta's artist and comment open as an artist author and the description, and save as the new fields", () => {
    const { project } = parseProjectJson(
      minimal({ title: 'Old', artist: 'Ana', album: 'A', date: '1999', comment: 'take 2' }),
    )
    expect(project.meta).toEqual({
      title: 'Old',
      description: 'take 2',
      authors: [{ name: 'Ana', role: 'artist' }],
      album: 'A',
      date: '1999',
    })
    const text = projectJsonText(project)
    expect(text).not.toContain('"artist":')
    expect(text).not.toContain('"comment":')
    expect(text).toContain('"minor": 1')
    expect(parseProjectJson(text).project.meta).toEqual(project.meta)
    // a description already there wins over the older comment
    expect(
      parseProjectJson(minimal({ comment: 'old', description: 'new' }, 1)).project.meta,
    ).toEqual({ description: 'new' })
  })

  it('meta writes minor 1 only when it uses a field minor 0 did not have', () => {
    const at = (meta: unknown) => {
      const text = projectJsonText(parseProjectJson(minimal(meta)).project)
      return (JSON.parse(text) as { minor?: number }).minor
    }
    expect(at({ title: 'T', album: 'A', date: '2026' })).toBeUndefined()
    expect(at({})).toBeUndefined()
    expect(at({ title: '', album: '' })).toBeUndefined()
    for (const field of ['description', 'licenseText', 'source', 'license'])
      expect(at({ [field]: field === 'license' ? 'MIT' : 'x' })).toBe(1)
    expect(at({ keywords: ['k'] })).toBe(1)
    expect(at({ language: ['en'] })).toBe(1)
    expect(at({ authors: [{ name: 'A' }] })).toBe(1)
  })

  it('a malformed common field or an unknown key of meta or of an author is refused with its path', async () => {
    const bad = (meta: unknown) => () => parseProjectJson(minimal(meta, 1))
    expect(bad({ license: 'not a license!' })).toThrow('meta.license')
    expect(bad({ language: 'en' })).toThrow('meta.language')
    expect(bad({ authors: [{ name: '' }] })).toThrow('meta.authors[0].name')
    expect(bad({ authors: [{ name: 'A', email: 'a@b' }] })).toThrow('meta.authors[0].email')
    expect(bad({ composer: 'A' })).toThrow('meta.composer: unknown field')
    expect(bad({ album: 'x'.repeat(1001) })).toThrow('meta.album')
    // the writer refuses what the reader would refuse
    await expect(
      writeProject(twoTracks(), { bits: 16, meta: { license: 'not a license!' } }),
    ).rejects.toThrow('meta.license')
    // a newer minor's unknown meta key is ignored
    expect(parseProjectJson(minimal({ title: 'T', mood: 'calm' }, 9)).project.meta).toEqual({
      title: 'T',
    })
    // and a file of the project helpers with an older field still opens
    const entries = editJson(await writeProject(twoTracks(), { bits: 16 }), (j) => {
      j.meta = { artist: 'Ana' }
    })
    const { info } = await decodeProject(await readProject(entries))
    expect(info.meta).toEqual({ authors: [{ name: 'Ana', role: 'artist' }] })
  })
})
