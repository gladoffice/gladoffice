// SPDX-License-Identifier: MIT
// The image library's records (IMAGES.md §12): measuring, deriving, building, indexing.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { PNG } from 'pngjs'
import { describe, expect, it, afterAll } from 'vitest'
import { lexiconBucket } from '@gladoffice/artboard/search/lexicon-shards.mjs'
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
  KEYWORD_SHARD_GZIP,
  checkLibrary,
  colourName,
  colourNames,
  conceptSet,
  derivedFields,
  keywordsOf,
  libraryIndex,
  libraryRecord,
  orientationOf,
  pictureUses,
  type IndexHead,
  type IndexRow,
  type KeywordShard,
  type LibraryRecord,
} from '../scripts/picture-records.mjs'
import { buildLibrary, librarySources } from '../scripts/build-library.mjs'
import type { PictureEntry } from './picture-rank'
import {
  browseOrder,
  choice,
  decode,
  isStyleSample,
  searchPictures,
  keywordTokens,
  pictureTerms,
  queryTokens,
  tokenShards,
  type LibraryEntry,
  type PictureKind,
} from './picture-search'

/** an index's keyword shards, in order */
const shardsOf = (files: Record<string, unknown>) =>
  Array.from(
    { length: (files['index.json'] as IndexHead).keywordShards },
    (_, n) => files[`keywords-${n}.json`] as KeywordShard,
  )

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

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
  const root = tempDir('picture-library-')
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
        'cut.webp': record({
          styles: ['woodcut'],
          aspect: 0.8,
          cutout: true,
          kind: 'decoration',
          colours: ['red', 'grey'],
          keywords: ['teapot', 'still life'],
        }),
      },
      styles,
    )
    const head = files['index.json'] as IndexHead
    // every keyword once, in code-point order: the rows count positions in it
    const keywords = ['still life', 'teapot']
    const [cut, person] = files['print.json'] as IndexRow[]
    expect(person).toEqual([
      'p--person.webp',
      [0],
      150,
      head.sides.indexOf('right'),
      INDEX_FLAGS.cropSquareTight | INDEX_FLAGS.thumb,
      head.subjects.indexOf('person'),
      head.kinds.indexOf('picture'),
      // without colour names in the record, from its palette
      1 << head.colours.indexOf('black'),
      [],
      0,
      -1,
      // no medium
      -1,
    ])
    expect(cut).toEqual([
      'cut.webp',
      [0],
      80,
      head.sides.indexOf('left'),
      INDEX_FLAGS.cutout,
      -1,
      head.kinds.indexOf('decoration'),
      (1 << head.colours.indexOf('red')) | (1 << head.colours.indexOf('grey')),
      [keywords.indexOf('teapot'), keywords.indexOf('still life')],
      0,
      -1,
      -1,
    ])
    expect(decode(cut!, head)).toMatchObject({
      name: 'cut.webp',
      styles: ['woodcut'],
      aspect: 0.8,
      cutout: true,
      kind: 'decoration',
      colours: ['red', 'grey'],
      keywordIds: [keywords.indexOf('teapot'), keywords.indexOf('still life')],
      suggested: true,
    })
    // a search reads them in the keyword shards: the keywords and their words
    const tokens = keywordTokens(shardsOf(files))
    expect([...pictureTerms(head, [], tokens)(decode(cut!, head)).keywords]).toEqual(
      expect.arrayContaining(['teapot', 'still life', 'still', 'life']),
    )
    expect(files['print.text.json']).toEqual(['', ''])
  })

  it("the keywords are a token index in hashed shards, each within its budget, and a search reads only its tokens' shards", () => {
    const pictures = Object.fromEntries(
      Array.from({ length: 400 }, (_, i) => [
        `p${i}.webp`,
        record({ styles: ['woodcut'], keywords: [`thing ${i}`, `Café ${i % 7}`, 'table'] }),
      ]),
    )
    const size = (text: string) => gzipSync(text, { level: 9 }).length
    const files = libraryIndex(pictures, styles, undefined, { size, keywordBudget: 1500 })
    const head = files['index.json'] as IndexHead
    // not in the index a ranking, a restyle and a browse without a query read
    expect(head).not.toHaveProperty('keywords')
    expect(files).not.toHaveProperty(['keywords.json'])
    const count = head.keywordShards
    expect(count).toBeGreaterThan(1)
    const shards = shardsOf(files)
    expect(shards).toHaveLength(count)
    shards.forEach((shard, n) => {
      // measured as the file is written, with its closing newline
      expect(size(`${JSON.stringify(shard)}\n`)).toBeLessThanOrEqual(1500)
      // each token in its hash's shard, folded
      for (const token of Object.keys(shard)) {
        expect(lexiconBucket(token, count)).toBe(n)
        expect(token).toBe(
          token
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, ''),
        )
      }
    })
    // every keyword and each of its words lead back to its position
    const keywords = [...new Set(Object.values(pictures).flatMap((r) => r.keywords!))].sort(
      (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    )
    const tokens = keywordTokens(shards)
    keywords.forEach((keyword, id) => {
      const folded = keyword.toLowerCase().replace('é', 'e')
      expect(tokens.get(id)).toEqual(expect.arrayContaining([folded, ...folded.split(' ')]))
    })
    // a search reads the shards of its tokens: its folded concepts and their singulars
    const query = [{ concepts: ['Tables', 'paper texture'] }]
    expect(queryTokens(query)).toEqual(['tables', 'table', 'paper texture'])
    expect(tokenShards(queryTokens(query), count)).toEqual([
      ...new Set(['tables', 'table', 'paper texture'].map((t) => lexiconBucket(t, count))),
    ])
    // the package's index as built: every shard within 24 KB gzip
    const dir = join(__dirname, 'library')
    const built = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as IndexHead
    expect(built).not.toHaveProperty('keywords')
    expect(built.keywordShards).toBeGreaterThan(0)
    for (let n = 0; n < built.keywordShards; n++)
      expect(size(readFileSync(join(dir, `keywords-${n}.json`), 'utf8'))).toBeLessThanOrEqual(
        KEYWORD_SHARD_GZIP,
      )
  })

  it('the browser index rows carry the template count, the import day and the typical flag', () => {
    const files = libraryIndex(
      {
        'a.webp': record({ styles: ['woodcut'] }),
        'b.webp': record({ styles: ['woodcut'] }),
        'c.webp': record({ styles: ['woodcut'] }),
      },
      styles,
      undefined,
      {
        uses: new Map([['a.webp', 3]]),
        manifest: {
          'a.webp': { createdAt: '2026-10-01' },
          'b.webp': { createdAt: '2026-11-01', origin: 'typical' },
        },
      },
    )
    const head = files['index.json'] as IndexHead
    expect(head.days).toEqual(['2026-11-01', '2026-10-01'])
    const [a, b, c] = (files['print.json'] as IndexRow[]).map((row) => decode(row, head))
    expect(a).toMatchObject({ name: 'a.webp', uses: 3, day: 1, typical: false })
    expect(b).toMatchObject({ name: 'b.webp', uses: 0, day: 0, typical: true })
    expect(c).toMatchObject({ name: 'c.webp', uses: 0, day: -1, typical: false })
    // an older index without the fields decodes as unused, of no day
    const old = (files['print.json'] as IndexRow[])[0]!.slice(0, 9) as IndexRow
    expect(decode(old, head)).toMatchObject({ uses: 0, day: -1 })
  })

  it('a template that uses a picture moves it up', () => {
    const pictures = {
      'a.webp': record({ styles: ['woodcut'] }),
      'z.webp': record({ styles: ['woodcut'] }),
    }
    const order = (templates: { id: string; pages: { elements: unknown[] }[] }[]) => {
      const uses = new Map(
        [...pictureUses(templates)].map(([name, use]) => [name, use.templates.size]),
      )
      const files = libraryIndex(pictures, styles, undefined, { uses })
      const head = files['index.json'] as IndexHead
      const entries = (files['print.json'] as IndexRow[]).map((row) => decode(row, head))
      return browseOrder(entries, []).map((e) => e.name)
    }
    expect(order([])).toEqual(['a.webp', 'z.webp'])
    const template = {
      id: 't',
      pages: [{ elements: [{ type: 'image', role: 'picture', src: 'asset:z.webp' }] }],
    }
    expect(order([template])).toEqual(['z.webp', 'a.webp'])
  })

  it('every picture is in the browser index with its kind', () => {
    const files = libraryIndex(
      {
        'a.webp': record({ styles: ['woodcut'], kind: 'picture', subjectSentence: 'a cat' }),
        'paper.webp': record({
          styles: ['woodcut'],
          library: false,
          reason: 'kind',
          kind: 'texture',
        }),
        'logo.webp': record({ library: false, reason: 'role', kind: 'logo' }),
      },
      styles,
    )
    const head = files['index.json'] as IndexHead
    const rows = Object.entries(files)
      .filter(([file]) => file !== 'index.json' && !file.endsWith('.text.json'))
      .flatMap(([, rows]) => rows as IndexRow[])
    expect(Object.fromEntries(rows.map((row) => [row[0], head.kinds[row[6]]]))).toEqual({
      'a.webp': 'picture',
      'paper.webp': 'texture',
      'logo.webp': 'logo',
    })
    expect(head.kinds).toEqual(['picture', 'texture', 'pattern', 'graphic', 'decoration', 'logo'])
    // the kind follows why the library does not suggest a picture, else the manifest's kind
    const uses = pictureUses([
      template(
        't',
        ['woodcut'],
        [
          image('logo.webp', { role: 'logo' }),
          image('frame.webp', { role: 'picture', deco: 'ornament' }),
          image('p.webp', { role: 'picture' }),
        ],
      ),
    ])
    const kind = (name: string, extra = {}, listed = {}) =>
      derivedFields(name, asset(extra), uses.get(name), { listed }).kind
    expect(kind('logo.webp')).toBe('logo')
    expect(kind('frame.webp')).toBe('decoration')
    expect(kind('p.webp', {}, { 'p.webp': 'a wreath' })).toBe('decoration')
    expect(kind('p.webp', { kind: 'texture' })).toBe('texture')
    expect(kind('unused.webp', { kind: 'pattern' })).toBe('pattern')
    expect(kind('unused.webp')).toBe('picture')
    expect(kind('p.webp')).toBe('picture')
  })

  it('pictures that are not suggested are only in the extra shards', () => {
    const pictures: Record<string, LibraryRecord> = {
      'a.webp': record({ styles: ['woodcut'], subjectSentence: 'a cat on a mat' }),
      'b.webp': record({ styles: ['woodcut'], library: false, reason: 'kind', kind: 'texture' }),
      'c.webp': record({ library: false, reason: 'unused', subjectSentence: 'a dog' }),
    }
    const files = libraryIndex(pictures, styles)
    const head = files['index.json'] as IndexHead
    expect(head.extra).toEqual(['extra-1'])
    const names = (file: string) => (files[`${file}.json`] as IndexRow[]).map((row) => row[0])
    expect(names('print')).toEqual(['a.webp'])
    expect(names('other')).toEqual([])
    expect(names('extra-1')).toEqual(['b.webp', 'c.webp'])
    expect(
      (files['extra-1.json'] as IndexRow[]).every((row) => row[4] & INDEX_FLAGS.notSuggested),
    ).toBe(true)
    // the sentences are beside the rows, in their order
    expect(files['print.text.json']).toEqual(['a cat on a mat'])
    expect(files['extra-1.text.json']).toEqual(['', 'a dog'])
    // a shard over the budget is split in name order, every part listed
    const many = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [
        `p${String(i).padStart(2, '0')}.webp`,
        record({ styles: ['woodcut'], ...(i % 2 ? { library: false, reason: 'unused' } : {}) }),
      ]),
    )
    const split = libraryIndex(many, styles, undefined, {
      size: (text) => text.length,
      budget: 300,
    })
    const splitHead = split['index.json'] as IndexHead
    const print = splitHead.parts[splitHead.shards.indexOf('print')]!
    expect(print.length).toBeGreaterThan(1)
    expect(print.slice(0, 2)).toEqual(['print', 'print-2'])
    expect(splitHead.extra.length).toBeGreaterThan(1)
    for (const [file, content] of Object.entries(split))
      if (file !== 'index.json')
        expect(JSON.stringify(content).length, file).toBeLessThanOrEqual(300)
    const rows = [...print, ...splitHead.extra].flatMap((file) =>
      (split[`${file}.json`] as IndexRow[]).map((row) => row[0]),
    )
    expect(rows.sort()).toEqual(Object.keys(many).sort())
  })

  it('colour names come from the palette by hue', () => {
    expect(
      colourNames([
        '#D62828',
        '#F28C28',
        '#F2D028',
        '#3A9D3A',
        '#2A9D8F',
        '#2F5DA8',
        '#7B3FA0',
        '#E86FA6',
        '#6B4226',
        '#111111',
        '#F7F7F2',
        '#8A8A8A',
      ]),
    ).toEqual([
      'red',
      'orange',
      'yellow',
      'green',
      'teal',
      'blue',
      'purple',
      'pink',
      'brown',
      'black',
      'white',
      'grey',
    ])
    // most area first, each name once
    expect(colourNames(['#2F5DA8', '#1E3F7A', '#D62828'])).toEqual(['blue', 'red'])
    expect(colourName('#F2A7B8')).toBe('pink')
  })

  it('orientation and copy space come from the aspect and the text side', () => {
    expect(orientationOf(1.5)).toBe('landscape')
    expect(orientationOf(1.1)).toBe('square')
    expect(orientationOf(1.104)).toBe('square')
    expect(orientationOf(0.8)).toBe('portrait')
    const wide = libraryRecord(
      { sha256: '0'.repeat(64), bytes: 1, width: 300, height: 200 },
      { palette: ['#2F5DA8'], textSide: 'left' },
      derivedFields('p.webp', asset({ width: 300, height: 200 }), undefined),
    )
    expect(wide).toMatchObject({ orientation: 'landscape', copySpace: true, colours: ['blue'] })
    const busy = libraryRecord(
      { sha256: '0'.repeat(64), bytes: 1, width: 200, height: 300 },
      { palette: ['#111111'], textSide: 'none' },
      derivedFields('p.webp', asset({ width: 200, height: 300 }), undefined),
    )
    expect(busy).toMatchObject({ orientation: 'portrait', colours: ['black'] })
    expect(busy.copySpace).toBeUndefined()
    // the index keeps the aspect, so the row gives the same orientation
    for (const aspect of [1.104, 1.105, 0.895, 1.5, 0.5])
      expect(orientationOf(Math.round(aspect * 100) / 100)).toBe(orientationOf(aspect))
  })

  it('keywords are the lexicon concepts of the subject sentence', () => {
    const concepts = conceptSet(['teapot', 'still life', 'cup', 'table', 'flower', 'life'])
    expect(
      keywordsOf(
        'a still life on a table: a teapot, two small cups and a cup of flowers',
        concepts,
      ),
    ).toEqual(['still life', 'table', 'teapot', 'cup', 'flower'])
    expect(keywordsOf(undefined, concepts)).toEqual([])
    const derived = derivedFields(
      'p.webp',
      asset({ prompt: 'Subject: a teapot on a table.' }),
      undefined,
      {
        concepts,
      },
    )
    expect(derived.keywords).toEqual(['teapot', 'table'])
    // the package's records use the lexicon's own concept list
    const { set } = librarySources().concepts!
    expect(set.has('teapot')).toBe(true)
  })

  it('a typical picture is always in the library, with its description and tags', () => {
    const concepts = conceptSet(['team', 'meeting', 'office', 'laptop', 'daylight', 'copy space'])
    const derived = derivedFields(
      'img1-typical-people-work-001.webp',
      asset({
        origin: 'typical',
        prompt: 'Photorealistic natural photograph, a small team meeting. No text.',
        description: 'Four colleagues talk around a table in a bright office.',
        subjects: ['people/work', 'business/desk-office'],
        tags: ['team meeting', 'laptops', 'copy space', 'natural light'],
      }),
      undefined,
      { concepts },
    )
    expect(derived.library).toBeUndefined()
    expect(derived.reason).toBeUndefined()
    expect(derived.kind).toBe('picture')
    expect(derived.styles).toEqual([])
    expect(derived.subjectSentence).toBe('Four colleagues talk around a table in a bright office')
    expect(derived.subject).toBe('people/work')
    // the lexicon concepts first, then the tags that are none
    expect(derived.keywords).toEqual([
      'office',
      'team',
      'meeting',
      'laptop',
      'copy space',
      'team meeting',
      'laptops',
      'natural light',
    ])
    // a label named for the picture still wins
    expect(
      derivedFields('t.webp', asset({ origin: 'typical', subjects: ['people/work'] }), undefined, {
        subjects: { 't.webp': 'business/finance' },
      }).subject,
    ).toBe('business/finance')
  })

  it('a pixel picture is pixelated, never suggested, with its name and tags', () => {
    const concepts = conceptSet(['fox', 'animal', 'forest'])
    const pixel = asset({
      kind: 'illustration',
      prompt: undefined,
      origin: 'pixel',
      pixelated: true,
      medium: 'pixel-art',
      width: 16,
      height: 16,
      description: 'Small fox',
      tags: ['fox', 'animal', 'sprite'],
    })
    // even a template that uses it as its picture does not make it suggested
    const use = pictureUses([template('t', ['woodcut'], [image('p.png', { role: 'picture' })])])
    const derived = derivedFields('p.png', pixel, use.get('p.png'), { concepts })
    expect(derived).toMatchObject({
      library: false,
      reason: 'pixel',
      kind: 'picture',
      pixelated: true,
      medium: 'pixel-art',
      subjectSentence: 'Small fox',
      keywords: ['fox', 'animal', 'sprite'],
    })
    // the medium alone (an AI-painted "pixel-art style" picture) is not pixelated
    const painted = derivedFields('w.webp', asset({ medium: 'pixel-art' }), undefined, {})
    expect(painted.pixelated).toBeUndefined()
    expect(painted.medium).toBe('pixel-art')
  })

  it('the pixelated flag goes through the index rows to the browse hit', async () => {
    const files = libraryIndex(
      {
        'p.png': record({ library: false, reason: 'pixel', pixelated: true, medium: 'pixel-art' }),
        'w.webp': record({ library: false, reason: 'unused', medium: 'pixel-art' }),
      },
      styles,
      undefined,
      { manifest: { 'p.png': { kind: 'illustration', origin: 'pixel' } } },
    )
    const head = files['index.json'] as IndexHead
    const rows = files['extra-1.json'] as IndexRow[]
    expect(rows[0]![4] & INDEX_FLAGS.pixelated).toBe(256)
    expect(rows[1]![4] & INDEX_FLAGS.pixelated).toBe(0)
    const [p, w] = rows.map((row) => decode(row, head))
    expect(p).toMatchObject({ name: 'p.png', pixelated: true, suggested: false, typical: false })
    expect(w!.pixelated).toBeUndefined()
    // every hit the library hands out carries it
    expect(choice(p!)).toMatchObject({ name: 'p.png', pixelated: true })
    expect('pixelated' in choice(w!)).toBe(false)
    const hits = searchPictures([p!, w!], 'p.png', { n: 5, type: 'vector' })
    expect(hits.find((h) => h.name === 'p.png')).toMatchObject({ pixelated: true })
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

describe('style sample pictures', () => {
  it('style sample pictures come after real photos and illustrations, each group in its own order', async () => {
    const { isStyleSample, searchPictures } = await import('./picture-search')
    expect(isStyleSample('watercolor--still.webp')).toBe(true)
    expect(isStyleSample('img1-scenecore--still-cut.webp')).toBe(false)
    expect(isStyleSample('img2-g123-meadow.webp')).toBe(false)
    const entry = (name: string, styles: string[]): PictureEntry => ({
      name,
      subject: 'nature/meadows',
      styles,
      aspect: 1.5,
      textSide: 'none' as PictureEntry['textSide'],
      cutout: false,
      flags: [],
      thumb: true,
    })
    // the sample matches better (subject and style) and still comes after the real pictures
    const entries = [
      entry('watercolor--scene.webp', ['watercolor']),
      entry('meadow.jpg', ['flat-illustration']),
      entry('meadow-2.jpg', ['watercolor']),
      entry('anime-cel--scene.webp', ['anime-cel']),
    ]
    expect(searchPictures(entries, 'meadows watercolor', { n: 8 }).map((h) => h.name)).toEqual([
      'meadow-2.jpg',
      'meadow.jpg',
      'watercolor--scene.webp',
      'anime-cel--scene.webp',
    ])

    // the package's index: browsing, with and without a query
    const { browsePictures } = await import('./picture-library')
    const records = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    const samples = Object.keys(records).filter(isStyleSample).length
    expect(samples).toBeGreaterThan(0)
    const total = Object.keys(records).length
    /** every picture of a browse, page after page */
    const everything = async (options: { query?: string; lang?: string; group?: string }) => {
      const out: string[] = []
      for (let offset = 0; ; offset += 5000) {
        const page = await browsePictures({ ...options, offset, n: 5000 })
        out.push(...page.pictures.map((p) => p.name))
        if (out.length >= page.total) return { names: out, total: page.total }
      }
    }
    const all = await everything({})
    // counts unchanged: every picture once
    expect(all.total).toBe(total)
    const real = all.names.filter((n) => !isStyleSample(n))
    expect(all.names).toEqual([...real, ...all.names.filter(isStyleSample)])
    expect(all.names.filter(isStyleSample)).toHaveLength(samples)
    // each part in the browse order (libraries.md, 8)
    expectBrowseOrder(real)
    expectBrowseOrder(all.names.slice(real.length))
    // a query: the real nature pictures first, then the samples, each part by relevance
    const nature = await everything({ query: 'nature', lang: 'en' })
    const firstSample = nature.names.findIndex(isStyleSample)
    expect(firstSample).toBeGreaterThan(0)
    expect(nature.names.slice(firstSample).every(isStyleSample)).toBe(true)
    const page = await browsePictures({ query: 'nature', lang: 'en', offset: 0, n: 60 })
    expect(page.pictures.some((p) => isStyleSample(p.name))).toBe(false)
    expect(page.total).toBe(nature.total)
  })
})

describe('style names rank last', () => {
  it('subject and tag matches rank above style-name matches, in the browser and picture_search', async () => {
    const { searchPictures } = await import('./picture-search')
    const entry = (name: string, subject: string, styles: string[]): PictureEntry => ({
      name,
      subject,
      styles,
      aspect: 1.5,
      textSide: 'none' as PictureEntry['textSide'],
      cutout: false,
      flags: [],
      thumb: true,
    })
    // "nature" is the subject of all three and the style of the leaf print: the photos first
    const entries = [
      entry('a-leaf-print.webp', 'nature/forests', ['nature-print']),
      entry('b-forest.webp', 'nature/forests', ['photo-real']),
      entry('c-lake.webp', 'nature/mountains', ['photo-real']),
      // only its style says "nature": still found, last
      entry('d-poster.webp', 'business/offices', ['nature-print']),
    ]
    expect(searchPictures(entries, 'nature', { n: 8 }).map((h) => h.name)).toEqual([
      'b-forest.webp',
      'c-lake.webp',
      'a-leaf-print.webp',
      'd-poster.webp',
    ])

    // the browser on the package's index: no "Nature print" picture before the others
    const { browsePictures } = await import('./picture-library')
    const page = await browsePictures({ query: 'nature', lang: 'en', offset: 0, n: 200 })
    const printed = (p: { styles?: readonly string[] }) => !!p.styles?.includes('nature-print')
    expect(page.pictures.slice(0, 60).some(printed)).toBe(false)
  })
})

/** the package's index entries by name, decoded from its files */
function packageEntries(): Map<string, LibraryEntry> {
  const dir = join(__dirname, 'library')
  const head = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as IndexHead
  const out = new Map<string, LibraryEntry>()
  for (const name of [...head.parts.flat(), ...head.extra])
    for (const row of JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as IndexRow[]) {
      const entry = decode(row, head)
      out.set(entry.name, entry)
    }
  return out
}

/** the rail: the subject groups in the names file's order */
const RAIL = Object.keys(
  (
    JSON.parse(readFileSync(join(__dirname, 'library', 'names.en.json'), 'utf8')) as {
      groups: Record<string, string>
    }
  ).groups,
)

/**
 * `names` (one part: real pictures or samples) are in the browse order: the rail's groups in
 * order, then the most used, a typical picture first, the newest day first, the name
 */
function expectBrowseOrder(names: string[]) {
  const entries = packageEntries()
  const key = (name: string) => {
    const e = entries.get(name)!
    const group = RAIL.indexOf(e.subject?.split('/')[0] ?? '')
    return [
      group < 0 ? RAIL.length : group,
      -e.uses,
      e.typical ? 0 : 1,
      e.day < 0 ? Infinity : e.day,
    ]
  }
  for (let i = 1; i < names.length; i++) {
    const [a, b] = [key(names[i - 1]!), key(names[i]!)]
    const at = a.findIndex((v, k) => v !== b[k])
    if (at < 0) expect(names[i - 1]! < names[i]!, `${names[i - 1]} before ${names[i]}`).toBe(true)
    else expect(a[at]! < b[at]!, `${names[i - 1]} before ${names[i]} (key ${at})`).toBe(true)
  }
}

describe('every picture of the package index', () => {
  it('browse without a query lists the subject groups in rail order, most used first, typical then newest on ties', async () => {
    const { browsePictures } = await import('./picture-library')
    const page = await browsePictures({ offset: 0, n: 100000 })
    const names = page.pictures.map((p) => p.name)
    const real = names.filter((n) => !isStyleSample(n))
    expect(names).toEqual([...real, ...names.filter(isStyleSample)])
    expectBrowseOrder(real)
    expectBrowseOrder(names.slice(real.length))
    // the index knows the uses: the first group's first picture is used by templates
    const entries = packageEntries()
    expect(entries.get(names[0]!)!.uses).toBeGreaterThan(0)
    expect(entries.get(names[0]!)!.subject?.split('/')[0]).toBe(RAIL[0])
    // a group keeps the same order
    const food = (await browsePictures({ group: 'food', offset: 0, n: 100000 })).pictures.map(
      (p) => p.name,
    )
    expect(food).toEqual(names.filter((n) => entries.get(n)!.subject?.startsWith('food/')))
  })

  it('search takes kinds and finds textures and decorations', async () => {
    const { pictureLibrary } = await import('./picture-library')
    const textures = await pictureLibrary.search!('paper', { n: 20, kinds: ['texture'] })
    expect(textures.length).toBeGreaterThan(0)
    expect(textures.every((hit) => hit.kind === 'texture')).toBe(true)
    const decorations = await pictureLibrary.search!('frame', { n: 20, kinds: ['decoration'] })
    expect(decorations.length).toBeGreaterThan(0)
    expect(decorations.every((hit) => hit.kind === 'decoration')).toBe(true)
    // without kinds: the suggested pictures of a subject, as before
    const plain = await pictureLibrary.search!('paper', { n: 50 })
    const names = new Set(textures.map((hit) => hit.name))
    expect(plain.some((hit) => names.has(hit.name))).toBe(false)
    expect(plain.every((hit) => hit.kind === undefined)).toBe(true)
  })

  it('a query word that names a kind weighs that kind, also inside a lexicon phrase', async () => {
    const { matchPicture, pictureTerms } = await import('./picture-search')
    const entry = (name: string, kind: PictureKind) => ({
      name,
      styles: [],
      aspect: 1,
      textSide: 'none' as PictureEntry['textSide'],
      cutout: false,
      flags: [],
      thumb: false,
      kind,
      keywords: ['paper texture'],
    })
    // "paper texture" is one lexicon phrase: its word "texture" still names the kind
    const phrase = [{ concepts: ['paper texture'] }]
    const terms = pictureTerms()
    const texture = entry('a.webp', 'texture')
    const drawing = entry('b.webp', 'picture')
    expect(matchPicture(texture, terms(texture), phrase).score).toBeGreaterThan(
      matchPicture(drawing, terms(drawing), phrase).score,
    )
    // the library: a search over every kind lists the paper texture among the first
    const { pictureLibrary } = await import('./picture-library')
    const kinds = ['picture', 'texture', 'pattern', 'graphic', 'decoration', 'logo'] as const
    const any = await pictureLibrary.search!('paper texture', { n: 20, kinds: [...kinds] })
    expect(any.some((hit) => hit.kind === 'texture')).toBe(true)
  })

  it('the pixel pictures are in the package index, pixelated, browsed and searched but never suggested', async () => {
    const pixel = [...packageEntries().values()].filter((e) => e.name.startsWith('img2-pixel-'))
    expect(pixel.length).toBe(394)
    for (const e of pixel)
      expect(e, e.name).toMatchObject({ pixelated: true, suggested: false, medium: 'pixel-art' })
    const others = [...packageEntries().values()].filter((e) => !e.name.startsWith('img2-pixel-'))
    expect(others.some((e) => e.pixelated)).toBe(false)
    const { pictureLibrary } = await import('./picture-library')
    const page = await pictureLibrary.browse!({ query: 'fox', type: 'vector', offset: 0, n: 50 })
    expect(page.pictures.some((hit) => hit.name.startsWith('img2-pixel-'))).toBe(true)
    const found = await pictureLibrary.search!('fox', { n: 50, type: 'vector' })
    expect(found.find((hit) => hit.name.startsWith('img2-pixel-'))).toMatchObject({
      pixelated: true,
    })
  })

  it("the picture count is the image library's", async () => {
    const { CATALOGUE_COUNTS } = await import('./index')
    const { default: counts } = await import('./counts.json')
    const records = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    expect(counts.pictures).toBe(Object.keys(records).length)
    expect(CATALOGUE_COUNTS.pictures).toBe(counts.pictures)
  })

  it('the picture count is what the library browser lists', async () => {
    // Home's Image card names the build's count (docs/spec/shell.md, Library count buttons);
    // the browser with no filter and no query lists exactly that many, from its own index files
    const { CATALOGUE_COUNTS } = await import('./index')
    const { browsePictures } = await import('./picture-library')
    const listed = await browsePictures({ offset: 0, n: 1 })
    expect(listed.total).toBe(CATALOGUE_COUNTS.pictures)
    // and it is the number of distinct pictures the written index files hold (head, shards, extra)
    const dir = join(__dirname, 'library')
    const head = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as IndexHead
    const names = [...(head.parts ?? head.shards.map((s) => [s])).flat(), ...(head.extra ?? [])]
    const seen = new Set<string>()
    for (const name of names)
      for (const row of JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as IndexRow[])
        seen.add(decode(row, head).name)
    expect(seen.size).toBe(CATALOGUE_COUNTS.pictures)
  })

  it('browse filters by kind, orientation, colour and cut-out and pages in a fixed order', async () => {
    const { browsePictures } = await import('./picture-library')
    const first = await browsePictures({ offset: 0, n: 60 })
    expect(first.pictures).toHaveLength(60)
    const records = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    expect(first.total).toBe(Object.keys(records).length)
    const names = first.pictures.map((p) => p.name)
    const next = await browsePictures({ offset: 60, n: 60 })
    const both = await browsePictures({ offset: 0, n: 120 })
    expect([...names, ...next.pictures.map((p) => p.name)]).toEqual(
      both.pictures.map((p) => p.name),
    )
    expect((await browsePictures({ offset: 0, n: 60 })).pictures).toEqual(first.pictures)

    const filtered = await browsePictures({
      kinds: ['picture'],
      orientation: 'portrait',
      colour: 'blue',
      offset: 0,
      n: 60,
    })
    expect(filtered.total).toBeGreaterThan(0)
    expect(filtered.total).toBeLessThan(first.total)
    for (const p of filtered.pictures) {
      expect(p.kind).toBe('picture')
      expect(p.aspect).toBeLessThan(0.9)
      expect(p.colours).toContain('blue')
      expect(records[p.name]).toMatchObject({ kind: 'picture', orientation: 'portrait' })
    }
    const textures = await browsePictures({ kinds: ['texture', 'pattern'], offset: 0, n: 30 })
    expect(textures.pictures.every((p) => p.kind === 'texture' || p.kind === 'pattern')).toBe(true)
    expect(textures.total).toBe(
      Object.values(records).filter((r) => r.kind === 'texture' || r.kind === 'pattern').length,
    )
    const cutouts = await browsePictures({ cutout: true, offset: 0, n: 30 })
    expect(cutouts.total).toBe(Object.values(records).filter((r) => r.cutout).length)
    expect(cutouts.pictures.every((p) => p.cutout)).toBe(true)
  })

  it('browse keeps one subject group and counts every group for the other filters', async () => {
    const { browsePictures } = await import('./picture-library')
    const records = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    const groupOf = (r: LibraryRecord) => r.subject!.split('/')[0]!
    const all = await browsePictures({ offset: 0, n: 1 })
    const expected: Record<string, number> = {}
    for (const r of Object.values(records)) expected[groupOf(r)] = (expected[groupOf(r)] ?? 0) + 1
    expect(all.groups).toEqual(expected)
    expect(Object.keys(all.groups)).toHaveLength(14)

    const food = await browsePictures({ group: 'food', offset: 0, n: 60 })
    expect(food.total).toBe(expected.food)
    expect(food.pictures.every((p) => p.subject?.startsWith('food/'))).toBe(true)
    // the counts do not depend on the chosen group
    expect(food.groups).toEqual(all.groups)

    // the other filters narrow the counts; the group narrows only the list
    const filters = {
      kinds: ['picture' as const],
      orientation: 'portrait' as const,
      colour: 'blue',
      cutout: false,
    }
    const narrowed = await browsePictures({ ...filters, group: 'nature', offset: 0, n: 60 })
    const wanted = Object.values(records).filter(
      (r) => r.kind === 'picture' && r.orientation === 'portrait' && !!r.colours?.includes('blue'),
    )
    const counts: Record<string, number> = {}
    for (const r of wanted) counts[groupOf(r)] = (counts[groupOf(r)] ?? 0) + 1
    expect(narrowed.groups).toEqual(counts)
    expect(narrowed.total).toBe(counts.nature)
    expect(narrowed.pictures.every((p) => p.subject?.startsWith('nature/'))).toBe(true)

    // and so does a query
    const query = await browsePictures({ query: 'teapot', group: 'home', offset: 0, n: 60 })
    const unscoped = await browsePictures({ query: 'teapot', offset: 0, n: 60 })
    expect(query.groups).toEqual(unscoped.groups)
    expect(query.total).toBe(unscoped.groups.home ?? 0)
    expect(Object.values(unscoped.groups).reduce((a, b) => a + b, 0)).toBe(unscoped.total)
  })

  it('a Chinese query finds a picture whose English keywords match', async () => {
    const { browsePictures, pictureSentence } = await import('./picture-library')
    const found = await browsePictures({ query: '茶壶', lang: 'zh', offset: 0, n: 20 })
    expect(found.total).toBeGreaterThan(0)
    const records = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    // a compound tag ("enamel teapot") has a Chinese term that contains the query, so it is found too
    for (const p of found.pictures.slice(0, 5))
      expect(records[p.name]!.keywords!.some((k) => k.includes('teapot'))).toBe(true)
    // the tooltip: the English subject sentence, from the sentence file beside its shard
    const [hit] = found.pictures
    expect(await pictureSentence(hit!.name)).toBe(records[hit!.name]!.subjectSentence)
    // a kind word
    expect(
      (await browsePictures({ query: '纹理', lang: 'zh', offset: 0, n: 5 })).pictures[0]?.kind,
    ).toBe('texture')
  })

  it('a search in another language finds typical pictures by their tags', async () => {
    const { browsePictures } = await import('./picture-library')
    const records = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    for (const [query, lang, tag] of [
      ['轮椅', 'zh', 'wheelchair'],
      ['头巾', 'zh', 'headscarf'],
      ['沙发', 'zh', 'sofa'],
      ['fauteuil roulant', 'fr', 'wheelchair'],
      ['車椅子', 'ja', 'wheelchair'],
    ] as const) {
      const found = await browsePictures({ query, lang, offset: 0, n: 20 })
      expect(found.total, query).toBeGreaterThan(0)
      for (const p of found.pictures.slice(0, 5))
        expect(records[p.name]!.keywords, query).toContain(tag)
    }
  })

  it('with a German interface the picture browser finds pictures for a Chinese and a Spanish word', async () => {
    const { browsePictures } = await import('./picture-library')
    const records = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    // neither word is German or English: the query's script and the Latin-script languages
    // (Spanish "tetera" is a teapot or a kettle)
    for (const [query, concepts] of [
      ['茶壶', ['teapot']],
      ['tetera', ['teapot', 'kettle']],
      ['silla de ruedas', ['wheelchair']],
    ] as const) {
      const found = await browsePictures({ query, lang: 'de', offset: 0, n: 20 })
      expect(found.total, query).toBeGreaterThan(0)
      for (const p of found.pictures.slice(0, 5))
        expect(
          records[p.name]!.keywords!.some((k) => concepts.some((concept) => k.includes(concept))),
          query,
        ).toBe(true)
    }
  })

  it('picture_search finds a typical picture by one of its tags', async () => {
    const { pictureLibrary } = await import('./picture-library')
    const records = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    const manifest = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'manifest.json'), 'utf8'),
    ) as { assets: Record<string, { origin?: string; tags?: string[] }> }
    const holders = new Map<string, number>()
    for (const record of Object.values(records))
      for (const keyword of record.keywords ?? [])
        holders.set(keyword, (holders.get(keyword) ?? 0) + 1)
    // a one-word tag of a suggested typical picture that its subject and sentence do not
    // say, held by few pictures: only the tag can find it
    const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u)
    const picked = Object.entries(manifest.assets).flatMap(([name, asset]) => {
      const record = records[name]
      if (!record || asset.origin !== 'typical' || record.library === false) return []
      const said = new Set([
        ...wordsOf(record.subject ?? ''),
        ...wordsOf(record.subjectSentence ?? ''),
        ...record.styles.flatMap(wordsOf),
      ])
      return (asset.tags ?? [])
        .filter((tag) => /^[a-z]+$/.test(tag) && !said.has(tag) && (holders.get(tag) ?? 0) <= 5)
        .map((tag) => ({ name, tag }))
    })[0]
    expect(picked).toBeDefined()
    const hits = await pictureLibrary.search!(picked!.tag, { n: 20 })
    expect(hits.map((hit) => hit.name)).toContain(picked!.name)
  })

  it('picture_search finds pictures for a word in another language', async () => {
    const { pictureLibrary } = await import('./picture-library')
    const records = JSON.parse(
      readFileSync(join(__dirname, '..', 'assets', 'library.json'), 'utf8'),
    ).pictures as Record<string, LibraryRecord>
    // (Spanish "tetera" is a teapot or a kettle)
    for (const query of ['茶壶', 'tetera']) {
      const hits = await pictureLibrary.search!(query, { n: 5, lang: 'en' })
      expect(hits.length, query).toBeGreaterThan(0)
      for (const hit of hits)
        expect(
          records[hit.name]!.keywords!.some((k) => k.includes('teapot') || k.includes('kettle')),
          query,
        ).toBe(true)
    }
  })
})
