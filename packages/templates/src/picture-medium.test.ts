// SPDX-License-Identifier: MIT
// The image library's medium and Type filter (IMAGES.md §12, `medium`, Type filter): where a
// medium comes from, the browser index, the browser's filter and picture_search.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  INDEX_FLAGS,
  PICTURE_MEDIUMS,
  PICTURE_TYPES,
  checkLibrary,
  derivedFields,
  libraryIndex,
  mediumType,
  ofPictureType,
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

const readJson = (...path: string[]) =>
  JSON.parse(readFileSync(join(__dirname, '..', ...path), 'utf8'))

describe('where a medium comes from', () => {
  it('the medium comes from the manifest, then the reviewed labels, then the rules', () => {
    const mediums = { 'p.webp': 'woodcut-or-linocut', 'orig.webp': 'pencil-or-charcoal' }
    // the manifest's medium wins over a label and the rules
    expect(
      derivedFields('p.webp', asset({ medium: 'pixel-art' }), undefined, { mediums }).medium,
    ).toBe('pixel-art')
    // a reviewed label wins over the rules
    expect(derivedFields('p.webp', asset(), undefined, { mediums }).medium).toBe(
      'woodcut-or-linocut',
    )
    // a cut-out takes its original's reviewed label
    expect(
      derivedFields('cut.webp', asset({ derivedFrom: 'orig.webp' }), undefined, { mediums }).medium,
    ).toBe('pencil-or-charcoal')
    // the rules last: the prompt names watercolour
    expect(derivedFields('p.webp', asset(), undefined, {}).medium).toBe('watercolour')
    // none of them: unset, and the record has no medium field
    expect(
      derivedFields('p.webp', asset({ prompt: 'Subject: a teapot.' }), undefined, {}),
    ).not.toHaveProperty('medium')
  })

  it('the medium is one of the 13 ids, and the manifest and the reviewed labels are checked', () => {
    expect(PICTURE_MEDIUMS).toHaveLength(13)
    const manifest = {
      'p.webp': asset(),
      'empty.webp': asset({ medium: '' }),
      'null.webp': asset({ medium: null }),
    }
    const errors = checkLibrary(
      manifest,
      {
        version: 1,
        measure: 1,
        pictures: Object.fromEntries(
          ['empty.webp', 'null.webp'].map((n) => [
            n,
            { bytes: 3, aspect: 1.5, palette: [], textSide: 'any', styles: [] } as never,
          ]),
        ),
      },
      new Map(),
      { measure: 1, mediums: { 'p.webp': 'crayon', 'gone.webp': 'photo' } },
    )
    expect(errors).toContain('assets/picture-mediums.json: "p.webp" has unknown medium "crayon"')
    expect(errors).toContain('assets/picture-mediums.json: no such picture "gone.webp"')
    // a manifest medium of "" or null is refused, not read as none
    for (const name of ['empty.webp', 'null.webp'])
      expect(
        errors.some((e) => e.startsWith(`library record "${name}": the manifest's medium`)),
      ).toBe(true)
  })

  it('the reviewed medium labels file exists and names known mediums', () => {
    const labels = librarySources().mediums
    for (const medium of Object.values(labels)) expect(PICTURE_MEDIUMS).toContain(medium)
  })

  it('the medium rules: svg, style samples and prompt words, for illustrations only', () => {
    const styles = styleMediumsOf([
      { id: 'woodcut', category: 'printmaking/relief-print' },
      { id: 'ink-wash', category: 'painting/east-asian-painting' },
      { id: 'lowpoly', category: 'digital-internet/vector-3d' },
      { id: 'art-deco', category: 'art-movements/early-modernism' },
      { id: 'photo-editorial', category: 'photography/light-and-genre' },
    ])
    expect(styles).toEqual({
      woodcut: 'woodcut-or-linocut',
      'ink-wash': 'ink-or-line-art',
      lowpoly: '3d-render',
    })
    const art = (name: string, prompt?: string) =>
      ruleMedium(name, { kind: 'illustration', ...(prompt ? { prompt } : {}) }, styles)
    // an SVG file is flat vector, whatever its prompt says
    expect(art('leaf.svg', 'a watercolour')).toBe('flat-vector')
    // a style sample takes its style's medium; a style without one falls to its prompt
    expect(art('woodcut--still.webp')).toBe('woodcut-or-linocut')
    expect(art('ink-wash--still.webp')).toBe('ink-or-line-art')
    expect(art('img2-lowpoly--scene.webp')).toBe('3d-render')
    expect(art('art-deco--still.webp')).toBeUndefined()
    // a photo, a texture, a pattern or a graphic gets no medium: its kind says what it is
    for (const kind of ['photo', 'texture', 'pattern', 'graphic'])
      expect(ruleMedium('a.svg', { kind, prompt: 'A watercolour photograph.' })).toBeUndefined()
    // the medium word the prompt names first
    const word = (prompt: string) => art('a.webp', prompt)
    expect(word('Risograph print in two inks, with collage scraps.')).toBe(
      'risograph-or-screenprint',
    )
    expect(word('Paper-cut layers over a linocut texture.')).toBe('paper-cut-or-collage')
    expect(word('Pixel art of a castle.')).toBe('pixel-art')
    expect(word('A soft 3D render of a mug.')).toBe('3d-render')
    expect(word('Flat vector illustration.')).toBe('flat-vector')
    expect(word('Charcoal drawing of a hand.')).toBe('pencil-or-charcoal')
    expect(word('Pen and ink study.')).toBe('ink-or-line-art')
    expect(word('Chinese ink-wash painting of the subject described below.')).toBe(
      'ink-or-line-art',
    )
    expect(word('Thick oil painting with impasto.')).toBe('oil-or-acrylic')
    expect(word('Opaque gouache on board.')).toBe('gouache-or-painted')
    // what the prompt rules out does not count, over commas to the sentence's end, nor its
    // Avoid section (a real prompt: img1-g30014-helper.webp)
    expect(word('A cosy kitchen, no 3D render, warm light.')).toBeUndefined()
    expect(
      word('A tidy desk. No words, symbols, logos, gradients, bloom or 3D rendering.'),
    ).toBeUndefined()
    expect(word('A cosy kitchen.\nAvoid: watercolour bleeding, pixel art.')).toBeUndefined()
    // a Medium section speaks for the whole prompt, but not one inside the Avoid section
    expect(
      word('Subject: a collage of tickets on a desk.\nMedium: gouache on paper.\nMood: calm.'),
    ).toBe('gouache-or-painted')
    expect(word('Gouache study.\nAvoid: Medium: pixel art.')).toBe('gouache-or-painted')
  })

  it('the vision labels keep sure first passes, agreeing second looks and same-sub-type disagreements', () => {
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
      ['sure', 'agree', 'group', 'differ', 'pending', 'kept'].map((n) => [`${n}.webp`, {}]),
    )
    // the file as it is: a label of another pass stays, one this pass leaves unset goes
    const existing = { 'kept.webp': 'collage', 'differ.webp': 'photo' } as Record<string, string>
    const { labels, unset, missing } = mergeMediumLabels(first, second, manifest, existing)
    expect(labels).toEqual({
      'kept.webp': 'collage',
      'sure.webp': 'watercolour',
      'agree.webp': 'woodcut-or-linocut',
      // the same sub-type (painted): the first look's medium
      'group.webp': 'watercolour',
    })
    expect(unset.map((line) => line.split('\t')[0])).toEqual(['differ.webp', 'pending.webp'])
    expect(missing).toEqual(['gone.webp'])
    // a pass without second looks keeps its sure labels only
    expect(mergeMediumLabels(first, new Map(), manifest).labels).toEqual({
      'sure.webp': 'watercolour',
    })
    expect(serializeMediumLabels({ 'b.webp': 'photo', 'a.webp': '3d-render' })).toBe(
      '{\n  "a.webp": "3d-render",\n  "b.webp": "photo"\n}\n',
    )
  })

  it("a sidecar's medium is kept by the import tools", () => {
    expect(sidecarMedium({})).toEqual({ fields: {} })
    expect(sidecarMedium({ medium: 'watercolour' })).toEqual({ fields: { medium: 'watercolour' } })
    expect(sidecarMedium({ medium: 'crayon' }).problem).toMatch(/medium must be one of/)
    const side = {
      kind: 'illustration',
      model: 'm',
      prompt: 'p',
      license: 'CC0-1.0',
      width: 2,
      height: 1,
      description: 'd',
      subjects: ['nature/flowers'],
      tags: ['a'],
      medium: 'watercolour',
    }
    const bytes = new Uint8Array(3)
    expect(typicalRecord({ side, bytes }, { pack: 'P', date: '2026-12-01' })).toMatchObject({
      medium: 'watercolour',
    })
    expect(slotRecord({ side, bytes }, { pack: 'P', date: '2026-12-01' })).toMatchObject({
      medium: 'watercolour',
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

describe('the Type filter', () => {
  it('a type comes from the medium where it says something and from the kind where it does not', () => {
    expect(PICTURE_TYPES).toEqual([
      'photo',
      '3d',
      'illustration',
      'painted',
      'drawn',
      'print',
      'vector',
      'collage',
      'texture',
    ])
    const types = (form?: string, medium?: string) =>
      PICTURE_TYPES.filter((type) => ofPictureType(type, form, medium))
    // Photo: a photo of no other medium, and a photoreal "illustration" whose medium is photo
    expect(types('photo')).toEqual(['photo'])
    expect(types('photo', 'photo')).toEqual(['photo'])
    expect(types('illustration', 'photo')).toEqual(['photo'])
    // 3D render: the medium, whatever the kind
    expect(types('photo', '3d-render')).toEqual(['3d'])
    expect(types('illustration', '3d-render')).toEqual(['3d'])
    // Illustration (all): an illustration of unknown or mixed medium too, never hidden; a
    // sub-type only with its medium, whatever the kind says
    expect(types('illustration')).toEqual(['illustration'])
    expect(types('illustration', 'mixed-or-other')).toEqual(['illustration'])
    expect(types('illustration', 'watercolour')).toEqual(['illustration', 'painted'])
    expect(types('illustration', 'pixel-art')).toEqual(['illustration', 'vector'])
    expect(types('photo', 'watercolour')).toEqual(['illustration', 'painted'])
    // Texture & pattern: by the kind
    expect(types('texture')).toEqual(['texture'])
    // a graphic is under Any only
    expect(types(undefined)).toEqual([])
    expect(mediumType('oil-or-acrylic')).toBe('painted')
    expect(mediumType('3d-render')).toBe('3d')
    expect(mediumType('photo')).toBeUndefined()
    expect(mediumType('mixed-or-other')).toBeUndefined()
  })

  it('the browser index rows carry the medium and the form, and the browser filters by type', async () => {
    const files = libraryIndex(
      {
        'a.webp': record({ medium: 'watercolour' }),
        'b.webp': record({}),
        'c.webp': record({}),
      },
      [],
      undefined,
      { manifest: { 'a.webp': { kind: 'illustration' }, 'b.webp': { kind: 'pattern' } } },
    )
    const head = files['index.json'] as IndexHead
    expect(head.mediums).toEqual(PICTURE_MEDIUMS)
    const rows = files['other.json'] as IndexRow[]
    expect(rows.map((row) => row[11])).toEqual([PICTURE_MEDIUMS.indexOf('watercolour'), -1, -1])
    expect(
      rows.map(
        (row) => row[4] & (INDEX_FLAGS.photo | INDEX_FLAGS.illustration | INDEX_FLAGS.texture),
      ),
    ).toEqual([INDEX_FLAGS.illustration, INDEX_FLAGS.texture, 0])
    expect(decode(rows[0]!, head)).toMatchObject({ medium: 'watercolour', form: 'illustration' })
    expect(decode(rows[1]!, head)).toMatchObject({ form: 'texture' })
    expect(decode(rows[2]!, head)).not.toHaveProperty('form')
    // an older row without the field decodes without a medium
    expect(decode(rows[0]!.slice(0, 11) as IndexRow, head)).not.toHaveProperty('medium')

    // the package's own index: each type keeps exactly its pictures by manifest kind and medium
    const { browsePictures } = await import('./picture-library')
    const library = readJson('assets', 'library.json').pictures as Record<string, LibraryRecord>
    const manifest = readJson('assets', 'manifest.json').assets as Record<string, { kind: string }>
    const form = (kind: string) =>
      kind === 'pattern' ? 'texture' : kind === 'graphic' ? undefined : kind
    const all = await browsePictures({ offset: 0, n: 1 })
    for (const type of ['vector', 'illustration', 'photo', 'texture']) {
      const page = await browsePictures({ type, offset: 0, n: 100000 })
      const expected = Object.entries(library)
        .filter(([n, r]) => ofPictureType(type, form(manifest[n]!.kind), r.medium))
        .map(([n]) => n)
      expect(page.total, type).toBe(expected.length)
      expect(page.total, type).toBeGreaterThan(0)
      expect(page.total, type).toBeLessThan(all.total)
      expect(new Set(page.pictures.map((p) => p.name)), type).toEqual(new Set(expected))
    }
    // nothing with a kind is hidden: every photo and illustration is under Photo, 3D render or
    // Illustration (all), every texture and pattern under Texture & pattern
    for (const [n, a] of Object.entries(manifest)) {
      if (a.kind === 'graphic') continue
      const top =
        a.kind === 'photo' || a.kind === 'illustration'
          ? ['photo', '3d', 'illustration']
          : ['texture']
      expect(
        top.some((type) => ofPictureType(type, form(a.kind), library[n]!.medium)),
        n,
      ).toBe(true)
    }
  })

  it('picture_search keeps only pictures of the type', async () => {
    const entry = (
      name: string,
      form?: DescribedEntry['form'],
      medium?: DescribedEntry['medium'],
    ): DescribedEntry => ({
      name,
      subject: 'food/drinks',
      styles: [],
      aspect: 1.5,
      textSide: 'none',
      cutout: false,
      flags: [],
      thumb: false,
      ...(form ? { form } : {}),
      ...(medium ? { medium } : {}),
    })
    const entries = [
      entry('a.webp', 'photo'),
      entry('b.webp', 'illustration', 'watercolour'),
      entry('c.webp', 'illustration'),
      entry('d.webp', 'illustration', 'oil-or-acrylic'),
      entry('e.webp', 'photo', '3d-render'),
      entry('f.webp', 'illustration', 'photo'),
    ]
    const names = (type?: string) =>
      searchPictures(entries, 'drinks', { n: 8, ...(type ? { type } : {}) }).map((h) => h.name)
    expect(names()).toEqual(['a.webp', 'b.webp', 'c.webp', 'd.webp', 'e.webp', 'f.webp'])
    expect(names('painted')).toEqual(['b.webp', 'd.webp'])
    expect(names('illustration')).toEqual(['b.webp', 'c.webp', 'd.webp'])
    expect(names('photo')).toEqual(['a.webp', 'f.webp'])
    expect(names('3d')).toEqual(['e.webp'])
    // a fine medium is no type
    expect(names('watercolour')).toEqual([])
    // the package's library: every hit is a Photo (a photo, or a photoreal illustration)
    const { pictureLibrary } = await import('./picture-library')
    const hits = await pictureLibrary.search!('coffee', { n: 20, type: 'photo' })
    expect(hits.length).toBeGreaterThan(0)
    const manifest = readJson('assets', 'manifest.json').assets as Record<string, { kind: string }>
    const library = readJson('assets', 'library.json').pictures as Record<string, LibraryRecord>
    for (const hit of hits)
      expect(ofPictureType('photo', manifest[hit.name]!.kind, library[hit.name]!.medium)).toBe(true)
  })
})
