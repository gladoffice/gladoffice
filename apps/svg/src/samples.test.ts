// SPDX-License-Identifier: Apache-2.0
// The SVG editor's samples (docs/spec/svg-editor.md, Samples): the contract every sample
// keeps, their URLs and their gallery entries. The samples line runs this file before
// every commit: `bunx vitest run src/samples.test.ts` in apps/svg.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { provideSearchLexicon, queryPositions } from '@gladoffice/platform/search-lexicon'
import { NO_BACKGROUND } from './model/background'
import { createForeign, createImage, createRect, createText } from './model/factories'
import type { Project, SceneNode } from './model/types'
import { serializeSvgFile } from './io/svg-file'
import {
  LIMITS,
  SAMPLE_LANGS,
  fileProblems,
  manifestProblems,
  sourceHash,
  thumbProblems,
  translationProblems,
  webpSize,
} from './samples-contract'
import {
  SAMPLES,
  SAMPLE_TRANSLATIONS,
  SVG_ASSET_CATEGORIES,
  fetchSvgAsset,
  filterSvgAssets,
  loadSvgAssetThumbs,
  loadSvgAssets,
  prepareSvgNames,
  sampleFilesBase,
  sampleThumbUrl,
  searchSvgAssets,
  svgAsset,
  svgLibraryAsset,
  svgLibraryBase,
  sampleUrl,
  svgAssetMoves,
  type SampleTranslations,
  type SvgAsset,
  type SvgAssetStyle,
  type SvgLibraryEntry,
  type SvgSample,
} from './samples'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const SAMPLES_DIR = join(ROOT, 'apps/svg/samples')
const FILES = join(SAMPLES_DIR, 'files')
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T

const vocab = {
  uses: new Set(
    readJson<{ id: string }[]>(join(ROOT, 'packages/templates/uses/uses.json')).map((u) => u.id),
  ),
  styles: new Set(
    readJson<{ id: string }[]>(join(ROOT, 'packages/templates/styles/styles.json')).map(
      (s) => s.id,
    ),
  ),
}

/** every file under `dir`, relative, with `/` */
function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(dir.length + 1)
        .split('\\')
        .join('/'),
    )
    .sort()
}

describe('the samples contract', () => {
  it('every sample keeps the samples contract', () => {
    const manifest = readJson<{ version: number; samples: SvgSample[] }>(
      join(SAMPLES_DIR, 'samples.json'),
    )
    const problems = manifestProblems(manifest, vocab)
    const samples = manifest.samples
    // a file and a thumbnail per sample, nothing else
    const expected = samples.flatMap(({ id }) => [`${id}.svg`, `thumbs/${id}.webp`]).sort()
    const present = listFiles(FILES)
    for (const file of present)
      if (!expected.includes(file)) problems.push(`files/${file}: no sample of the manifest`)
    for (const file of expected)
      if (!present.includes(file)) problems.push(`files/${file}: missing`)
    let total = 0
    for (const sample of samples) {
      const svg = join(FILES, `${sample.id}.svg`)
      if (existsSync(svg)) {
        const bytes = statSync(svg).size
        total += bytes
        problems.push(...fileProblems(sample, readFileSync(svg, 'utf8'), bytes).problems)
      }
      const thumb = join(FILES, 'thumbs', `${sample.id}.webp`)
      if (existsSync(thumb)) {
        const bytes = new Uint8Array(readFileSync(thumb))
        total += bytes.length
        problems.push(...thumbProblems(sample, bytes))
      }
    }
    if (total > LIMITS.totalBytes)
      problems.push(`files/: ${total} bytes, more than ${LIMITS.totalBytes}`)
    // names and tags in 19 languages, zh-TW generated
    const dir = join(SAMPLES_DIR, 'translations')
    const translations = Object.fromEntries(
      SAMPLE_LANGS.filter((lang) => existsSync(join(dir, `${lang}.json`))).map((lang) => [
        lang,
        readJson<SampleTranslations>(join(dir, `${lang}.json`)),
      ]),
    )
    const pending = readJson<{ pending: string[] }>(join(dir, 'pending.json')).pending
    problems.push(...translationProblems(samples, translations, pending))
    expect(problems).toEqual([])
    // the module bundles the same manifest
    expect(SAMPLES).toEqual(samples)
  })
})

// ── the checks themselves, on files the editor writes ─────────────────────────────

const sample = (patch: Partial<SvgSample> = {}): SvgSample => ({
  id: 'svg-test-card',
  name: 'Test card',
  tags: ['card', 'test', 'shape'],
  category: 'symbols',
  width: 640,
  height: 360,
  thumbTime: 500,
  animated: true,
  author: 'Claude Opus 5.5 high',
  ...patch,
})

function project(nodes: SceneNode[], animated = true): Project {
  const rect = nodes.find((node) => node.type === 'rect')
  return {
    schema: 1,
    id: 'sample',
    name: 'Sample',
    width: 640,
    height: 360,
    background: NO_BACKGROUND,
    fps: 30,
    duration: 2000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
    tracks:
      animated && rect
        ? [
            {
              id: 'track',
              nodeId: rect.id,
              property: 'opacity',
              keyframes: [
                { id: 'k0', time: 0, value: 0, easing: { kind: 'linear' } },
                { id: 'k1', time: 2000, value: 1, easing: { kind: 'linear' } },
              ],
            },
          ]
        : [],
  } as Project
}

