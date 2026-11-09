// SPDX-License-Identifier: MIT
// The picture library's records (IMAGES.md §12): measuring, deriving, building, indexing.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import {
  MEASURE_VERSION,
  isCutout,
  paletteOf,
  promptTextSide,
  subjectSentence,
  textSideOf,
} from '../scripts/picture-measure.mjs'
import {
  INDEX_FLAGS,
  checkLibrary,
  derivedFields,
  libraryIndex,
  pictureUses,
  type IndexHead,
  type IndexRow,
  type LibraryRecord,
} from '../scripts/picture-records.mjs'
import { buildLibrary } from '../scripts/build-library.mjs'
import type { PictureEntry } from './picture-rank'

const fixture = (name: string) => {
  const png = PNG.sync.read(readFileSync(join(__dirname, 'fixtures', 'library', name)))
  return { rgba: new Uint8Array(png.data), width: png.width, height: png.height }
}
const side = (name: string, hint?: string) => {
  const { rgba, width, height } = fixture(name)
  return textSideOf(rgba, width, height, hint)
}

describe('measuring a picture', () => {
  it('palette lists the main colours, most area first', () => {
    const { rgba } = fixture('two-colours.png')
    const palette = paletteOf(rgba)
    expect(palette.slice(0, 2)).toEqual(['#DC1E1E', '#1428C8'])
    expect(paletteOf(rgba)).toEqual(palette)
  })

  it('a calm side is found where the prompt asks for it and where the picture is calm', () => {
    expect(side('calm-left.png')).toBe('left')
    expect(side('calm-top.png')).toBe('top')
    expect(side('calm-left.png', 'left')).toBe('left')
    // a prompt cannot make a busy side calm
    expect(side('calm-left.png', 'right')).toBe('left')
    expect(promptTextSide('Keep the left 40% calm and low in detail')).toBe('left')
    expect(promptTextSide('negative space at upper right')).toBe('top')
    expect(promptTextSide('a teapot on a table')).toBeUndefined()
  })

  it('a busy picture has no text side and a quiet one any', () => {
    expect(side('busy.png')).toBe('none')
    expect(side('quiet.png')).toBe('any')
  })

  it('a frame around an empty middle has its text in the centre', () => {
    expect(side('frame.png')).toBe('center')
  })

  it('a transparent figure is a cut-out', () => {
    expect(isCutout(fixture('cutout.png').rgba)).toBe(true)
    expect(isCutout(fixture('busy.png').rgba)).toBe(false)
    // the transparent ground never counts as a colour
    expect(paletteOf(fixture('cutout.png').rgba)).toEqual(['#C82828'])
  })

  it('the subject sentence is read from the prompt', () => {
    expect(
      subjectSentence(
        'Gouache, flat light. Subject: night city street, wet road, neon signs. No text.',
      ),
    ).toBe('night city street, wet road, neon signs')
    expect(subjectSentence('Subject: a teapot.')).toBe('a teapot')
    expect(subjectSentence('a teapot')).toBeUndefined()
    expect(subjectSentence(undefined)).toBeUndefined()
  })
})

const image = (src: string, extra: Record<string, unknown> = {}) => ({
  id: src,
  type: 'image',
  src: `asset:${src}`,
  ...extra,
})
const template = (id: string, styles: string[], elements: unknown[]) => ({
  id,
  styles,
  pages: [{ elements }],
})
const asset = (extra: Record<string, unknown> = {}) => ({
  kind: 'photo',
  width: 300,
  height: 200,
  bytes: 3,
  prompt: 'Soft light. Subject: a teapot on a table.',
  ...extra,
})

describe('deriving a record', () => {
  it('styles are the union of the templates that use a picture', () => {
    const uses = pictureUses([
      template('a', ['woodcut', 'botanical'], [image('p.webp', { role: 'picture' })]),
      template(
        'b',
        ['art-deco'],
        [{ type: 'group', children: [image('p.webp', { role: 'picture' })] }],
      ),
    ])
    const derived = derivedFields('p.webp', asset(), uses.get('p.webp'))
    expect(derived.styles).toEqual(['art-deco', 'botanical', 'woodcut'])
    expect(derived.subjectSentence).toBe('a teapot on a table')
    expect(derived.library).toBeUndefined()
  })

  it('pictures used as logos, decoration or listed are not in the library', () => {
    const uses = pictureUses([
      template(
        'a',
        ['woodcut'],
        [
          image('logo.webp', { role: 'logo' }),
          image('paper.webp', { deco: 'texture' }),
          image('frame.webp', { role: 'picture' }),
          image('p.webp', { role: 'picture' }),
        ],
      ),
      template('b', ['woodcut'], [image('logo.webp', { role: 'picture' })]),
    ])
    const reason = (name: string, extra = {}, listed = {}) =>
      derivedFields(name, asset(extra), uses.get(name), { listed }).reason
    expect(reason('logo.webp')).toBe('role')
    expect(reason('paper.webp')).toBe('decoration')
    expect(reason('frame.webp', {}, { 'frame.webp': 'a wreath around an empty middle' })).toBe(
      'listed',
    )
    expect(reason('p.webp', { kind: 'graphic' })).toBe('kind')
    expect(reason('unused.webp')).toBe('unused')
    expect(reason('p.webp')).toBeUndefined()
    // a style picture is always in, with its own styles and subject
    const own = derivedFields(
      'woodcut--still.webp',
      asset({ origin: 'stylepick', styles: ['woodcut'], subject: 'still-life', thumb: {} }),
      undefined,
    )
    expect(own).toMatchObject({ styles: ['woodcut'], subject: 'still-life', thumb: true })
    expect(own.library).toBeUndefined()
    // a subject named for the picture wins
    expect(
      derivedFields('p.webp', asset(), uses.get('p.webp'), { subjects: { 'p.webp': 'food/tea' } })
        .subject,
    ).toBe('food/tea')
  })
})

