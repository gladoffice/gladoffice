// SPDX-License-Identifier: MIT
// The image library's medium (IMAGES.md §12, `medium`): where it comes from, the browser index,
// the browser's filter and picture_search.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MEDIUM_GROUPS,
  PICTURE_MEDIUMS,
  checkLibrary,
  mediumGroup,
  derivedFields,
  libraryIndex,
  ruleMedium,
  styleMediumsOf,
  type IndexHead,
  type IndexRow,
  type LibraryRecord,
} from '../scripts/picture-records.mjs'
import { librarySources } from '../scripts/build-library.mjs'
import { decode, searchPictures, type DescribedEntry } from './picture-search'
import { sidecarMedium } from '../tools/images/lib.mjs'
import { mergeMediumLabels, serializeMediumLabels } from '../tools/images/import-medium-labels.mjs'
import { typicalRecord } from '../tools/images/import-typical-pictures.mjs'
import { slotRecord } from '../tools/images/import-slot-pictures.mjs'

const asset = (extra: Record<string, unknown> = {}) => ({
  kind: 'illustration',
  width: 300,
  height: 200,
  bytes: 3,
  prompt: 'A watercolour painting. Subject: a teapot on a table.',
  ...extra,
})

describe('where a medium comes from', () => {
  it('the medium comes from the manifest, then the reviewed labels, then the rules', () => {
    const mediums = { 'p.webp': 'woodcut-or-linocut' }
    // the manifest's medium wins over a label and the rules
    expect(
      derivedFields('p.webp', asset({ medium: 'pixel-art' }), undefined, { mediums }).medium,
    ).toBe('pixel-art')
    // a reviewed label wins over the rules
    expect(derivedFields('p.webp', asset(), undefined, { mediums }).medium).toBe(
      'woodcut-or-linocut',
    )
    // the rules last: the prompt names watercolour
    expect(derivedFields('p.webp', asset(), undefined, {}).medium).toBe('watercolour')
    // none of them: unset, and the record has no medium field
    expect(
      derivedFields('p.webp', asset({ prompt: 'Subject: a teapot.' }), undefined, {}),
    ).not.toHaveProperty('medium')
  })

  it('the medium is one of the 13 ids, each in one of the 8 filter groups, and the reviewed labels are checked', () => {
    expect(PICTURE_MEDIUMS).toHaveLength(13)
    expect(MEDIUM_GROUPS).toEqual([
      'photo',
      '3d',
      'painted',
      'drawn',
      'print',
      'vector',
      'collage',
      'other',
    ])
    for (const medium of PICTURE_MEDIUMS) expect(MEDIUM_GROUPS).toContain(mediumGroup(medium))
    expect(mediumGroup('gouache-or-painted')).toBe('painted')
    expect(mediumGroup('pixel-art')).toBe('vector')
    expect(mediumGroup(undefined)).toBeUndefined()
    const manifest = { 'p.webp': asset() }
    const errors = checkLibrary(manifest, { version: 1, measure: 1, pictures: {} }, new Map(), {
      measure: 1,
      mediums: { 'p.webp': 'crayon', 'gone.webp': 'photo' },
    })
    expect(errors).toContain('assets/picture-mediums.json: "p.webp" has unknown medium "crayon"')
    expect(errors).toContain('assets/picture-mediums.json: no such picture "gone.webp"')
  })

  it('the reviewed medium labels file exists and names known mediums', () => {
    const labels = librarySources().mediums
    for (const medium of Object.values(labels)) expect(PICTURE_MEDIUMS).toContain(medium)
  })

  it('the medium rules: svg, style samples, photographs and prompt words', () => {
    const styles = styleMediumsOf([
      { id: 'woodcut', category: 'printmaking/relief-print' },
      { id: 'photo-editorial', category: 'photography/light-and-genre' },
      { id: 'lowpoly', category: 'digital-internet/vector-3d' },
      { id: 'art-deco', category: 'art-movements/early-modernism' },
    ])
    expect(styles).toEqual({
      woodcut: 'woodcut-or-linocut',
      'photo-editorial': 'photo',
      lowpoly: '3d-render',
    })
    // an SVG file is flat vector, whatever its prompt says
    expect(ruleMedium('leaf.svg', { kind: 'illustration', prompt: 'a watercolour' })).toBe(
      'flat-vector',
    )
    // a style sample takes its style's medium; a style without one falls to its prompt
    expect(ruleMedium('woodcut--still.webp', { kind: 'illustration' }, styles)).toBe(
      'woodcut-or-linocut',
    )
    expect(ruleMedium('img2-lowpoly--scene.webp', { kind: 'illustration' }, styles)).toBe(
      '3d-render',
    )
    expect(ruleMedium('art-deco--still.webp', { kind: 'illustration' }, styles)).toBeUndefined()
    // a photo whose prompt names a photograph; an illustration naming one is not a photo
    expect(ruleMedium('a.webp', { kind: 'photo', prompt: 'Editorial photograph of a desk.' })).toBe(
      'photo',
    )
    expect(ruleMedium('a.webp', { kind: 'photo', prompt: 'A desk at dawn.' })).toBeUndefined()
    expect(
      ruleMedium('a.webp', { kind: 'illustration', prompt: 'A photo-booth strip.' }),
    ).toBeUndefined()
    // the medium word the prompt names first
    const word = (prompt: string) => ruleMedium('a.webp', { kind: 'illustration', prompt })
    expect(word('Risograph print in two inks, with collage scraps.')).toBe(
      'risograph-or-screenprint',
    )
    expect(word('Paper-cut layers over a linocut texture.')).toBe('paper-cut-or-collage')
    expect(word('Pixel art of a castle.')).toBe('pixel-art')
    expect(word('A soft 3D render of a mug.')).toBe('3d-render')
    expect(word('Flat vector illustration.')).toBe('flat-vector')
    expect(word('Charcoal drawing of a hand.')).toBe('pencil-or-charcoal')
    expect(word('Pen and ink study.')).toBe('ink-or-line-art')
    expect(word('Thick oil painting with impasto.')).toBe('oil-or-acrylic')
    expect(word('Opaque gouache on board.')).toBe('gouache-or-painted')
    // what the prompt rules out does not count, nor its Avoid section
    expect(word('A cosy kitchen, no 3D render, warm light.')).toBeUndefined()
    expect(word('A cosy kitchen.\nAvoid: watercolour bleeding, pixel art.')).toBeUndefined()
    // a Medium section speaks for the whole prompt
    expect(
      word('Subject: a collage of tickets on a desk.\nMedium: gouache on paper.\nMood: calm.'),
    ).toBe('gouache-or-painted')
  })

  it('the vision labels keep sure first passes, agreeing second looks and same-group disagreements', () => {
    const pass = (entries: [string, string, number][]) =>
      new Map(entries.map(([name, medium, confidence]) => [name, { medium, confidence }]))
    const first = pass([
      ['sure.webp', 'watercolour', 0.9],
      ['agree.webp', 'woodcut-or-linocut', 0.6],
      ['group.webp', 'watercolour', 0.7],
      ['differ.webp', 'photo', 0.5],
      ['pending.webp', 'pixel-art', 0.75],
      ['gone.webp', 'photo', 0.99],
    ])
    const second = pass([
      ['sure.webp', 'photo', 0.9],
      ['agree.webp', 'woodcut-or-linocut', 0.8],
      ['group.webp', 'oil-or-acrylic', 0.8],
      ['differ.webp', '3d-render', 0.9],
    ])
    const manifest = Object.fromEntries(
      ['sure', 'agree', 'group', 'differ', 'pending'].map((n) => [`${n}.webp`, {}]),
    )
    const { labels, unset, missing } = mergeMediumLabels(first, second, manifest)
    expect(labels).toEqual({
      'sure.webp': 'watercolour',
      'agree.webp': 'woodcut-or-linocut',
      // the groups agree (painted): the first pass's medium
      'group.webp': 'watercolour',
    })
    expect(unset.map((line) => line.split('\t')[0])).toEqual(['differ.webp', 'pending.webp'])
    expect(missing).toEqual(['gone.webp'])
    expect(serializeMediumLabels({ 'b.webp': 'photo', 'a.webp': '3d-render' })).toBe(
      '{\n  "a.webp": "3d-render",\n  "b.webp": "photo"\n}\n',
    )
  })

  it("a sidecar's medium is kept by the import tools", () => {
    expect(sidecarMedium({})).toEqual({ fields: {} })
    expect(sidecarMedium({ medium: 'watercolour' })).toEqual({ fields: { medium: 'watercolour' } })
    expect(sidecarMedium({ medium: 'crayon' }).problem).toMatch(/medium must be one of/)
    const side = {
      kind: 'photo',
      model: 'm',
      prompt: 'p',
      license: 'CC0-1.0',
      width: 2,
      height: 1,
      description: 'd',
      subjects: ['nature/flowers'],
      tags: ['a'],
      medium: 'photo',
    }
    const bytes = new Uint8Array(3)
    expect(typicalRecord({ side, bytes }, { pack: 'P', date: '2026-12-01' })).toMatchObject({
      medium: 'photo',
    })
    expect(slotRecord({ side, bytes }, { pack: 'P', date: '2026-12-01' })).toMatchObject({
      medium: 'photo',
    })
    const { medium: _medium, ...without } = side
    expect(
      typicalRecord({ side: without, bytes }, { pack: 'P', date: '2026-12-01' }),
    ).not.toHaveProperty('medium')
  })
})

