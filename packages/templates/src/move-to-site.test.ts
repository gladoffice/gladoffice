// SPDX-License-Identifier: MIT
// tools/images/move-to-site.mjs (docs/spec/architecture.md, Pictures site): pictures move
// to another picture site by taking its prefix; only their names change.
import { describe, expect, it } from 'vitest'
import { NAME_TABLES, renameStrings, siteName } from '../tools/images/move-to-site.mjs'

describe('moving pictures to another picture site', () => {
  it('moves pictures to another site, renaming only names', () => {
    const manifest = `{
  "assets": {
    "keep.webp": { "kind": "photo", "prompt": "unlike sea.webp" },
    "sea.webp": { "kind": "illustration", "prompt": "a sea, as sea.webp was", "derivedFrom": "src/sea-original.webp" },
    "sea-cut.webp": { "kind": "illustration", "derivedFrom": "sea.webp" }
  }
}
`
    const map = { 'sea.webp': 'img1-sea.webp', 'sea-cut.webp': 'img1-sea-cut.webp' }
    const out = renameStrings(manifest, map)
    // the keys and a value that is a name; prose and other strings stay; no other byte moves
    expect(JSON.parse(out).assets).toEqual({
      'keep.webp': { kind: 'photo', prompt: 'unlike sea.webp' },
      'img1-sea.webp': {
        kind: 'illustration',
        prompt: 'a sea, as sea.webp was',
        derivedFrom: 'src/sea-original.webp',
      },
      'img1-sea-cut.webp': { kind: 'illustration', derivedFrom: 'img1-sea.webp' },
    })
    expect(out.split('\n').length).toBe(manifest.split('\n').length)
    const template = '{"elements":[{"src":"asset:sea.webp"},{"src":"asset:keep.webp"}]}'
    const assets = Object.fromEntries(
      Object.entries(map).map(([from, to]) => [`asset:${from}`, `asset:${to}`]),
    )
    expect(renameStrings(template, assets)).toBe(
      '{"elements":[{"src":"asset:img1-sea.webp"},{"src":"asset:keep.webp"}]}',
    )
  })

  it('renames the pictures in every table keyed by picture name, exclusions and subjects too', () => {
    expect(NAME_TABLES).toEqual([
      'assets/manifest.json',
      'assets/library.json',
      'assets/library-exclude.json',
      '../stylepick/data/picture-subjects.json',
    ])
    const exclude = '{\n  "sea.webp": "poster-x-g1: the paper grain of sea.webp is painted in"\n}\n'
    expect(JSON.parse(renameStrings(exclude, { 'sea.webp': 'img1-sea.webp' }))).toEqual({
      'img1-sea.webp': 'poster-x-g1: the paper grain of sea.webp is painted in',
    })
  })

  it('names a picture for a site and refuses one that is already on a site', () => {
    expect(siteName('sea.webp', 1)).toBe('img1-sea.webp')
    expect(siteName('sea.webp', 2)).toBe('img2-sea.webp')
    expect(() => siteName('img1-sea.webp', 2)).toThrow(/already on picture site 1/)
    expect(() => siteName('sea.webp', 0)).toThrow(/site 1 or above/)
  })
})