/** a package root with three pictures and two templates */
function packageRoot() {
  const root = mkdtempSync(join(tmpdir(), 'picture-library-'))
  mkdirSync(join(root, 'assets', 'img'), { recursive: true })
  mkdirSync(join(root, 'templates'))
  mkdirSync(join(root, 'styles'))
  const assets: Record<string, unknown> = {}
  for (const name of ['a.webp', 'b.webp', 'c.webp']) {
    writeFileSync(join(root, 'assets', 'img', name), name)
    assets[name] = asset({ bytes: 6 })
  }
  writeFileSync(join(root, 'assets', 'manifest.json'), JSON.stringify({ version: 1, assets }))
  writeFileSync(
    join(root, 'templates', 't.json'),
    JSON.stringify(
      template(
        't',
        ['woodcut'],
        [image('a.webp', { role: 'picture' }), image('b.webp', { role: 'logo' })],
      ),
    ),
  )
  writeFileSync(
    join(root, 'styles', 'styles.json'),
    JSON.stringify([
      { id: 'woodcut', group: 'print', byeskills: true },
      { id: 'editorial-layout', group: 'layout' },
    ]),
  )
  return root
}

/** a measure that records what it was asked */
function fakeMeasure() {
  const asked: string[] = []
  const measure = async (_dir: string, items: { name: string }[]) =>
    items.map(({ name }) => {
      asked.push(name)
      return { name, palette: ['#112233'], textSide: 'left', cutout: false }
    })
  return { asked, measure }
}

describe('building the records', () => {
  it('a picture is measured only when it is new or changed', async () => {
    const root = packageRoot()
    const { asked, measure } = fakeMeasure()
    const first = await buildLibrary({ root, measure })
    expect(first).toMatchObject({ pictures: 3, measured: 3, changed: true })
    asked.length = 0
    writeFileSync(join(root, 'assets', 'img', 'c.webp'), 'C.webp')
    const manifest = JSON.parse(readFileSync(join(root, 'assets', 'manifest.json'), 'utf8'))
    writeFileSync(join(root, 'assets', 'img', 'd.webp'), 'd.webp')
    manifest.assets['d.webp'] = asset({ bytes: 6 })
    writeFileSync(join(root, 'assets', 'manifest.json'), JSON.stringify(manifest))
    const second = await buildLibrary({ root, measure })
    expect(asked.sort()).toEqual(['c.webp', 'd.webp'])
    expect(second).toMatchObject({ pictures: 4, measured: 2, changed: true })
  })

  it('running the builder twice changes nothing', async () => {
    const root = packageRoot()
    const { asked, measure } = fakeMeasure()
    await buildLibrary({ root, measure })
    const text = readFileSync(join(root, 'assets', 'library.json'), 'utf8')
    asked.length = 0
    const again = await buildLibrary({ root, measure })
    expect(again).toMatchObject({ measured: 0, changed: false })
    expect(asked).toEqual([])
    expect(readFileSync(join(root, 'assets', 'library.json'), 'utf8')).toBe(text)
    expect(await buildLibrary({ root, measure, check: true })).toMatchObject({ changed: false })
    // a template that starts using a picture changes its derived fields only
    writeFileSync(
      join(root, 'templates', 'u.json'),
      JSON.stringify(template('u', ['woodcut'], [image('c.webp', { role: 'picture' })])),
    )
    expect(await buildLibrary({ root, measure, check: true })).toMatchObject({ changed: true })
    expect(await buildLibrary({ root, measure })).toMatchObject({ measured: 0, changed: true })
    const { pictures } = JSON.parse(readFileSync(join(root, 'assets', 'library.json'), 'utf8'))
    expect(pictures['c.webp'].library).toBeUndefined()
    expect(pictures['b.webp']).toMatchObject({ library: false, reason: 'role' })
    expect(MEASURE_VERSION).toBeGreaterThan(0)
  })

  it('the check reports a picture without a record and stale derived fields', async () => {
    const root = packageRoot()
    await buildLibrary({ root, measure: fakeMeasure().measure })
    const library = JSON.parse(readFileSync(join(root, 'assets', 'library.json'), 'utf8'))
    const manifest = JSON.parse(readFileSync(join(root, 'assets', 'manifest.json'), 'utf8')).assets
    const templates = [JSON.parse(readFileSync(join(root, 'templates', 't.json'), 'utf8'))]
    const options = { measure: MEASURE_VERSION }
    expect(checkLibrary(manifest, library, pictureUses(templates), options)).toEqual([])
    manifest['new.webp'] = asset()
    templates.push(template('u', ['botanical'], [image('a.webp', { role: 'picture' })]))
    const errors = checkLibrary(manifest, library, pictureUses(templates), options)
    expect(errors).toContain(
      'picture "new.webp" has no library record: run node scripts/build-library.mjs',
    )
    expect(errors.some((e) => e.includes('"a.webp": styles is out of date'))).toBe(true)
  })
})