const record = (extra: Partial<LibraryRecord>): LibraryRecord => ({
  sha256: '0'.repeat(64),
  bytes: 1,
  aspect: 1.5,
  palette: ['#000000'],
  textSide: 'left',
  styles: [],
  ...extra,
})

describe('filtering by medium', () => {
  it('the browser index rows carry the medium and the browser filters by it', async () => {
    const files = libraryIndex(
      {
        'a.webp': record({ medium: 'watercolour' }),
        'b.webp': record({}),
      },
      [],
    )
    const head = files['index.json'] as IndexHead
    expect(head.mediums).toEqual(PICTURE_MEDIUMS)
    const rows = files['other.json'] as IndexRow[]
    expect(rows.map((row) => row[11])).toEqual([PICTURE_MEDIUMS.indexOf('watercolour'), -1])
    expect(decode(rows[0]!, head).medium).toBe('watercolour')
    expect(decode(rows[1]!, head)).not.toHaveProperty('medium')
    // an older row without the field decodes without a medium
    expect(decode(rows[0]!.slice(0, 11) as IndexRow, head)).not.toHaveProperty('medium')

    // the package's own index: a medium group keeps exactly the pictures of its mediums
    const { browsePictures } = await import('./picture-library')
    const library = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    const vector = await browsePictures({ medium: 'vector', offset: 0, n: 100000 })
    const expected = Object.entries(library).filter(
      ([, r]) => r.medium === 'flat-vector' || r.medium === 'pixel-art',
    )
    expect(vector.total).toBe(expected.length)
    expect(vector.total).toBeGreaterThan(0)
    expect(new Set(vector.pictures.map((p) => p.name))).toEqual(new Set(expected.map(([n]) => n)))
    const all = await browsePictures({ offset: 0, n: 1 })
    expect(vector.total).toBeLessThan(all.total)
  })

  it('picture_search keeps only pictures of the medium', async () => {
    const entry = (name: string, medium?: DescribedEntry['medium']): DescribedEntry => ({
      name,
      subject: 'food/drinks',
      styles: [],
      aspect: 1.5,
      textSide: 'none',
      cutout: false,
      flags: [],
      thumb: false,
      ...(medium ? { medium } : {}),
    })
    const entries = [
      entry('a.webp', 'photo'),
      entry('b.webp', 'watercolour'),
      entry('c.webp'),
      entry('d.webp', 'oil-or-acrylic'),
    ]
    expect(searchPictures(entries, 'drinks', { n: 8 }).map((h) => h.name)).toEqual([
      'a.webp',
      'b.webp',
      'c.webp',
      'd.webp',
    ])
    // a group takes every medium of it; a fine medium is no group
    expect(
      searchPictures(entries, 'drinks', { n: 8, medium: 'painted' }).map((h) => h.name),
    ).toEqual(['b.webp', 'd.webp'])
    expect(searchPictures(entries, 'drinks', { n: 8, medium: 'watercolour' })).toEqual([])
    // the package's library: every hit is of that medium
    const { pictureLibrary } = await import('./picture-library')
    const hits = await pictureLibrary.search!('coffee', { n: 20, medium: 'photo' }) // the photo group
    expect(hits.length).toBeGreaterThan(0)
    const library = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    for (const hit of hits) expect(library[hit.name]!.medium).toBe('photo')
  })
})
