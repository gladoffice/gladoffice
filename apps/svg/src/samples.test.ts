// SPDX-License-Identifier: Apache-2.0
// The SVG editor's samples (docs/spec/svg-editor.md, Samples): the contract every sample
// keeps, their URLs and their gallery entries. The samples line runs this file before
// every commit: `bunx vitest run src/samples.test.ts` in apps/svg.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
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
  fetchSvgAsset,
  loadSvgAssets,
  sampleFilesBase,
  sampleThumbUrl,
  searchSvgAssets,
  svgAsset,
  sampleUrl,
  type SampleTranslations,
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
  width: 640,
  height: 360,
  thumbTime: 500,
  animated: true,
  author: 'Opus 5.5 high',
  ...patch,
})

function project(nodes: SceneNode[], animated = true): Project {
  const rect = nodes.find((node) => node.type === 'rect')
  return {
    version: 1,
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
    expect(fileProblems(sample(), good.replaceAll('#336699', '#000000'), 1).problems).toEqual([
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

  it('a still may approximate a gradient in Lottie, an animation may not', () => {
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
    expect(fileProblems(sample(), moving, 1).problems.join()).toMatch(/Lottie export: .*gradient/)
  })

  it('clips, masks, filters, patterns and foreign markup are refused in the file itself', () => {
    const clipped = createRect({ id: 'card', name: 'Card', attrs: { 'clip-path': 'url(#c)' } })
    const filtered = createRect({ id: 'card', name: 'Card', attrs: { filter: 'url(#f)' } })
    const masked = createRect({ id: 'card', name: 'Card', attrs: { mask: 'url(#m)' } })
    const still = (node: SceneNode) =>
      fileProblems(sample({ thumbTime: 0, animated: false }), serializeSvgFile(project([node], false)), 1).problems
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
    expect(fileProblems(sample(), refused, 1).problems.join()).toMatch(/links outside the drawing/)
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

  it('every asset says whether it moves, as its file does', async () => {
    const assets = await loadSvgAssets('en')
    expect(assets.length).toBe(SAMPLES.length)
    const moving = assets.filter((asset) => asset.animated)
    expect(moving.length).toBeGreaterThan(0)
    expect(moving.length).toBeLessThan(assets.length)
    // the contract test above checks each flag against its file
    expect(
      fileProblems(sample({ animated: false }), serializeSvgFile(project([card()])), 1).problems,
    ).toContain('svg-test-card.svg: the manifest says animated false, the file is true')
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