describe('the browser index', () => {
  const record = (extra: Partial<LibraryRecord>): LibraryRecord => ({
    sha256: '0'.repeat(64),
    bytes: 1,
    aspect: 1.5,
    palette: ['#000000'],
    textSide: 'left',
    styles: [],
    ...extra,
  })
  const styles = [
    { id: 'woodcut', group: 'print' },
    { id: 'linocut', group: 'print' },
    { id: 'watercolor', group: 'painting' },
  ]

  it('the browser index lists library pictures in the shard of each of their groups', () => {
    const files = libraryIndex(
      {
        'a.webp': record({ styles: ['woodcut', 'watercolor', 'editorial-layout'] }),
        'b.webp': record({ styles: ['linocut'], library: false, reason: 'role' }),
        'c.webp': record({ styles: ['editorial-layout'] }),
      },
      styles,
    )
    const head = files['index.json'] as IndexHead
    expect(head.shards).toEqual(['painting', 'print', 'other'])
    expect(head.styles).toEqual(['woodcut', 'linocut', 'watercolor'])
    expect(head.shard).toEqual([1, 1, 0])
    const names = (shard: string) => (files[`${shard}.json`] as IndexRow[]).map((row) => row[0])
    expect(names('print')).toEqual(['a.webp'])
    expect(names('painting')).toEqual(['a.webp'])
    expect(names('other')).toEqual(['c.webp'])
  })

  it('rows decode to the record they came from', () => {
    const files = libraryIndex(
      {
        'p--person.webp': record({
          styles: ['woodcut'],
          aspect: 1.5,
          textSide: 'right',
          flags: ['crop-square-tight'],
          thumb: true,
          subject: 'person',
        }),
        'cut.webp': record({ styles: ['woodcut'], aspect: 0.8, cutout: true }),
      },
      styles,
    )
    const head = files['index.json'] as IndexHead
    const [cut, person] = files['print.json'] as IndexRow[]
    expect(person).toEqual([
      'p--person.webp',
      [0],
      150,
      head.sides.indexOf('right'),
      INDEX_FLAGS.cropSquareTight | INDEX_FLAGS.thumb,
      head.subjects.indexOf('person'),
    ])
    expect(cut).toEqual(['cut.webp', [0], 80, head.sides.indexOf('left'), INDEX_FLAGS.cutout, -1])
  })
})

describe('searching the library', () => {
  const entry = (name: string, subject: string, styles: string[], aspect = 1.5): PictureEntry => ({
    name,
    subject,
    styles,
    aspect,
    textSide: 'none' as PictureEntry['textSide'],
    cutout: false,
    flags: [],
    thumb: true,
  })
  const entries = [
    entry('desk.jpg', 'business/desk-office', ['flat-illustration']),
    entry('chart.jpg', 'business/finance', ['flat-illustration'], 1),
    entry('coins.jpg', 'business/finance', ['watercolor'], 1.5),
    entry('cake.jpg', 'food/desserts-baking', ['watercolor']),
  ]

  it('picture_search finds library pictures by subject and for a frame', async () => {
    const { searchPictures } = await import('./picture-search')
    // a subject word counts more than a style word; a square frame prefers the square picture
    expect(searchPictures(entries, 'finance watercolor', { n: 8 }).map((h) => h.name)).toEqual([
      'coins.jpg',
      'chart.jpg',
      'cake.jpg',
    ])
    expect(
      searchPictures(entries, 'finance', { n: 8, slot: { width: 300, height: 300 } }).map(
        (h) => h.name,
      ),
    ).toEqual(['chart.jpg', 'coins.jpg'])
    expect(searchPictures(entries, 'cake.jpg', { n: 1 })[0]).toMatchObject({
      name: 'cake.jpg',
      subject: 'food/desserts-baking',
      styles: ['watercolor'],
      aspect: 1.5,
    })
    expect(searchPictures(entries, 'business', { n: 8, exclude: ['desk.jpg'] })).toHaveLength(2)
    expect(searchPictures(entries, 'submarine', { n: 8 })).toEqual([])
  })

  it('a picture search also matches the subject sentence where the entries carry it', async () => {
    const { searchPictures } = await import('./picture-search')
    const described = [
      { ...entries[3]!, sentence: 'a layered cake with strawberries on a glass stand' },
      entries[0]!,
    ]
    expect(searchPictures(described, 'strawberries', { n: 8 }).map((h) => h.name)).toEqual([
      'cake.jpg',
    ])
  })
})