const card = () =>
  createRect({
    id: 'card',
    name: 'Card',
    width: 200,
    height: 100,
    fill: { kind: 'solid', color: '#336699' },
  })

describe('samples contract checks', () => {
  it('an animated vector drawing from the editor passes', () => {
    const file = serializeSvgFile(project([card()]))
    const result = fileProblems(sample(), file, file.length)
    expect(result).toEqual({ problems: [], animated: true })
  })

  it('text and pictures are refused: the Lottie export skips them', () => {
    const text = createText({ id: 'label', text: '42', fontFamily: 'Alegreya' })
    const picture = createImage({ id: 'pic', href: 'data:image/webp;base64,AAAA' })
    const file = serializeSvgFile(project([card(), text, picture]))
    const problems = fileProblems(sample(), file, file.length).problems
    expect(problems.join('\n')).toMatch(/Lottie export: Text node/)
    expect(problems.join('\n')).toMatch(/Lottie export: Image node/)
  })

  it('a file edited outside the editor, a wrong size or fps is refused', () => {
    const good = serializeSvgFile(project([card()]))
    // the markup alone changed: its model's own artwork differs from it
    expect(
      fileProblems(sample(), good.replace(/(<\/metadata>[\s\S]*?)#336699/, '$1#000000'), 1)
        .problems,
    ).toEqual([
      'svg-test-card.svg: not an SVG editor file (no metadata, or edited outside the editor)',
    ])
    expect(fileProblems(sample({ width: 800 }), good, 1).problems[0]).toMatch(
      /the artboard is 640×360/,
    )
    const slow = serializeSvgFile({ ...project([card()]), fps: 12 })
    expect(fileProblems(sample(), slow, 1).problems).toContain(
      'svg-test-card.svg: 12 fps; use 24, 30 or 60',
    )
    expect(fileProblems(sample(), good, LIMITS.fileBytes + 1).problems[0]).toMatch(
      /more than 307200/,
    )
  })

  it('a gradient exports to Lottie without a warning, still or animated', () => {
    const gradient = () =>
      createRect({
        id: 'card',
        name: 'Card',
        width: 200,
        height: 100,
        fill: {
          kind: 'linear-gradient',
          from: { x: 0, y: 0 },
          to: { x: 200, y: 0 },
          stops: [
            { offset: 0, color: '#123456', opacity: 1 },
            { offset: 1, color: '#abcdef', opacity: 1 },
          ],
        },
      })
    const still = serializeSvgFile(project([gradient()], false))
    expect(fileProblems(sample({ thumbTime: 0, animated: false }), still, 1).problems).toEqual([])
    const moving = serializeSvgFile(project([gradient()]))
    expect(fileProblems(sample(), moving, 1).problems).toEqual([])
  })

  it('clips, masks, filters, patterns and foreign markup are refused in the file itself', () => {
    const clipped = createRect({ id: 'card', name: 'Card', attrs: { 'clip-path': 'url(#c)' } })
    const filtered = createRect({ id: 'card', name: 'Card', attrs: { filter: 'url(#f)' } })
    const masked = createRect({ id: 'card', name: 'Card', attrs: { mask: 'url(#m)' } })
    const still = (node: SceneNode) =>
      fileProblems(
        sample({ thumbTime: 0, animated: false }),
        serializeSvgFile(project([node], false)),
        1,
      ).problems
    expect(still(clipped)).toContain('svg-test-card.svg: has a clip')
    expect(still(filtered)).toContain('svg-test-card.svg: has a filter')
    expect(still(masked)).toContain('svg-test-card.svg: has a mask')
    const foreign = createForeign({ id: 'odd', name: 'Odd' })
    expect(
      fileProblems(sample(), serializeSvgFile(project([card(), foreign])), 1).problems,
    ).toContain('svg-test-card.svg: has markup the editor does not draw itself')
  })

  it('a link outside the drawing is refused', () => {
    const outside = createImage({ id: 'pic', href: 'https://example.com/a.png' })
    const refused = serializeSvgFile(project([card(), outside]))
    // the model drops a remote address when it is read, so such markup is never its own
    expect(fileProblems(sample(), refused, 1).problems.join()).toMatch(
      /links outside the drawing|not an SVG editor file/,
    )
  })

  it('a static sample has no duration rule and shows its only moment', () => {
    const file = serializeSvgFile(project([card()], false))
    expect(fileProblems(sample({ thumbTime: 0, animated: false }), file, 1)).toEqual({
      problems: [],
      animated: false,
    })
    expect(fileProblems(sample({ thumbTime: 10, animated: false }), file, 1).problems).toEqual([
      'svg-test-card.svg: thumbTime 10 is after the end',
    ])
  })

  it('the manifest takes only its fields and vocabularies', () => {
    const ok = { version: 1, samples: [sample({ uses: [[...vocab.uses][0]!] })] }
    expect(manifestProblems(ok, vocab)).toEqual([])
    const bad = {
      version: 1,
      samples: [
        sample({ id: 'Ball' }),
        sample({ tags: ['One', 'two'] }),
        sample({ width: 4000 }),
        { ...sample(), file: 'x.svg' },
        sample({ styles: ['not-a-style'] }),
        sample({ category: 'plants' as SvgSample['category'] }),
      ],
    }
    expect(manifestProblems(bad, vocab)).toEqual([
      'samples[0] Ball: id must be svg- then lower-case words joined by single -',
      'samples[1] svg-test-card: 3–8 tags',
      'samples[2] svg-test-card: id used twice',
      'samples[2] svg-test-card: width and height must be whole px, 64–2048, the longer at most 3 times the shorter',
      'samples[3] svg-test-card: unknown field file',
      'samples[3] svg-test-card: id used twice',
      'samples[4] svg-test-card: id used twice',
      'samples[4] svg-test-card: unknown style not-a-style',
      'samples[5] svg-test-card: id used twice',
      'samples[5] svg-test-card: category must be one of people, animals, objects, vehicles, buildings, nature, symbols, tiles',
    ])
  })

  it('a thumbnail is a WebP 480 px on its longer side, at most 32 KB', () => {
    // a VP8X header: 480 × 270
    const webp = new Uint8Array(30)
    webp.set(
      [...'RIFF'].map((c) => c.charCodeAt(0)),
      0,
    )
    webp.set(
      [...'WEBPVP8X'].map((c) => c.charCodeAt(0)),
      8,
    )
    webp.set([479 & 0xff, 479 >> 8, 0, 269, 0, 0], 24)
    webp[27] = 269 & 0xff
    webp[28] = 269 >> 8
    expect(webpSize(webp)).toEqual({ width: 480, height: 270 })
    expect(thumbProblems(sample({ width: 1920, height: 1080 }), webp)).toEqual([])
    expect(thumbProblems(sample({ width: 600, height: 600 }), webp)).toEqual([
      'thumbs/svg-test-card.webp: 480×270 px, should be 480×480',
    ])
    expect(thumbProblems(sample(), new Uint8Array(40))).toEqual([
      'thumbs/svg-test-card.webp: not a WebP file',
    ])
  })

  it('translations outside pending are complete and fresh', () => {
    const one = sample()
    const fresh: SampleTranslations = {
      names: { [one.id]: 'Testkarte' },
      source: { [one.id]: sourceHash(one.name) },
      tags: { card: 'karte', test: 'test', shape: 'form' },
    }
    const all = Object.fromEntries(SAMPLE_LANGS.map((lang) => [lang, fresh]))
    expect(translationProblems([one], all, [])).toEqual([])
    const stale = { ...all, de: { ...fresh, source: { [one.id]: 'old' } } }
    expect(translationProblems([one], stale, [])).toEqual(['de name svg-test-card: stale'])
    const { fr: _fr, ...noFrench } = all
    expect(translationProblems([one], noFrench, ['fr'])).toEqual([])
    expect(translationProblems([one], all, ['fr'])).toEqual([
      'fr: complete, take it off pending.json',
    ])
  })
})

describe('sample files and gallery entries', () => {
  it("every language's sample translations load as a plain import, the CLI's bundle too", async () => {
    const folder = join(ROOT, 'apps/svg/samples/translations')
    const langs = readdirSync(folder)
      .filter((name) => name.endsWith('.json') && name !== 'pending.json')
      .map((name) => name.slice(0, -'.json'.length))
      .sort()
    expect(Object.keys(SAMPLE_TRANSLATIONS).sort()).toEqual(langs)
    const [ball] = await loadSvgAssets(
      'fr',
      SAMPLES,
      sampleFilesBase(),
      'https://x.invalid/',
      async () => new Response('', { status: 404 }),
    )
    expect(ball).toMatchObject({ id: SAMPLES[0]!.id })
    expect((await SAMPLE_TRANSLATIONS.fr!()).default.names[SAMPLES[0]!.id]).toBe(ball!.name)
  })

  it('sample URLs follow the template files in a build and the package otherwise', () => {
    // a build: the template site, or its own templates/ folder
    expect(sampleFilesBase('https://tmpl0.gladoffice.com/')).toBe(
      'https://tmpl0.gladoffice.com/svg/',
    )
    expect(sampleUrl('svg-ball', sampleFilesBase('https://tmpl0.gladoffice.com/'))).toBe(
      'https://tmpl0.gladoffice.com/svg/svg-ball.svg',
    )
    expect(sampleThumbUrl('svg-ball', sampleFilesBase('https://gladoffice.com/templates/'))).toBe(
      'https://gladoffice.com/templates/svg/thumbs/svg-ball.webp',
    )
    // dev servers and unit tests: the package's own files
    expect(sampleFilesBase('')).toMatch(/\/apps\/svg\/samples\/files\/$/)
  })

  it("assets load with names and tags in the reader's language", () => {
    const base = 'https://tmpl0.gladoffice.com/svg/'
    const one = sample({ uses: ['wedding-invitation'] })
    expect(svgAsset(one, null, base)).toEqual({
      id: one.id,
      name: 'Test card',
      tags: ['card', 'test', 'shape'],
      width: 640,
      height: 360,
      animated: true,
      thumb: `${base}thumbs/svg-test-card.webp`,
      url: `${base}svg-test-card.svg`,
      words: 'test card card test shape test card card test shape',
      category: 'symbols',
    })
    const fr = svgAsset(
      one,
      { names: { [one.id]: 'Carte de test' }, tags: { card: 'carte' } },
      base,
    )
    // a tag without a translation stays English
    expect(fr.name).toBe('Carte de test')
    expect(fr.tags).toEqual(['carte', 'test', 'shape'])
  })

  it("search finds every word in the names or tags, in the reader's language or English", () => {
    const base = 'https://tmpl0.gladoffice.com/svg/'
    const card = svgAsset(
      sample(),
      { names: { 'svg-test-card': 'Carte' }, tags: { card: 'carte' } },
      base,
    )
    const ball = svgAsset(
      sample({
        id: 'svg-ball',
        name: 'Bouncing ball',
        tags: ['ball', 'loop', 'bounce'],
        animated: false,
      }),
      null,
      base,
    )
    expect(searchSvgAssets([card, ball], '')).toEqual([card, ball])
    expect(searchSvgAssets([card, ball], 'CARTE')).toEqual([card])
    expect(searchSvgAssets([card, ball], 'test card')).toEqual([card])
    expect(searchSvgAssets([card, ball], 'ball bou')).toEqual([ball])
    expect(searchSvgAssets([card, ball], 'ball carte')).toEqual([])
  })

  it("a search with words lists the set styles' assets first, each group in its own order", () => {
    const base = 'https://tmpl0.gladoffice.com/svg/'
    const person = (id: string, style: SvgAssetStyle): SvgAsset => ({
      ...svgAsset(
        sample({ id, name: 'Walking woman', tags: ['woman', 'person', 'walk'], animated: false }),
        null,
        base,
      ),
      category: 'people',
      style,
      library: true,
    })
    const cut = person('people-a-flat-cut', 'flat-cut')
    const peep = person('people-b-open-peeps', 'open-peeps')
    const line = person('people-c-mono-line', 'mono-line')
    const toon = person('people-d-kenney-toon', 'kenney-toon')
    const all = [cut, peep, line, toon]
    expect(searchSvgAssets(all, 'woman')).toEqual([peep, toon, cut, line])
    // the whole list (no words) keeps its own order
    expect(searchSvgAssets(all, '')).toEqual(all)
  })

  // libraries.md, 10, Search order; svg-asset-library.md, 14, Search
  it('the asset the query names comes first', async () => {
    const base = 'https://tmpl0.gladoffice.com/svg/'
    const asset = (id: string, name: string, tags: string[], style?: SvgAssetStyle): SvgAsset => ({
      ...svgAsset(sample({ id, name, tags, animated: false }), null, base),
      ...(style ? { style, library: true as const } : {}),
    })
    const walker = asset('svg-walker', 'Woman walking a dog', ['woman', 'dog'], 'open-peeps')
    const bowl = asset('svg-bowl', 'Bowl', ['dog', 'food'])
    const dog = asset('svg-dog', 'Dog', ['pet', 'animal'])
    const sitting = asset('svg-sitting', 'Sitting dog', ['pet'])
    const dogs = [walker, bowl, dog, sitting]
    await prepareSvgNames(dogs)
    // the name is the query, then a name with the word, then the rest (the set style first)
    expect(searchSvgAssets(dogs, 'dog')).toEqual([dog, walker, sitting, bowl])
    // a name in the reader's language counts too
    const french = svgAsset(
      sample({ id: 'svg-cat', name: 'Tabby cat', tags: ['cat', 'pet'], animated: false }),
      { names: { 'svg-cat': 'Chat tigré' }, tags: { pet: 'chat' } },
      base,
    )
    const toy = svgAsset(
      sample({ id: 'svg-toy', name: 'Cat toy', tags: ['cat'], animated: false }),
      { names: {}, tags: { cat: 'chat' } },
      base,
    )
    const cats = [toy, french]
    await prepareSvgNames(cats)
    expect(searchSvgAssets(cats, 'chat tigré')).toEqual([french])
    expect(searchSvgAssets(cats, 'chat')).toEqual([french, toy])
  })

  // third review: the first search never segments the whole library in one task
  it('a search uses the names index only once it is built, in slices', async () => {
    const base = 'https://tmpl0.gladoffice.com/svg/'
    const many = Array.from({ length: 1200 }, (_, i) =>
      svgAsset(
        sample({ id: `svg-${i}`, name: `Dog ${i}`, tags: ['dog'], animated: false }),
        null,
        base,
      ),
    )
    const dog = svgAsset(
      sample({ id: 'svg-dog', name: 'Dog', tags: ['dog'], animated: false }),
      null,
      base,
    )
    const all = [...many, dog]
    // before the index: the search's own order
    expect(searchSvgAssets(all, 'dog')[0]).toBe(many[0])
    const yielded = vi.fn(async () => {
      // between two slices the index is not there yet
      expect(searchSvgAssets(all, 'dog')[0]).toBe(many[0])
    })
    vi.stubGlobal('scheduler', { yield: yielded })
    try {
      await prepareSvgNames(all)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(yielded.mock.calls.length).toBeGreaterThan(1)
    expect(searchSvgAssets(all, 'dog')[0]).toBe(dog)
  })

  it('names first changes only the order of the assets', () => {
    const base = 'https://tmpl0.gladoffice.com/svg/'
    const all = ['Dog', 'Bowl', 'Sitting dog', 'Hot dog stand'].map((name, i) =>
      svgAsset(sample({ id: `svg-${i}`, name, tags: ['dog'], animated: false }), null, base),
    )
    for (const query of ['dog', 'hot dog', 'bowl', 'cat', ''])
      expect(new Set(searchSvgAssets(all, query)), query).toEqual(
        new Set(all.filter((a) => query.split(' ').every((w) => a.words.includes(w)))),
      )
  })

  it('with a French interface the SVG library finds assets for a Chinese word', async () => {
    provideSearchLexicon(() => import('@gladoffice/templates/lexicon'))
    const base = 'https://tmpl0.gladoffice.com/svg/'
    const french = { names: { 'svg-cat': 'Chat tigré' }, tags: { cat: 'chat', pet: 'animal' } }
    const cat = svgAsset(
      sample({ id: 'svg-cat', name: 'Tabby cat', tags: ['cat', 'pet'], animated: false }),
      french,
      base,
    )
    // "cat" inside a word is no hit
    const school = svgAsset(
      sample({ id: 'svg-school', name: 'Education', tags: ['education'], animated: false }),
      null,
      base,
    )
    const positions = await queryPositions('猫', 'fr')
    expect(searchSvgAssets([school, cat], '猫')).toEqual([])
    expect(searchSvgAssets([school, cat], '猫', positions)).toEqual([cat])
    expect(filterSvgAssets([school, cat], { query: '猫', positions }).shown).toEqual([cat])
  })

  it("a cross-language hit comes after the hits of the query's own words", () => {
    const base = 'https://tmpl0.gladoffice.com/svg/'
    const french = { names: { 'svg-black-cat': 'Chat noir' }, tags: {} }
    const black = svgAsset(
      sample({ id: 'svg-black-cat', name: 'Black cat', tags: ['animal'], animated: false }),
      french,
      base,
    )
    const tabby = svgAsset(
      sample({ id: 'svg-tabby', name: 'Tabby', tags: ['cat'], animated: false }),
      null,
      base,
    )
    const positions = [['chat', 'cat']]
    expect(searchSvgAssets([tabby, black], 'chat')).toEqual([black])
    expect(searchSvgAssets([tabby, black], 'chat', positions)).toEqual([black, tabby])
    // no positions, or a query without words: as before
    expect(searchSvgAssets([tabby, black], '', positions)).toEqual([tabby, black])
  })

  it('every asset says whether it moves, as its file does', async () => {
    const none = async () => new Response('', { status: 404 })
    const assets = await loadSvgAssets(
      'en',
      SAMPLES,
      sampleFilesBase(),
      'https://x/none/',
      none as unknown as typeof fetch,
    )
    expect(assets.length).toBe(SAMPLES.length)
    const moving = assets.filter((asset) => asset.animated)
    expect(moving.length).toBeGreaterThan(0)
    expect(moving.length).toBeLessThan(assets.length)
    // the contract test above checks each flag against its file
    expect(
      fileProblems(sample({ animated: false }), serializeSvgFile(project([card()])), 1).problems,
    ).toContain('svg-test-card.svg: the manifest says animated false, the file is true')
  })

  it('every asset has a category', async () => {
    const none = async () => new Response('', { status: 404 })
    const assets = await loadSvgAssets(
      'en',
      SAMPLES,
      sampleFilesBase(),
      'https://x/none/',
      none as unknown as typeof fetch,
    )
    expect(assets.length).toBe(SAMPLES.length)
    for (const asset of assets) expect(SVG_ASSET_CATEGORIES, asset.id).toContain(asset.category)
    expect(svgAsset(sample({ category: 'animals' }), null).category).toBe('animals')
  })

  it("every sample's category is one of the library's", () => {
    const manifest = readJson<{ samples: SvgSample[] }>(join(SAMPLES_DIR, 'samples.json'))
    for (const { id, category } of manifest.samples)
      expect(SVG_ASSET_CATEGORIES, id).toContain(category)
    // the samples fill more than one category
    expect(new Set(manifest.samples.map((s) => s.category)).size).toBeGreaterThan(1)
    const { category: _, ...without } = sample()
    expect(manifestProblems({ version: 1, samples: [without] }, vocab)).toEqual([
      'samples[0] svg-test-card: category must be one of people, animals, objects, vehicles, buildings, nature, symbols, tiles',
    ])
  })

  it("the picker's filters narrow the assets and count each category for the others", async () => {
    const base = 'https://tmpl0.gladoffice.com/svg/'
    const ball = svgAsset(
      sample({
        id: 'svg-ball',
        name: 'Bouncing ball',
        tags: ['ball', 'bounce', 'loop'],
        category: 'objects',
      }),
      null,
      base,
    )
    const bell = svgAsset(
      sample({ id: 'svg-bell', name: 'Bell', tags: ['bell', 'alert', 'icon'], animated: false }),
      null,
      base,
    )
    const worker: SvgAsset = {
      ...svgAsset(
        sample({
          id: 'svg-worker',
          name: 'Office worker',
          tags: ['person', 'office', 'desk'],
          animated: false,
          category: 'people',
        }),
        null,
        base,
      ),
      library: true,
      style: 'flat-cut',
      rig: 'humanoid-v1',
    }
    const lamp: SvgAsset = {
      ...svgAsset(
        sample({
          id: 'svg-lamp',
          name: 'Desk lamp',
          tags: ['lamp', 'office', 'desk'],
          animated: false,
          category: 'objects',
        }),
        null,
        base,
      ),
      library: true,
      style: 'mono-line',
      rig: 'none',
    }
    const all = [ball, bell, worker, lamp]
    await prepareSvgNames(all)
    const zero = Object.fromEntries(SVG_ASSET_CATEGORIES.map((id) => [id, 0]))
    expect(filterSvgAssets(all, {})).toEqual({
      shown: all,
      counts: { ...zero, objects: 2, symbols: 1, people: 1 },
      total: 4,
    })
    // a category narrows the shown list, not the counts
    expect(filterSvgAssets(all, { category: 'objects' })).toMatchObject({
      shown: [ball, lamp],
      counts: { objects: 2, symbols: 1, people: 1 },
      total: 4,
    })
    // the counts follow the search, the style and the toggle ("Desk lamp" is named: first)
    expect(filterSvgAssets(all, { query: 'desk' })).toMatchObject({
      shown: [lamp, worker],
      counts: { objects: 1, symbols: 0, people: 1 },
      total: 2,
    })
    expect(filterSvgAssets(all, { style: 'mono-line' })).toMatchObject({
      shown: [lamp],
      counts: { objects: 1, people: 0 },
      total: 1,
    })
    // a colour keeps the assets whose colours have its bit; without colours, none
    const blueLamp = { ...lamp, colours: 32 | 512 }
    expect(filterSvgAssets([ball, blueLamp], { colour: 'blue' })).toMatchObject({
      shown: [blueLamp],
      total: 1,
    })
    expect(filterSvgAssets([ball, blueLamp], { colour: 'red' }).total).toBe(0)
    // animated or rigged: a rig other than none counts, an unrigged still does not
    expect(svgAssetMoves(ball)).toBe(true)
    expect(svgAssetMoves(lamp)).toBe(false)
    expect(filterSvgAssets(all, { moving: true, category: 'people' })).toMatchObject({
      shown: [worker],
      counts: { objects: 1, symbols: 0, people: 1 },
      total: 2,
    })
  })

  it("an asset file is fetched with a name in the reader's language", async () => {
    const fetcher = async () => new Response('<svg/>')
    const file = await fetchSvgAsset(
      { id: 'svg-x', name: 'Ballon: rouge?', url: 'https://x/svg-x.svg' },
      fetcher as unknown as typeof fetch,
    )
    expect(file.name).toBe('Ballon  rouge.svg')
    expect(new TextDecoder().decode(file.bytes)).toBe('<svg/>')
    const missing = async () => new Response('', { status: 404 })
    await expect(
      fetchSvgAsset(
        { id: 'svg-x', name: 'x', url: 'https://x/a.svg' },
        missing as unknown as typeof fetch,
      ),
    ).rejects.toThrow('svg-x: HTTP 404')
  })
})

describe('the library in the SVG assets source', () => {
  const base = 'https://tmpl0.gladoffice.com/svg/'
  const entry = (patch: Partial<SvgLibraryEntry> = {}): SvgLibraryEntry => ({
    id: 'people-office-worker-flat-cut',
    name: 'Office worker',
    tags: ['person', 'office'],
    category: 'people',
    style: 'flat-cut',
    view: 'side',
    rig: 'humanoid-v1',
    author: 'test',
    size: { class: 'person-adult', height: 1720 },
    width: 1000,
    height: 1000,
    swatches: 5,
    poses: ['walk-contact', 'walk-passing'],
    batch: 'P1',
    ...patch,
  })
  const lamp = entry({
    id: 'objects-lamp-mono-line',
    name: 'Desk lamp',
    tags: ['lamp', 'light'],
    category: 'objects',
    style: 'mono-line',
    view: 'side',
    rig: 'parts',
    size: { class: 'appliance', height: 450 },
    width: 800,
    height: 1000,
    poses: [],
  })
  /** a fake server: path → JSON body; every fetch is recorded */
  const server = (files: Record<string, unknown>) => {
    const seen: string[] = []
    const fetcher = async (url: string | URL) => {
      const href = String(url)
      seen.push(href)
      return Object.hasOwn(files, href)
        ? new Response(JSON.stringify(files[href]))
        : new Response('', { status: 404 })
    }
    return { seen, fetcher: fetcher as unknown as typeof fetch }
  }
  let n = 0
  /** a library folder of its own per test: the source caches per folder for the session */
  const folder = () => `https://tmpl0.gladoffice.com/lib-${++n}/`

  it('the library folder follows the template files in a build and the package otherwise', () => {
    expect(svgLibraryBase('https://tmpl0.gladoffice.com/')).toBe(
      'https://tmpl0.gladoffice.com/svg/library/',
    )
    expect(svgLibraryBase('')).toMatch(/\/apps\/svg\/library\/$/)
  })

  const index = (assets: SvgLibraryEntry[]) => ({
    format: 'glad-svg-library',
    schema: 1,
    assets,
  })

  it('loads the library index with format and schema', async () => {
    const lib = folder()
    // the worker has its colours (red and blue); the lamp, as in an older pack, has none
    const { fetcher } = server({
      [`${lib}index.json`]: index([entry({ colours: 1 | 32 }), lamp]),
    })
    const one = sample()
    const assets = await loadSvgAssets('en', [one], base, lib, fetcher)
    expect(assets.map((a) => a.id)).toEqual([one.id, entry().id, lamp.id])
    expect(assets[0]!.library).toBeUndefined()
    expect(assets[0]!.style).toBeUndefined()
    expect(assets[1]).toEqual({
      id: 'people-office-worker-flat-cut',
      name: 'Office worker',
      tags: ['person', 'office'],
      width: 1000,
      height: 1000,
      animated: false,
      thumb: '',
      bundle: `${lib}bundles/people--flat-cut.json`,
      url: `${lib}bundles/people--flat-cut.json#people-office-worker-flat-cut`,
      words: 'office worker person office office worker person office',
      category: 'people',
      style: 'flat-cut',
      rig: 'humanoid-v1',
      view: 'side',
      colours: 33,
      library: true,
      browse: 0,
    })
    expect(assets[2]).toMatchObject({ category: 'objects', style: 'mono-line', rig: 'parts' })
    expect(assets[2]!.colours).toBeUndefined()
  })

  const packedIndex = join(ROOT, 'apps/svg/library/index.json')
  // the Color filter reads `colours`: an index packed without it finds nothing for a colour
  // (svg-asset-library.md, 14)
  it.skipIf(!existsSync(packedIndex))(
    'every entry of the pinned library index has its colours',
    () => {
      // the local file is the pinned one: its digest is the pin's (a stale fetch or an edit fails)
      const bytes = readFileSync(packedIndex)
      const pins = JSON.parse(readFileSync(join(ROOT, 'packs.json'), 'utf8')) as {
        files: Record<string, [string, number, string]>
      }
      const [sha256] = pins.files['apps/svg/library/index.json']!
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256)
      const { assets } = JSON.parse(bytes.toString('utf8')) as { assets: SvgLibraryEntry[] }
      expect(assets.length).toBeGreaterThan(0)
      const without = assets.filter((entry) => typeof entry.colours !== 'number')
      expect(without.map((entry) => entry.id).slice(0, 5)).toEqual([])
    },
  )
  it.skipIf(!existsSync(packedIndex))(
    'search finds the forest trail snow lip by cross-country',
    async () => {
      const lib = folder()
      const bundle = 'bundles/nature--flat-cut.json'
      const { fetcher } = server({
        [`${lib}index.json`]: readJson(packedIndex),
        [`${lib}${bundle}`]: readJson(join(dirname(packedIndex), bundle)),
      })
      const assets = await loadSvgAssets('en', [], base, lib, fetcher)
      const trail = searchSvgAssets(assets, 'cross-country').find(
        (asset) => asset.id === 'nature-winter-forest-layer-front-flat-cut',
      )
      expect(trail).toMatchObject({ tags: expect.arrayContaining(['cross-country']) })
      const { bytes } = await fetchSvgAsset(trail!, fetcher)
      expect(new TextDecoder().decode(bytes)).toContain('"cross-country"')
    },
  )

  it('a library asset names the pack its bundle came from', async () => {
    // svg-asset-library.md, 13 Provenance: the build's map from bundle to pack (packs.json)
    const lib = folder()
    const { fetcher } = server({ [`${lib}index.json`]: index([entry(), lamp]) })
    const packs = { 'people--flat-cut': 'svg-library-20261117s-06' }
    const assets = await loadSvgAssets('en', [sample()], base, lib, fetcher, packs)
    expect(assets[0]).not.toHaveProperty('pack')
    expect(assets[1]!.pack).toBe('svg-library-20261117s-06')
    // a bundle the map does not name: no pack
    expect(assets[2]).not.toHaveProperty('pack')
  })

  it('a library asset is found by its id alone, with its own motions', async () => {
    // svg-asset-library.md, 10, The Motion menu: no index is fetched
    const lib = folder()
    const { seen, fetcher } = server({
      [`${lib}bundles/objects--mono-line.json`]: { version: 1, assets: { [lamp.id]: '<svg/>' } },
    })
    const asset = svgLibraryAsset(lamp.id, lib, { [lamp.id]: ['nod'] })!
    expect(asset.motions).toEqual(['nod'])
    const { bytes } = await fetchSvgAsset(asset, fetcher)
    expect(new TextDecoder().decode(bytes)).toBe('<svg/>')
    expect(seen).toEqual([`${lib}bundles/objects--mono-line.json`])
    expect(svgLibraryAsset('people-constructor-flat-cut', lib, {})!.motions).toEqual([])
    // a sample's id is none of the library's
    expect(svgLibraryAsset('svg-bouncing-ball', lib)).toBeNull()
  })

  it('a missing library index gives the samples alone', async () => {
    const one = sample()
    const missing = server({})
    expect((await loadSvgAssets('en', [one], base, folder(), missing.fetcher)).length).toBe(1)
    const broken = async () => new Response('not json')
    const failing = async () => Promise.reject(new TypeError('offline'))
    for (const fetcher of [broken, failing])
      expect(
        await loadSvgAssets('en', [one], base, folder(), fetcher as unknown as typeof fetch),
      ).toEqual([svgAsset(one, null, base)])
  })

  it('keeps the samples available when the library index has a newer major', async () => {
    const lib = folder()
    const one = sample()
    const { fetcher } = server({ [`${lib}index.json`]: { ...index([entry()]), schema: 2 } })
    expect(await loadSvgAssets('en', [one], base, lib, fetcher)).toEqual([
      svgAsset(one, null, base),
    ])
  })

  it("library names and tags come from the language's translations, English where missing", async () => {
    const lib = folder()
    const { fetcher, seen } = server({
      [`${lib}index.json`]: index([entry(), lamp]),
      [`${lib}translations/fr.json`]: {
        names: { [entry().id]: 'Employé de bureau' },
        tags: { person: 'personne', lamp: 'lampe' },
      },
    })
    const [worker, desk] = await loadSvgAssets('fr', [], base, lib, fetcher)
    expect(worker!.name).toBe('Employé de bureau')
    expect(worker!.tags).toEqual(['personne', 'office'])
    expect(desk!.name).toBe('Desk lamp')
    expect(desk!.tags).toEqual(['lampe', 'light'])
    // search finds it in French and in English
    expect(searchSvgAssets([worker!, desk!], 'employé')).toEqual([worker])
    expect(searchSvgAssets([worker!, desk!], 'lamp')).toEqual([desk])
    // a language without a file shows English; English fetches no translations
    const [de] = await loadSvgAssets('de', [], base, lib, fetcher)
    expect(de!.name).toBe('Office worker')
    await loadSvgAssets('en', [], base, lib, fetcher)
    expect(seen.filter((url) => url.includes('/translations/'))).toEqual([
      `${lib}translations/fr.json`,
      `${lib}translations/de.json`,
    ])
  })

  it('the index and each language load once a session', async () => {
    const lib = folder()
    const { fetcher, seen } = server({
      [`${lib}index.json`]: index([entry()]),
      [`${lib}translations/fr.json`]: { names: {}, tags: {} },
    })
    await loadSvgAssets('fr', [], base, lib, fetcher)
    await loadSvgAssets('fr', [], base, lib, fetcher)
    await loadSvgAssets('en', [], base, lib, fetcher)
    expect(seen).toEqual([`${lib}index.json`, `${lib}translations/fr.json`])
  })

  const WORKER_SVG = '<svg xmlns="http://www.w3.org/2000/svg"><title>worker</title></svg>'
  const LAMP_SVG = '<svg xmlns="http://www.w3.org/2000/svg"><title>lamp #1</title></svg>'
  /** a library with a bundle per asset's category and style */
  const bundled = () => {
    const lib = folder()
    return {
      lib,
      ...server({
        [`${lib}index.json`]: index([entry(), lamp]),
        [`${lib}bundles/people--flat-cut.json`]: {
          version: 1,
          assets: { [entry().id]: WORKER_SVG },
        },
        [`${lib}bundles/objects--mono-line.json`]: {
          version: 1,
          assets: { [lamp.id]: LAMP_SVG },
        },
      }),
    }
  }

  it("listing the library loads no bundle; a tile's thumbnail loads only its own bundle, once", async () => {
    const { lib, fetcher, seen } = bundled()
    const one = sample()
    const assets = await loadSvgAssets('en', [one], base, lib, fetcher)
    expect(searchSvgAssets(assets, 'lamp').map((a) => a.id)).toEqual([lamp.id])
    expect(seen).toEqual([`${lib}index.json`])
    const worker = assets[1]!
    const thumbs = await loadSvgAssetThumbs([assets[0]!, worker], fetcher)
    // the sample has its own thumbnail file; the library tile is the SVG itself
    expect(Object.keys(thumbs)).toEqual([worker.id])
    expect(thumbs[worker.id]).toMatch(/^data:image\/svg\+xml,/)
    expect(decodeURIComponent(thumbs[worker.id]!.slice(thumbs[worker.id]!.indexOf(',') + 1))).toBe(
      WORKER_SVG,
    )
    await loadSvgAssetThumbs([worker], fetcher)
    expect(seen).toEqual([`${lib}index.json`, `${lib}bundles/people--flat-cut.json`])
    // a bundle that does not load gives no thumbnail, and no error
    expect(
      await loadSvgAssetThumbs([{ ...worker, bundle: `${lib}bundles/none.json` }], fetcher),
    ).toEqual({})
  })

  it('fetchSvgAsset reads a library asset from its bundle', async () => {
    const { lib, fetcher, seen } = bundled()
    const desk = (await loadSvgAssets('en', [], base, lib, fetcher)).find((a) => a.id === lamp.id)
    const file = await fetchSvgAsset(desk!, fetcher)
    expect(file.name).toBe('Desk lamp.svg')
    expect(new TextDecoder().decode(file.bytes)).toBe(LAMP_SVG)
    await fetchSvgAsset(desk!, fetcher)
    expect(seen.filter((url) => url.includes('/bundles/'))).toEqual([
      `${lib}bundles/objects--mono-line.json`,
    ])
    await expect(
      fetchSvgAsset({ ...desk!, url: `${lib}bundles/objects--mono-line.json#nothing` }, fetcher),
    ).rejects.toThrow(`${lamp.id}: not in its library bundle`)
  })
})
