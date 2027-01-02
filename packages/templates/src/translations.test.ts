// SPDX-License-Identifier: MIT
// docs/spec/template-semantics.md, Translations: applying, loading, fonts, sizes, zh-TW.
import { TEST_INDEX as TEMPLATE_INDEX } from './test-catalog'
import { batchOf } from '../tools/delivery/jobs-core.mjs'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi, afterAll } from 'vitest'
import {
  FONT_MAP,
  MIN_SCALE,
  TRANSLATED_LANGS,
  applyTranslation,
  canTurn,
  captionProblems,
  drawProblems,
  drawnWeight,
  fontsFor,
  hasLanguage,
  isStackedVertical,
  mapFont,
  needsFont,
  shardOf,
  templateLanguages,
  textElements,
  translationElements,
  zhTwFromTemplate,
  zhTwFromZh,
  type TemplateTranslation,
} from '../scripts/translations-core.mjs'
import {
  buildTranslations,
  chineseConverters,
  chineseScriptProblems,
  isSimplifiedTemplate,
  readFamilies,
  readTemplate,
  readerTranslation,
  storedProblems,
  translatedIds,
  translationLangs,
} from '../scripts/build-translations.mjs'
import {
  apply,
  extract,
  itemProblems,
  jobItem,
  makeJob,
  polish,
  overflowOf,
  ownSizes,
  keptOriginal,
  smallerSize,
  translationFromJob,
} from '../tools/translations.mjs'
import { sourceHash } from '../scripts/translation-sources.mjs'
import { loadTemplate, translationLang } from './index'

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

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const families = readFamilies() as Record<string, { category: string; subsets: string[] }>

type El = Record<string, unknown> & { id: string; type: string }
const text = (id: string, value: string, extra: Record<string, unknown> = {}): El => ({
  id,
  type: 'text',
  x: 0,
  y: 0,
  width: 400,
  height: 60,
  rotation: 0,
  opacity: 1,
  text: value,
  fontFamily: 'Montserrat',
  fontSize: 40,
  fontWeight: 700,
  lineHeight: 1.2,
  letterSpacing: 0,
  ...extra,
})
const fixture = () => ({
  id: 'poster-fixture',
  name: 'Spring Fair',
  category: 'poster',
  tags: ['a', 'b', 'c'],
  width: 800,
  height: 1000,
  palette: ['#000', '#fff'],
  i18n: { fr: { name: 'Foire de printemps' }, zh: { name: '春季集市' } },
  pages: [
    {
      id: 'p1',
      background: '#fff',
      elements: [
        text('t1', 'Spring Fair'),
        text('t2', 'שלום', {
          fontFamily: 'Heebo',
          paragraphs: [{ runs: [{ text: 'שלום' }], rtl: true }],
        }),
        {
          id: 'g',
          type: 'group',
          children: [text('t3', 'Open daily'), text('t4', '2026')],
        },
      ],
    },
  ],
})

const pictureFixture = () => ({
  ...fixture(),
  category: 'website',
  lang: 'en',
  pages: [
    {
      id: 'p1',
      elements: [
        {
          id: 'group',
          type: 'group',
          children: [
            { id: 'photo', type: 'image', alt: 'A path through the trees' },
            { id: 'decorative', type: 'image', alt: '' },
            { id: 'unlabelled', type: 'image' },
          ],
        },
      ],
    },
  ],
})

describe('applying a translation', () => {
  it('extracts an image alt with its own key and instructions for the translator', () => {
    const dir = tempDir('gladoffice-tr-alt-')
    const t = pictureFixture()
    mkdirSync(join(dir, 'templates'))
    writeFileSync(join(dir, 'templates', `${t.id}.json`), JSON.stringify(t))
    const jobs = join(dir, 'jobs')
    expect(extract({ ids: [t.id], lang: 'fr', out: jobs, root: dir })).toHaveLength(1)
    const job = JSON.parse(readFileSync(join(jobs, `${t.id}.fr.json`), 'utf8'))
    expect(job.items).toEqual([
      {
        key: 'p1/photo#alt',
        text: 'A path through the trees',
        note: 'image text alternative, <= 125 characters',
        maxChars: 125,
      },
    ])
  })

  it('opens a template with the translated alt from its language pack', async () => {
    const dir = tempDir('gladoffice-tr-alt-pack-')
    const t = pictureFixture()
    mkdirSync(join(dir, 'templates'))
    writeFileSync(join(dir, 'templates', `${t.id}.json`), JSON.stringify(t))
    const jobs = join(dir, 'jobs')
    mkdirSync(jobs)
    writeFileSync(
      join(jobs, `${t.id}.zh.json`),
      JSON.stringify({
        id: t.id,
        targetLang: 'zh',
        items: [{ key: 'p1/photo#alt', text: 'A path through the trees', translation: '树间小径' }],
      }),
    )
    expect(apply({ dir: jobs, root: dir })[0]!.problems).toEqual([])
    const out = join(dir, 'out')
    await buildTranslations({ root: dir, out })
    for (const [lang, alt] of [
      ['zh', '树间小径'],
      ['zh-TW', '樹間小徑'],
    ] as const) {
      const shard = JSON.parse(readFileSync(join(out, lang, `${shardOf(t.id)}.json`), 'utf8'))
      expect(shard[t.id]).toMatchObject({ texts: { 'p1/photo#alt': alt } })
      expect(shard[t.id].fonts).toBeUndefined()
      const opened = applyTranslation(t, shard[t.id], lang)
      expect(opened.pages[0]!.elements[0]!.children[0]!.alt).toBe(alt)
    }
    expect(t.pages[0]!.elements[0]!.children[0]!.alt).toBe('A path through the trees')
  })

  it('a text given another font takes the nearest weight the font has', () => {
    const t = fixture()
    const els = t.pages[0]!.elements as Record<string, unknown>[]
    const runs = [{ text: 'Spring', fontWeight: 800 }, { text: ' Fair' }]
    Object.assign(els[0]!, { fontWeight: 700, paragraphs: [{ runs }] })
    const weights = (family: string) => {
      const tr = { texts: {}, fonts: { [`p1/${els[0]!.id}`]: family } }
      const opened = applyTranslation(t, tr, 'zh', readFamilies()) as typeof t
      const el = opened.pages[0]!.elements[0] as unknown as {
        fontWeight: number
        paragraphs: { runs: { fontWeight?: number }[] }[]
      }
      return [el.fontWeight, el.paragraphs[0]!.runs.map((r) => r.fontWeight)]
    }
    expect(weights('ZCOOL QingKe HuangYou')).toEqual([400, [400, undefined]])
    expect(weights('Noto Sans SC')).toEqual([700, [800, undefined]])
    // a variable font draws what lies between two of its weights
    expect(drawnWeight(650, [400, 500, 600, 700])).toBe(650)
    expect([500, 550, 600, 900].map((w) => drawnWeight(w, [400, 700]))).toEqual([
      400, 700, 700, 700,
    ])
    expect(drawnWeight(300, [400])).toBe(400)
  })

  it('keeps an image alt as written when the translation has no alt key', () => {
    const t = pictureFixture()
    const opened = applyTranslation(t, { texts: {}, name: 'Foire de printemps' }, 'fr')
    expect(opened.pages[0]!.elements[0]!.children[0]!.alt).toBe('A path through the trees')
  })

  it('a template with a post opened in another language shows the translated post fields', () => {
    const t = fixture()
    const page = t.pages[0] as Record<string, unknown>
    page.role = 'article'
    page.post = {
      date: '2026-03-12',
      author: 'Ana Lima',
      category: 'Workshops',
      tags: ['Clay', 'Glaze'],
      excerpt: 'How a bowl is thrown.',
    }
    const fields = { author: 'Ana Lima', category: 'Ateliers', tags: ['Argile', 'Émail'] }
    const out = applyTranslation(t, { texts: {}, post: { p1: fields } }, 'fr')
    // the date is a day, not text; a field the translation lacks stays as written
    expect((out.pages[0] as Record<string, unknown>).post).toEqual({
      date: '2026-03-12',
      author: 'Ana Lima',
      category: 'Ateliers',
      tags: ['Argile', 'Émail'],
      excerpt: 'How a bowl is thrown.',
    })
    // the template itself is unchanged
    expect((page.post as { category: string }).category).toBe('Workshops')
  })

  it('a template opens in the reader’s language: texts, then fonts and sizes', () => {
    const t = fixture()
    const out = applyTranslation(
      t,
      {
        texts: { 'p1/t1': '春季集市', 'p1/t2': '你好', 'p1/t3': '每日开放' },
        fonts: { 'p1/t1': 'Noto Sans SC', 'p1/t2': 'Noto Sans SC', 'p1/t3': 'Noto Sans SC' },
        sizes: { 'p1/t1': 34 },
      },
      'zh',
    )
    const els = textElements(out)
    const byKey = Object.fromEntries(els.map(({ key, el }) => [key, el]))
    expect(byKey['p1/t1']).toMatchObject({
      text: '春季集市',
      fontFamily: 'Noto Sans SC',
      fontSize: 34,
    })
    // the right-to-left paragraph setting goes with the text it described
    expect(byKey['p1/t2']!.paragraphs).toBeUndefined()
    expect(byKey['p1/t3']).toMatchObject({ text: '每日开放', fontSize: 40 })
    expect(byKey['p1/t4']!.text).toBe('2026')
    expect(out.name).toBe('春季集市')
    expect((out as { lang?: string }).lang).toBe('zh')
    // the source stays as it was (it is shared by every card)
    expect(textElements(t)[0]!.el.text).toBe('Spring Fair')
  })

  it('a translated text keeps the links of its runs where their text appears in it', () => {
    const t = {
      ...fixture(),
      pages: [
        {
          id: 'p1',
          background: '#fff',
          elements: [
            text('c', 'Write to hi@leaf.example or call +1 212 555 0100.', {
              paragraphs: [
                {
                  runs: [
                    { text: 'Write to ' },
                    { text: 'hi@leaf.example', href: 'mailto:hi@leaf.example' },
                    { text: ' or call ', fontWeight: 700 },
                    { text: '+1 212 555 0100', href: 'tel:+12125550100' },
                    { text: '.' },
                  ],
                },
              ],
            }),
          ],
        },
      ],
    }
    const out = applyTranslation(
      t,
      { texts: { 'p1/c': 'Écrivez à hi@leaf.example\nou appelez le +1 212 555 0100.' } },
      'fr',
    )
    const el = elOf(out, 'p1/c') as { text: string; paragraphs?: { runs: object[] }[] }
    expect(el.text).toBe('Écrivez à hi@leaf.example\nou appelez le +1 212 555 0100.')
    // only the links go with the text; the other run settings described the source wording
    expect(el.paragraphs).toEqual([
      {
        runs: [{ text: 'Écrivez à ' }, { text: 'hi@leaf.example', href: 'mailto:hi@leaf.example' }],
      },
      {
        runs: [
          { text: 'ou appelez le ' },
          { text: '+1 212 555 0100', href: 'tel:+12125550100' },
          { text: '.' },
        ],
      },
    ])
    // a translation that changed the address keeps the text and drops that link
    const changed = applyTranslation(
      t,
      { texts: { 'p1/c': 'Écrivez à salut@leaf.example.' } },
      'fr',
    )
    expect(elOf(changed, 'p1/c')).not.toHaveProperty('paragraphs')
  })

  /** a template whose page holds one stacked vertical box (one character per line) */
  const stacked = (extra: Record<string, unknown> = {}) => ({
    ...fixture(),
    pages: [
      {
        id: 'p1',
        background: '#fff',
        elements: [
          text('v', '日\n曜\n定\n休', { x: 100, y: 40, width: 16, height: 58, ...extra }),
          text('h', '日曜定休', { x: 200, y: 40, width: 120, height: 20 }),
        ],
      },
    ],
  })
  const elOf = (t: unknown, key: string) =>
    textElements(t as Parameters<typeof textElements>[0]).find((e) => e.key === key)!.el

  it('a Latin translation of a stacked vertical box runs along the column, turned a quarter', () => {
    const turned = { texts: { 'p1/v': 'Closed\nSun' }, turns: ['p1/v'] }
    for (const lang of ['en', 'fr', 'es']) {
      // the same centre (108, 69), width and height swapped, a quarter turn clockwise,
      // its height fixed and its lines centred on the column
      expect(elOf(applyTranslation(stacked(), turned, lang), 'p1/v'), lang).toMatchObject({
        text: 'Closed\nSun',
        x: 79,
        y: 61,
        width: 58,
        height: 16,
        rotation: 90,
        autoHeight: false,
        verticalAlign: 'middle',
      })
    }
    // an already turned column turns on from its own angle
    expect(elOf(applyTranslation(stacked({ rotation: 350 }), turned, 'en'), 'p1/v').rotation).toBe(
      80,
    )
    // the source stays as it was
    expect(elOf(stacked(), 'p1/v')).toMatchObject({ width: 16, height: 58, rotation: 0 })
    // only check --fix-sizes turns a box: Latin text in a stacked vertical one
    const [v, h] = textElements(stacked()).map(({ el }) => el)
    expect(canTurn(v!, 'Closed Sundays', 'en')).toBe(true)
    expect(canTurn(v!, '周\n日', 'zh')).toBe(false)
    expect(canTurn(v!, '日\n曜', 'en')).toBe(false)
    expect(canTurn(h!, 'Closed Sundays', 'en')).toBe(false)
    expect(isStackedVertical(text('w', '日\n曜', { width: 120, height: 60 }))).toBe(false)
    // a blank line is a gap in the column; whole words are not a column of characters
    const gap = text('g', '営\n業\n \n十\n一', { width: 16, height: 80 })
    expect(isStackedVertical(gap)).toBe(true)
    expect(isStackedVertical(text('o', 'Old\nCity', { width: 16, height: 80 }))).toBe(false)
  })

  it('a stacked vertical box stays a column unless its translation turns it', () => {
    // short words stacked to fit the column, as translators wrote them
    const words = applyTranslation(stacked(), { texts: { 'p1/v': 'Old\nCity' } }, 'en')
    expect(elOf(words, 'p1/v')).toMatchObject({ width: 16, height: 58, rotation: 0 })
    // a turn named for a horizontal box changes nothing
    const h = applyTranslation(stacked(), { texts: { 'p1/h': 'Closed' }, turns: ['p1/h'] }, 'en')
    expect(elOf(h, 'p1/h')).toMatchObject({ width: 120, height: 20, rotation: 0 })
  })

  it('re-translating a turned text drops its turn, other turns stay', () => {
    const t = stacked()
    t.pages[0]!.elements.push(text('v2', '月\n曜', { x: 300, width: 16, height: 40 }))
    const previous = {
      texts: { 'p1/v': 'Closed Sundays', 'p1/v2': 'Mondays' },
      turns: ['p1/v', 'p1/v2'],
      source: {},
    }
    const job = {
      id: t.id,
      targetLang: 'en',
      mode: 'stale',
      items: [{ key: 'p1/v', text: '日\n曜\n定\n休', translation: 'Closed on Sundays' }],
    }
    // tools/translations.mjs is untyped JavaScript: `previous` defaults to null
    const { translation } = translationFromJob(job, t, families, previous as never)
    expect((translation as TemplateTranslation).turns).toEqual(['p1/v2'])
  })

  it('names an English translation with the template’s own name', () => {
    expect(applyTranslation(fixture(), { texts: {} }, 'en').name).toBe('Spring Fair')
    expect(applyTranslation(fixture(), { texts: {}, name: '春季市集' }, 'zh-TW').name).toBe(
      '春季市集',
    )
  })

  it('a loaded translation carries its name, description and tags in i18n', () => {
    const es = applyTranslation(
      fixture(),
      { texts: {}, name: 'Feria de primavera', description: 'Un cartel.', tags: ['cartel'] },
      'es',
    ) as { i18n: Record<string, unknown> }
    expect(es.i18n.es).toEqual({
      name: 'Feria de primavera',
      description: 'Un cartel.',
      tags: ['cartel'],
    })
    // French and Chinese keep the template's own i18n; English has none
    const fr = applyTranslation(fixture(), { texts: {} }, 'fr') as { i18n: Record<string, unknown> }
    expect(fr.i18n.fr).toEqual({ name: 'Foire de printemps' })
    const en = applyTranslation(fixture(), { texts: {} }, 'en') as { i18n: Record<string, unknown> }
    expect(en.i18n.en).toBeUndefined()
  })

  it('lists a template’s own language first, then its translations', () => {
    expect(templateLanguages({ lang: 'fr', tr: ['ko', 'en', 'zh-TW', 'zh', 'es'] })).toEqual([
      'fr',
      'en',
      'zh',
      'zh-TW',
      'es',
      'ko',
    ])
    expect(templateLanguages({ lang: 'zh', tr: ['en', 'zh-TW'] })).toEqual(['zh', 'en', 'zh-TW'])
    // a language no reader has still comes first: it is the original
    expect(templateLanguages({ lang: 'de', tr: ['en'] })).toEqual(['de', 'en'])
    expect(templateLanguages({ lang: 'und' })).toEqual([])
  })

  it('knows which texts carry language', () => {
    for (const s of ['Open daily', 'Hi', '春', 'No. 9', 'Café'])
      expect(hasLanguage(s), s).toBe(true)
    for (const s of ['2026', 'AJ', 'K & M', '€12 / 49%', 'hello@studio.com', '@studio', '{{name}}'])
      expect(hasLanguage(s), s).toBe(false)
  })
})

describe('fonts for a translation', () => {
  it('a Chinese translation of a Latin-font template uses a CJK font', () => {
    const t = fixture()
    const fonts = fontsFor(t, { 'p1/t1': '春季集市', 'p1/t3': '每日开放' }, 'zh', families)
    expect(fonts).toEqual({ 'p1/t1': 'Noto Sans SC', 'p1/t3': 'Noto Sans SC' })
    // a serif and a heavy display face keep their kind
    expect(needsFont('Playfair Display', '春', 'zh', families)).toBe(true)
    const zhOf = (family: string) => {
      const one = fixture()
      ;(one.pages[0]!.elements[0] as El).fontFamily = family
      return fontsFor(one, { 'p1/t1': '春' }, 'zh', families)['p1/t1']
    }
    expect(zhOf('Playfair Display')).toBe('Noto Serif SC')
    expect(zhOf('Black Ops One')).toBe('ZCOOL QingKe HuangYou')
    expect(zhOf('Caveat')).toBe('Ma Shan Zheng')
    // Japanese and Korean faces lack Simplified glyphs; a Simplified face is kept
    expect(zhOf('Noto Sans JP')).toBe('Noto Sans SC')
    expect(zhOf('Noto Serif KR')).toBe('Noto Serif SC')
    expect(zhOf('Noto Sans SC')).toBeUndefined()
  })

  it('an English or French translation of a CJK template takes a Latin face of its kind', () => {
    const enOf = (family: string, value = 'Tea house') => {
      const one = fixture()
      ;(one.pages[0]!.elements[0] as El).fontFamily = family
      return fontsFor(one, { 'p1/t1': value }, 'en', families)['p1/t1']
    }
    expect(enOf('Noto Sans JP')).toBe('Source Sans 3')
    expect(enOf('Noto Serif SC')).toBe('Source Serif 4')
    expect(enOf('IBM Plex Sans KR')).toBe('IBM Plex Sans')
    // a Hebrew or Arabic face with Latin glyphs draws the translation itself
    expect(enOf('Heebo')).toBeUndefined()
    expect(enOf('Cairo')).toBeUndefined()
    // French letters beyond the latin subset need latin-ext
    expect(needsFont('Montserrat', 'Ÿ', 'fr', families)).toBe(false)
  })

  it('a Japanese or Korean translation takes a face of its kind with kana or hangul', () => {
    const of = (family: string, lang: string, value: string) => {
      const one = fixture()
      ;(one.pages[0]!.elements[0] as El).fontFamily = family
      return fontsFor(one, { 'p1/t1': value }, lang, families)['p1/t1']
    }
    expect(of('Montserrat', 'ja', '春のフェア')).toBe('Noto Sans JP')
    expect(of('Playfair Display', 'ja', '春のフェア')).toBe('Noto Serif JP')
    expect(of('Anton', 'ja', '春のフェア')).toBe('Dela Gothic One')
    expect(of('Caveat', 'ja', '春のフェア')).toBe('Klee One')
    expect(of('IBM Plex Mono', 'ja', '春のフェア')).toBe('Noto Sans JP')
    expect(of('Noto Sans SC', 'ja', '春のフェア')).toBe('Noto Sans JP')
    expect(of('Noto Serif KR', 'ja', '春のフェア')).toBe('Noto Serif JP')
    expect(of('Ma Shan Zheng', 'ja', '春のフェア')).toBe('Yuji Syuku')
    expect(of('Fredoka', 'ja', '春のフェア')).toBe('Zen Maru Gothic')
    expect(of('Zen Kaku Gothic New', 'ja', '春のフェア')).toBeUndefined()
    expect(of('Montserrat', 'ko', '봄 장터')).toBe('Noto Sans KR')
    expect(of('Playfair Display', 'ko', '봄 장터')).toBe('Noto Serif KR')
    expect(of('Archivo Black', 'ko', '봄 장터')).toBe('Black Han Sans')
    expect(of('Bebas Neue', 'ko', '봄 장터')).toBe('Do Hyeon')
    expect(of('Caveat', 'ko', '봄 장터')).toBe('Nanum Pen Script')
    expect(of('IBM Plex Mono', 'ko', '봄 장터')).toBe('Nanum Gothic Coding')
    expect(of('Noto Sans JP', 'ko', '봄 장터')).toBe('Noto Sans KR')
    expect(of('IBM Plex Sans JP', 'ko', '봄 장터')).toBe('IBM Plex Sans KR')
    expect(of('Gothic A1', 'ko', '봄 장터')).toBeUndefined()
  })

  it('a Spanish translation keeps a Latin family that draws its letters', () => {
    expect(needsFont('Montserrat', '¡Feria de primavera! ¿Señal?', 'es', families)).toBe(false)
    expect(needsFont('Nixie One', 'Año nuevo', 'es', families)).toBe(false)
    // letters beyond the latin subset (a Polish name) need latin-ext
    expect(needsFont('Nixie One', 'Łódź', 'es', families)).toBe(true)
    expect(mapFont('Noto Serif JP', 'es', families)).toBe('Source Serif 4')
    expect(needsFont('Noto Sans KR', 'Feria', 'es', families)).toBe(true)
  })

  it('every family in the font table is hosted and draws its language', () => {
    for (const [lang, table] of Object.entries(FONT_MAP))
      for (const family of [...Object.values(table.byCategory), ...Object.values(table.byFamily)]) {
        expect(families[family], family).toBeDefined()
        expect(families[family]!.subsets, `${lang}: ${family}`).toContain(table.needs)
      }
  })
})

describe('zh-TW', () => {
  it('Japanese originals never generate zh-TW without a zh translation', async () => {
    const dir = tempDir('gladoffice-tr-ja-')
    const { toTw } = await chineseConverters()
    for (const id of [
      'business-card-coffee-roastery-swiss-international-g553',
      'business-card-local1000-wagashi-hanagoromo-g20764',
      'logo-kasumi-woven-whisk-g7008',
      'logo-local1000-dental-clinic-gritty-textured-g20690',
    ]) {
      const t = readTemplate(id)
      expect(await isSimplifiedTemplate(t), id).toBe(false)
      expect(zhTwFromTemplate(t, toTw, families), id).toBeNull()
      expect(await readerTranslation(t, 'zh-TW', dir, families), id).toBeNull()
      expect(await translationLangs(t, dir), id).toEqual([])
    }
  })

  it('zh-TW is generated from the zh translation', async () => {
    const { toTw } = await chineseConverters()
    const t = fixture()
    const zh: TemplateTranslation = {
      texts: { 'p1/t1': '春季软件集市', 'p1/t3': '每日开放' },
      fonts: { 'p1/t1': 'Noto Sans SC', 'p1/t3': 'Ma Shan Zheng' },
      sizes: { 'p1/t1': 36 },
    }
    const tw = zhTwFromZh(t, zh, toTw, families)
    expect(tw.texts['p1/t1']).toBe('春季軟體集市')
    expect(tw.texts['p1/t3']).toBe('每日開放')
    expect(tw.fonts).toEqual({ 'p1/t1': 'Noto Sans TC', 'p1/t3': 'LXGW WenKai TC' })
    expect(tw.sizes).toEqual({ 'p1/t1': 36 })
    expect(tw.name).toBe('春季集市')
  })

  it('a generated zh-TW translation carries the name, description and tags in Traditional Chinese', async () => {
    const { toTw } = await chineseConverters()
    const t = fixture() as ReturnType<typeof fixture> & { i18n: { zh: Record<string, unknown> } }
    t.i18n.zh = { name: '软件集市', description: '一张“春季”海报。', tags: ['海报', '软件'] }
    const fromZh = zhTwFromZh(t, { texts: { 'p1/t1': '集市' } }, toTw, families)
    const els = t.pages[0]!.elements as El[]
    els[0] = text('t1', '软件集市', { fontFamily: 'Noto Sans SC' })
    const fromTemplate = zhTwFromTemplate(t, toTw, families)!
    for (const tw of [fromZh, fromTemplate])
      expect(tw).toMatchObject({
        name: '軟體集市',
        description: '一張「春季」海報。',
        tags: ['海報', '軟體'],
      })
  })

  it('zh-TW keeps the zh family for a text without Chinese characters', async () => {
    const { toTw } = await chineseConverters()
    const t = fixture()
    const zh: TemplateTranslation = {
      texts: { 'p1/t1': 'Kim Seo-yeon', 'p1/t3': '每日开放' },
      fonts: { 'p1/t1': 'Ma Shan Zheng', 'p1/t3': 'Ma Shan Zheng' },
    }
    const tw = zhTwFromZh(t, zh, toTw, families)
    // nothing Traditional to draw: the family whose fit zh checked stays
    expect(tw.fonts).toEqual({ 'p1/t1': 'Ma Shan Zheng', 'p1/t3': 'LXGW WenKai TC' })
    expect(needsFont('Ma Shan Zheng', 'Kim Seo-yeon', 'zh-TW', families)).toBe(false)
    expect(needsFont('Ma Shan Zheng', 'Kim Seo-yeon', 'zh', families)).toBe(false)
    expect(needsFont('Montserrat', 'Kim Seo-yeon', 'zh', families)).toBe(true)
  })

  it('a Chinese translation draws pixel faces in Fusion Pixel 12px', () => {
    // template-semantics.md, Translations: the pixel Chinese face on font1 (2026-11-19)
    for (const family of ['Jersey 25', 'Pixelify Sans', 'Press Start 2P', 'VT323', 'DotGothic16']) {
      expect(needsFont(family, '像素冒险', 'zh', families), family).toBe(true)
      expect(mapFont(family, 'zh', families), family).toBe('Fusion Pixel 12px')
    }
    expect(needsFont('Fusion Pixel 12px', '像素冒险', 'zh', families)).toBe(false)
    // zh-TW keeps it: it draws Traditional characters
    expect(needsFont('Fusion Pixel 12px', '像素冒險 臺灣', 'zh-TW', families)).toBe(false)
    // Japanese keeps its own pixel face; a Latin translation takes a Latin pixel face
    expect(mapFont('Press Start 2P', 'ja', families)).toBe('DotGothic16')
    expect(needsFont('Fusion Pixel 12px', 'Pixel quest', 'en', families)).toBe(true)
    expect(mapFont('Fusion Pixel 12px', 'en', families)).toBe('Pixelify Sans')
  })

  it('zh-TW draws ZCOOL QingKe HuangYou text in its condensed Traditional match', () => {
    expect(mapFont('ZCOOL QingKe HuangYou', 'zh-TW', families)).toBe('WDXL Lubrifont TC')
  })

  it('zh-TW sizes of its own apply over the zh sizes', async () => {
    const dir = tempDir('gladoffice-tr-tw-')
    for (const sub of ['templates', 'translations/zh', 'translations/zh-TW'])
      mkdirSync(join(dir, sub), { recursive: true })
    const write = (path: string, value: unknown) =>
      writeFileSync(join(dir, path), JSON.stringify(value))
    const t = fixture()
    write('templates/poster-fixture.json', t)
    write('translations/zh/poster-fixture.json', {
      texts: { 'p1/t1': '春季软件集市', 'p1/t3': '每日开放' },
      sizes: { 'p1/t1': 36, 'p1/t3': 37 },
    })
    write('translations/zh-TW/poster-fixture.json', { sizes: { 'p1/t1': 32, 'p1/t3': 38 } })
    const tw = (await readerTranslation(t, 'zh-TW', dir, families))!
    // a zh size that shrank below zh-TW's own wins
    expect(tw.sizes).toEqual({ 'p1/t1': 32, 'p1/t3': 37 })
    // only the sizes that differ from zh's are stored
    expect(ownSizes({ 'p1/t1': 32, 'p1/t3': 37 }, { 'p1/t1': 36, 'p1/t3': 37 })).toEqual({
      'p1/t1': 32,
    })
    // a template written in Simplified Chinese has no zh file: the sizes apply all the same
    const simplified = fixture()
    simplified.id = 'poster-simplified'
    ;(simplified.pages[0]!.elements as El[]).splice(0, 2, text('t1', '春季软件集市开幕了'))
    write('templates/poster-simplified.json', simplified)
    write('translations/zh-TW/poster-simplified.json', { sizes: { 'p1/t1': 30 } })
    const own = (await readerTranslation(simplified, 'zh-TW', dir, families))!
    expect(own.texts['p1/t1']).toBe('春季軟體集市開幕了')
    expect(own.sizes).toEqual({ 'p1/t1': 30 })
  })

  it('re-applying a zh job keeps zh-TW sizes only for unchanged texts', () => {
    const dir = tempDir('gladoffice-tr-tw-apply-')
    for (const sub of ['templates', 'translations/zh', 'translations/zh-TW', 'jobs'])
      mkdirSync(join(dir, sub), { recursive: true })
    writeFileSync(join(dir, 'templates', 'poster-fixture.json'), JSON.stringify(fixture()))
    writeFileSync(
      join(dir, 'translations', 'zh', 'poster-fixture.json'),
      JSON.stringify({
        texts: { 'p1/t1': '春季集市', 'p1/t3': '每日开放' },
        sizes: { 'p1/t1': 37, 'p1/t3': 37 },
      }),
    )
    const twPath = join(dir, 'translations', 'zh-TW', 'poster-fixture.json')
    writeFileSync(twPath, JSON.stringify({ sizes: { 'p1/t1': 34, 'p1/t3': 34 } }))
    const job = {
      id: 'poster-fixture',
      sourceLang: 'en',
      targetLang: 'zh',
      items: [
        { key: 'p1/t1', text: 'Spring Fair', translation: '春季集市' },
        { key: 'p1/t3', text: 'Open daily', translation: '天天开放' },
      ],
    }
    const jobPath = join(dir, 'jobs', 'poster-fixture.zh.json')
    writeFileSync(jobPath, JSON.stringify(job))
    expect(apply({ dir: join(dir, 'jobs'), root: dir })[0]).toMatchObject({ written: true })
    expect(JSON.parse(readFileSync(twPath, 'utf8'))).toEqual({ sizes: { 'p1/t1': 34 } })
    // no zh-TW size left: the file goes
    job.items[0]!.translation = '春季市集'
    writeFileSync(jobPath, JSON.stringify(job))
    apply({ dir: join(dir, 'jobs'), root: dir })
    expect(existsSync(twPath)).toBe(false)
  })

  it('zh-TW uses the interface converter: Taiwan corner quotes and spreadsheet words', async () => {
    const { toTw } = await chineseConverters()
    expect(toTw('点击“保存”')).toBe('點選「儲存」')
    expect(toTw('选中单元格')).toBe('選取儲存格')
  })

  it('gives every Chinese text of a Simplified template a Traditional family', async () => {
    const { toTw } = await chineseConverters()
    const t = fixture()
    const els = t.pages[0]!.elements as El[]
    els[0] = text('t1', '新茶上市', { fontFamily: 'WDXL Lubrifont SC' })
    els[1] = text('t2', '软件', { fontFamily: 'Noto Sans SC' })
    const tw = zhTwFromTemplate(t, toTw, families)!
    // only the changed text is stored; both take a Traditional family
    expect(tw.texts).toEqual({ 'p1/t2': '軟體' })
    expect(tw.fonts).toEqual({ 'p1/t1': 'WDXL Lubrifont TC', 'p1/t2': 'Noto Sans TC' })
  })

  it('a Simplified Chinese template gets a generated zh-TW translation', async () => {
    const simplified = TEMPLATE_INDEX.find((m) => m.lang === 'zh' && m.tr?.includes('zh-TW'))!
    const tw = await readerTranslation(readTemplate(simplified.id), 'zh-TW')
    expect(tw && Object.keys(tw.texts).length).toBeGreaterThan(0)
    // every Chinese template, those first written in Traditional Chinese included
    for (const m of TEMPLATE_INDEX.filter((m) => m.lang === 'zh'))
      expect(m.tr, m.id).toContain('zh-TW')
  })

  it('every Chinese template is written in Simplified Chinese, in families with Simplified glyphs', async () => {
    const problems: string[] = []
    for (const file of readdirSync(join(root, 'templates')).filter((f) => f.endsWith('.json'))) {
      const t = readTemplate(file.slice(0, -'.json'.length))
      for (const p of await chineseScriptProblems(t, families)) problems.push(`${t.id}: ${p}`)
    }
    expect(problems).toEqual([])
  }, 120_000)

  it('reports Traditional text, a Traditional-only family and a Traditional i18n.zh', async () => {
    const t = fixture() as ReturnType<typeof fixture> & { i18n: { zh: Record<string, unknown> } }
    const els = t.pages[0]!.elements as El[]
    els.splice(0, els.length, text('t1', '臺北軟體與資訊週', { fontFamily: 'Noto Sans TC' }))
    t.i18n.zh = { name: '臺北資訊週', tags: ['軟體', '資訊', '海報'] }
    expect(await chineseScriptProblems(t, families)).toEqual([
      expect.stringMatching(/Traditional/),
      expect.stringMatching(/p1\/t1: Noto Sans TC/),
      expect.stringMatching(/i18n\.zh/),
    ])
    els[0] = text('t1', '台北软件与信息周', { fontFamily: 'Noto Sans SC' })
    t.i18n.zh = { name: '台北信息周', tags: ['软件', '信息', '海报'] }
    expect(await chineseScriptProblems(t, families)).toEqual([])
  })
})

describe('shards', () => {
  it('zh-TW source selection uses templates and zh translations instead of catalogue metadata', async () => {
    const dir = tempDir('gladoffice-tr-sources-')
    for (const sub of ['templates', 'src', 'translations/zh', 'translations/zh-TW'])
      mkdirSync(join(dir, sub), { recursive: true })
    const write = (path: string, value: unknown) =>
      writeFileSync(join(dir, path), JSON.stringify(value))
    const japanese = readTemplate('business-card-kuroba-roast-dial-g13021')
    const translated = { ...japanese, id: 'translated-japanese' }
    const simplified = fixture()
    simplified.id = 'simplified'
    simplified.pages[0]!.elements = [
      text('t1', '春季软件集市开幕了'),
      { id: 'photo', type: 'image', alt: '树间小径' },
    ]
    for (const t of [japanese, translated, simplified]) write(`templates/${t.id}.json`, t)
    const key = textElements(translated)[0]!.key
    const zh = { texts: { [key]: '春季软件集市' } }
    write(`translations/zh/${translated.id}.json`, zh)
    write(`translations/zh-TW/${japanese.id}.json`, { sizes: { [key]: 30 } })
    write('src/index.json', [
      { id: japanese.id, lang: 'zh', tr: ['zh-TW'] },
      { id: simplified.id, lang: 'ja' },
    ])
    expect(await translatedIds('zh-TW', dir)).toEqual(['simplified', 'translated-japanese'])
    expect(await translationLangs(translated, dir)).toEqual(['zh', 'zh-TW'])
    expect(await buildTranslations({ root: dir, out: join(dir, 'out') })).toEqual({
      en: 0,
      fr: 0,
      zh: 1,
      'zh-TW': 2,
      es: 0,
      ja: 0,
      ko: 0,
    })
    const tw = Object.assign(
      {},
      ...readdirSync(join(dir, 'out', 'zh-TW')).map((file) =>
        JSON.parse(readFileSync(join(dir, 'out', 'zh-TW', file), 'utf8')),
      ),
    )
    expect(Object.keys(tw).sort()).toEqual(['simplified', 'translated-japanese'])
    expect(tw[translated.id].texts[key]).toBe('春季軟體集市')
    expect(tw.simplified.texts['p1/t1']).toBe('春季軟體集市開幕了')
    expect(tw.simplified.texts['p1/photo#alt']).toBe('樹間小徑')
  })

  it('a Spanish, Japanese or Korean reader gets the translation of their language', async () => {
    const dir = tempDir('gladoffice-tr-readers-')
    mkdirSync(join(dir, 'templates'))
    const t = fixture()
    writeFileSync(join(dir, 'templates', `${t.id}.json`), JSON.stringify(t))
    const own = { es: 'Feria de primavera', ja: '春のフェア', ko: '봄 장터' }
    for (const [lang, value] of Object.entries(own)) {
      mkdirSync(join(dir, 'translations', lang), { recursive: true })
      writeFileSync(
        join(dir, 'translations', lang, `${t.id}.json`),
        JSON.stringify({ texts: { 'p1/t1': value }, name: value }),
      )
    }
    expect(await translationLangs(t, dir)).toEqual(['es', 'ja', 'ko'])
    const out = join(dir, 'out')
    expect(await buildTranslations({ root: dir, out })).toEqual({
      en: 0,
      fr: 0,
      zh: 0,
      'zh-TW': 0,
      es: 1,
      ja: 1,
      ko: 1,
    })
    for (const [lang, value] of Object.entries(own)) {
      const shard = JSON.parse(readFileSync(join(out, lang, `${shardOf(t.id)}.json`), 'utf8'))
      const opened = applyTranslation(t, shard[t.id], lang)
      expect(textElements(opened)[0]!.el.text).toBe(value)
      expect(opened.name).toBe(value)
    }
    // the reader's UI language picks the translation of the same name, and no other
    const listed = TEMPLATE_INDEX.find((m) => m.tr?.length)!
    expect(translationLang(listed.id, 'ja')).toBe(listed.tr!.includes('ja') ? 'ja' : null)
    expect(translationLang(listed.id, 'de')).toBeNull()
    expect(translationLang(listed.id, 'pt')).toBeNull()
  })

  it('a template’s shard is two hex digits of its id’s FNV-1a hash', () => {
    expect(shardOf('')).toBe('c5') // 0x811c9dc5
    expect(shardOf('poster-x')).toMatch(/^[0-9a-f]{2}$/)
    expect(shardOf('poster-x')).toBe(shardOf('poster-x'))
  })

  it('packs each language into shards and generates zh-TW', async () => {
    const dir = tempDir('gladoffice-tr-')
    mkdirSync(join(dir, 'templates'))
    mkdirSync(join(dir, 'translations', 'zh'), { recursive: true })
    mkdirSync(join(dir, 'translations', 'fr'), { recursive: true })
    writeFileSync(join(dir, 'templates', 'poster-fixture.json'), JSON.stringify(fixture()))
    const zh = { texts: { 'p1/t1': '春季软件集市' } }
    writeFileSync(join(dir, 'translations', 'zh', 'poster-fixture.json'), JSON.stringify(zh))
    writeFileSync(
      join(dir, 'translations', 'fr', 'poster-fixture.json'),
      JSON.stringify({ texts: { 'p1/t1': 'Foire' }, source: { 'p1/t1': '0123abcd' } }),
    )
    const out = join(dir, 'out')
    expect(await buildTranslations({ root: dir, out })).toEqual({
      en: 0,
      fr: 1,
      zh: 1,
      'zh-TW': 1,
      es: 0,
      ja: 0,
      ko: 0,
    })
    const shard = `${shardOf('poster-fixture')}.json`
    expect(readdirSync(join(out, 'zh-TW'))).toEqual([shard])
    const tw = JSON.parse(readFileSync(join(out, 'zh-TW', shard), 'utf8'))
    expect(tw['poster-fixture'].texts['p1/t1']).toBe('春季軟體集市')
    expect(readdirSync(join(out, 'en'))).toEqual([])
    // the source hashes stay in the repository: a reader downloads nothing more
    expect(JSON.parse(readFileSync(join(out, 'fr', shard), 'utf8'))).toEqual({
      'poster-fixture': { texts: { 'p1/t1': 'Foire' } },
    })
  })
})

describe('loading a translation', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  const withTr = TEMPLATE_INDEX.find((m) => m.tr?.includes('zh-TW'))!

  it('a template without a translation opens in its own language', async () => {
    expect(translationLang(withTr.id, 'de')).toBeNull()
    const own = await loadTemplate(withTr.id, 'de')
    expect(own).toEqual(await loadTemplate(withTr.id))
  }, 60_000)

  it('loads the shard from the template site only when the catalogue lists a translation', async () => {
    const site = 'https://tmpl.example.test/'
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    const raw = readTemplate(withTr.id)
    const key = textElements(raw)[0]!.key
    const fetch = vi.fn(async (url: URL) =>
      String(url).includes('/translations/')
        ? new Response(JSON.stringify({ [withTr.id]: { texts: { [key]: '測試' } } }))
        : new Response(JSON.stringify({ [withTr.id]: raw })),
    )
    vi.stubGlobal('fetch', fetch)
    const tw = await loadTemplate(withTr.id, 'zh-TW')
    expect(String(fetch.mock.calls[1]![0])).toBe(
      `${site}translations/zh-TW/${shardOf(withTr.id)}.json`,
    )
    expect(textElements(tw)[0]!.el.text).toBe('測試')
    fetch.mockClear()
    await loadTemplate(withTr.id, 'de')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('a translation that cannot load leaves the template in its own language', async () => {
    const site = 'https://tmpl.example.test/'
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
    // another shard than the test above fetched (shards are fetched once)
    const other = TEMPLATE_INDEX.find(
      (m) => m.tr?.includes('zh-TW') && shardOf(m.id) !== shardOf(withTr.id),
    )!
    const raw = readTemplate(other.id)
    vi.stubGlobal('fetch', async (url: URL) =>
      String(url).includes('/translations/')
        ? new Response('', { status: 404 })
        : new Response(JSON.stringify({ [other.id]: raw })),
    )
    const own = await loadTemplate(other.id, 'zh-TW')
    expect(textElements(own)[0]!.el.text).toBe(textElements(raw)[0]!.el.text)
  })

  describe('bundled', () => {
    it('a template opens in the reader’s language from the bundled shards', async () => {
      const tw = await loadTemplate(withTr.id, 'zh-TW')
      const expected = (await readerTranslation(readTemplate(withTr.id), 'zh-TW'))!
      const [key, value] = Object.entries(expected.texts)[0]!
      expect(textElements(tw).find((e) => e.key === key)!.el.text).toBe(value)
      expect(tw.lang).toBe('zh-TW')
    }, 60_000)
  })
})

describe('the translations tool', () => {
  it('keeps short Japanese labels in translation jobs', () => {
    const t = fixture()
    const labels = ['黒', '歯科', 'あ', 'ｶ', '茶']
    t.pages[0]!.elements = labels.map((s, i) => text(`t${i}`, s))
    expect(makeJob(t, 'ja', 'zh')!.items.map((i: { text: string }) => i.text)).toEqual(labels)
    for (const s of ['{{黒}}', '03-6804-1192', 'hello@kuroba.jp', 'AJ'])
      expect(hasLanguage(s), s).toBe(false)
  })

  it('extracts Japanese sources even when the catalogue says Chinese', () => {
    const dir = tempDir('gladoffice-tr-extract-ja-')
    for (const sub of ['templates', 'src', 'translations/en'])
      mkdirSync(join(dir, sub), { recursive: true })
    const t = readTemplate('business-card-kuroba-roast-dial-g13021')
    writeFileSync(join(dir, 'templates', `${t.id}.json`), JSON.stringify(t))
    writeFileSync(join(dir, 'src', 'index.json'), JSON.stringify([{ id: t.id, lang: 'zh' }]))
    for (const lang of ['zh', 'en', 'fr']) {
      const out = join(dir, `jobs-${lang}`)
      expect(extract({ ids: [t.id], lang, out, root: dir })).toHaveLength(1)
      const job = JSON.parse(readFileSync(join(out, `${t.id}.${lang}.json`), 'utf8'))
      expect(job).toMatchObject({ id: t.id, sourceLang: 'ja', targetLang: lang })
      expect(job.items[0].text).toBe(textElements(t)[0]!.el.text)
    }
    writeFileSync(join(dir, 'translations', 'en', `${t.id}.json`), JSON.stringify({ texts: {} }))
    expect(extract({ ids: [t.id], lang: 'en', out: join(dir, 'jobs-en'), root: dir })).toEqual([])
  })

  it('extracts Spanish, Japanese and Korean jobs, never for a template already in that language', () => {
    const dir = tempDir('gladoffice-tr-esjako-')
    mkdirSync(join(dir, 'templates'))
    const own = {
      es: 'announcement-barrio-caballo-sleeve-g13087',
      ja: 'announcement-danchi-cupboard-g7165',
      ko: 'announcement-hanbit-woven-inquiry-g3194',
    }
    const t = fixture()
    for (const id of [...Object.values(own), t.id])
      writeFileSync(
        join(dir, 'templates', `${id}.json`),
        JSON.stringify(id === t.id ? t : readTemplate(id)),
      )
    for (const [lang, ownId] of Object.entries(own)) {
      const jobs = extract({
        ids: [...Object.values(own), t.id],
        lang,
        out: join(dir, lang),
        root: dir,
      })
      expect(jobs.map((j: { id: string }) => j.id).sort(), lang).toEqual(
        [...Object.values(own), t.id].filter((id) => id !== ownId).sort(),
      )
    }
  })

  it('a job asks for the template’s name where the template has none in that language', () => {
    const t = fixture()
    const ja = makeJob(t, 'en', 'ja')!
    expect(ja.items.at(-1)).toMatchObject({ key: 'name', text: 'Spring Fair', lines: 1 })
    expect(makeJob(t, 'en', 'zh')!.items.some((i: { key: string }) => i.key === 'name')).toBe(false)
    expect(makeJob(t, 'zh', 'en')!.items.some((i: { key: string }) => i.key === 'name')).toBe(false)
    const items = (ja.items as { key: string; text: string }[]).map((i) => ({
      ...i,
      translation:
        i.key === 'name' ? '春の GladOffice フェア' : i.key === 'p1/t2' ? i.text : '春の市',
    }))
    const job = { id: t.id, targetLang: 'ja', items }
    const result = translationFromJob(job, t, families)
    expect(result.problems).toEqual([])
    const translation = result.translation as TemplateTranslation
    expect(translation.name).toBe('春のGladOfficeフェア')
    expect(applyTranslation(t, translation, 'ja').name).toBe('春のGladOfficeフェア')
  })

  it('a box holds about as many Japanese characters as Chinese, Korean a little more', () => {
    const el = text('t', 'Spring Fair', { width: 400, fontSize: 40 })
    expect(jobItem('k', el, 'ja').maxChars).toBe(jobItem('k', el, 'zh').maxChars)
    expect(jobItem('k', el, 'ko').maxChars).toBe(11)
    expect(jobItem('k', el, 'es').maxChars).toBe(jobItem('k', el, 'fr').maxChars)
  })

  it('checks the Spanish, Japanese and Korean scripts', () => {
    const p = (text: string, translation: string, lang: string, confirmed = false) =>
      itemProblems({ key: 'k', text, translation, ...(confirmed ? { confirmed } : {}) }, lang)
    const sentence = 'Join us for a night of music'
    // the target script of a longer text
    expect(p(sentence, 'Únete a una noche de música', 'es')).toEqual([])
    expect(p(sentence, '音楽の夜にご参加ください', 'ja')).toEqual([])
    expect(p(sentence, '音楽夜会', 'ja')).toEqual([])
    expect(p(sentence, 'Join us tonight for music', 'ja')).toEqual([
      'k: no Japanese in the ja translation',
    ])
    expect(p(sentence, '음악의 밤에 함께해요', 'ko')).toEqual([])
    expect(p(sentence, 'Join us tonight for music', 'ko')).toEqual([
      'k: no Korean in the ko translation',
    ])
    expect(p('春季集市每日开放欢迎光临', 'Spring', 'ko')).toEqual([
      'k: no Korean in the ko translation',
    ])
    // a name kept in Latin letters, and a confirmed item, are no problem
    expect(p('Kim Do-hyun', 'Kim Do-hyun', 'ja')).toEqual([])
    expect(p(sentence, 'Join us tonight for music', 'ko', true)).toEqual([])
    // foreign scripts
    expect(p('Spring Fair', '봄 フェア', 'ja')).toEqual(['k: Korean hangul in the ja translation'])
    expect(p('Spring Fair', '봄 フェア', 'ja', true)).toEqual([])
    expect(p('Spring Fair', '봄 フェア', 'ko')).toEqual([
      'k: Japanese kana or Chinese characters in the ko translation',
    ])
    expect(p('小林直樹', '小林直樹', 'ko')).toEqual([
      'k: Japanese kana or Chinese characters in the ko translation',
    ])
    expect(p('小林直樹', '고바야시 나오키', 'ko')).toEqual([])
    expect(p('김도현', '김도현', 'es')).toHaveLength(2)
    expect(p('春季集市', 'Feria de primavera', 'es')).toEqual([])
    // Chinese left as it is in a Japanese translation
    expect(p('春季软件集市每日开放欢迎光临', '春季软件集市每日开放欢迎光临', 'ja')).toEqual([
      'k: Chinese text kept as it is in the ja translation',
    ])
    expect(p('张伟', '張偉', 'ja')).toEqual([])
    // Spanish questions and exclamations open with ¿ and ¡
    expect(p('Ready? Go!', '¿Listo? ¡Vamos!', 'es')).toEqual([])
    expect(p('Ready? Go!', 'Listo? Vamos!', 'es')).toEqual([
      'k: a question or exclamation without its opening ¿ or ¡',
    ])
    expect(p('Yahoo! Days', 'Días Yahoo!', 'es', true)).toEqual([])
  })

  it('a name kept in Latin letters in ja or ko keeps its original punctuation', () => {
    const kept = (text: string, translation: string, lang: string) =>
      keptOriginal({ key: 'k', text, translation }, lang)
    expect(kept('8 rue des Lilas, Lyon', '8 rue des Lilas、Lyon', 'ja')).toBe(
      '8 rue des Lilas, Lyon',
    )
    expect(kept('Python, TypeScript, Go', 'Python・TypeScript・Go', 'ja')).toBe(
      'Python, TypeScript, Go',
    )
    expect(kept('Maya Chen, Studio', 'Maya Chen，Studio', 'ko')).toBe('Maya Chen, Studio')
    expect(kept('Open daily', '毎日営業', 'ja')).toBe('毎日営業')
    expect(kept('Open daily', '매일 영업', 'ko')).toBe('매일 영업')
    expect(kept('A, B', 'A，B', 'es')).toBe('A，B')
  })

  it('cuts stable batches from the sorted ids', () => {
    const ids = ['d', 'a', 'c', 'b', 'e']
    expect(batchOf(ids, '1/2')).toEqual(['a', 'c', 'e'])
    expect(batchOf(ids, '2/2')).toEqual(['b', 'd'])
    expect(() => batchOf(ids, '3/2')).toThrow()
  })

  it('extracts the texts to translate with their boxes, skipping numbers and monograms', () => {
    const job = makeJob(fixture(), 'en', 'zh')!
    expect(job.items.map((i: { key: string }) => i.key)).toEqual(['p1/t1', 'p1/t2', 'p1/t3'])
    expect(job.items[0]).toEqual({
      key: 'p1/t1',
      text: 'Spring Fair',
      boxWidth: 400,
      boxHeight: 60,
      fontSize: 40,
      lines: 1,
      maxChars: 10,
    })
  })

  it('extracts, applies (with fonts) and refuses a job with problems', () => {
    const dir = tempDir('gladoffice-tr-tool-')
    mkdirSync(join(dir, 'templates'))
    writeFileSync(join(dir, 'templates', 'poster-fixture.json'), JSON.stringify(fixture()))
    const jobs = join(dir, 'jobs')
    expect(extract({ ids: ['poster-fixture'], lang: 'zh', out: jobs, root: dir })).toHaveLength(1)
    const file = join(jobs, 'poster-fixture.zh.json')
    const job = JSON.parse(readFileSync(file, 'utf8'))
    job.items[0].translation = '春季集市'
    job.items[1].translation = 'שלום' // kept as it is: left out of the file
    writeFileSync(file, JSON.stringify(job))
    expect(apply({ dir: jobs, root: dir })[0]!.problems).toEqual(['p1/t3: no translation'])
    expect(existsSync(join(dir, 'translations', 'zh', 'poster-fixture.json'))).toBe(false)
    job.items[2].translation = '每日开放'
    writeFileSync(file, JSON.stringify(job))
    expect(apply({ dir: jobs, root: dir })[0]).toMatchObject({ problems: [], written: true })
    const written = JSON.parse(
      readFileSync(join(dir, 'translations', 'zh', 'poster-fixture.json'), 'utf8'),
    )
    expect(written).toEqual({
      texts: { 'p1/t1': '春季集市', 'p1/t3': '每日开放' },
      fonts: { 'p1/t1': 'Noto Sans SC', 'p1/t3': 'Noto Sans SC' },
      // the source of every item, the text kept as it is too
      source: {
        'p1/t1': sourceHash('Spring Fair'),
        'p1/t2': sourceHash('שלום'),
        'p1/t3': sourceHash('Open daily'),
      },
    })
    // a template already translated is not extracted again (unless --all)
    expect(extract({ ids: ['poster-fixture'], lang: 'zh', out: jobs, root: dir })).toHaveLength(0)
  })

  it('reapplying a text job preserves catalogue metadata when opening the template', async () => {
    const dir = tempDir('gladoffice-tr-metadata-')
    for (const sub of ['templates', 'translations/es', 'jobs'])
      mkdirSync(join(dir, sub), { recursive: true })
    const base = fixture()
    const t = {
      ...base,
      i18n: { ...base.i18n, es: { name: base.name } },
      pages: [{ ...base.pages[0]!, elements: [text('t1', 'Spring Fair')] }],
    }
    const metadata = {
      name: 'Feria de primavera',
      description: 'Un cartel.',
      tags: ['cartel'],
    }
    writeFileSync(join(dir, 'templates', `${t.id}.json`), JSON.stringify(t))
    writeFileSync(
      join(dir, 'translations/es', `${t.id}.json`),
      JSON.stringify({ ...metadata, texts: {} }),
    )
    const sourceJob = makeJob(t, 'en', 'es')!
    const job = {
      ...sourceJob,
      items: sourceJob.items.map((item) => ({ ...item, translation: metadata.name })),
    }
    writeFileSync(join(dir, 'jobs', `${t.id}.es.json`), JSON.stringify(job))

    expect(apply({ dir: join(dir, 'jobs'), root: dir })[0]).toMatchObject({
      problems: [],
      written: true,
    })
    const translation = (await readerTranslation(t, 'es', dir))!
    const opened = applyTranslation(t, translation, 'es') as typeof t
    expect(textElements(opened)[0]!.el.text).toBe(metadata.name)
    expect(opened.name).toBe(metadata.name)
    expect(opened.i18n.es).toEqual(metadata)
  })

  it('a job whose texts all stay is recorded with empty texts and its name', () => {
    const dir = tempDir('gladoffice-tr-keep-')
    mkdirSync(join(dir, 'templates'))
    writeFileSync(join(dir, 'templates', 'poster-fixture.json'), JSON.stringify(fixture()))
    const jobs = join(dir, 'jobs')
    for (const lang of ['es', 'zh']) {
      expect(extract({ ids: ['poster-fixture'], lang, out: jobs, root: dir })).toHaveLength(1)
      const file = join(jobs, `poster-fixture.${lang}.json`)
      const job = JSON.parse(readFileSync(file, 'utf8'))
      // kept as they are (a brand, a name), confirmed past the script checks
      for (const item of job.items)
        Object.assign(item, {
          translation: item.key === 'name' ? 'Feria de primavera' : item.text,
          confirmed: true,
        })
      writeFileSync(file, JSON.stringify(job))
    }
    expect(apply({ dir: jobs, root: dir }).map((r) => [r.lang, r.problems, r.written])).toEqual([
      ['es', [], true],
      ['zh', [], true],
    ])
    const read = (lang: string) =>
      JSON.parse(readFileSync(join(dir, 'translations', lang, 'poster-fixture.json'), 'utf8'))
    expect(read('es')).toMatchObject({ texts: {}, name: 'Feria de primavera' })
    expect(Object.keys(read('es'))).toEqual(['texts', 'name', 'source'])
    expect(Object.keys(read('zh'))).toEqual(['texts', 'source'])
    // recorded: not extracted again
    expect(extract({ ids: ['poster-fixture'], lang: 'es', out: jobs, root: dir })).toHaveLength(0)
  })

  it('reports text taller than its box and than the original, or a word wider than the box', () => {
    const fits = { boxW: 100, boxH: 50, contentH: 48, widest: 90, nowrap: false, lineW: 0 }
    expect(overflowOf(fits, null, 20)).toBeNull()
    expect(overflowOf({ ...fits, widest: 150 }, null, 20)).toMatch(/^word 150px wider/)
    expect(overflowOf({ ...fits, nowrap: true, lineW: 130 }, null, 20)).toMatch(/^line 130px/)
    expect(overflowOf({ ...fits, contentH: 80 }, null, 20)).toMatch(
      /^text 80px taller than its box/,
    )
    // an auto-height box that already grew in the source: only growth beyond it counts
    expect(overflowOf({ ...fits, contentH: 80 }, { ...fits, contentH: 79 }, 20)).toBeNull()
  })

  it('shrinks a size one step at a time and stops at 70%, small sizes too', () => {
    expect(smallerSize(20, 20)).toBe(18.5)
    expect(smallerSize(20, 18.5)).toBe(17)
    expect(smallerSize(20, 14)).toBeUndefined()
    // half-point rounding keeps 6 × 92.5% at 6: the next step that is smaller is taken
    expect(smallerSize(6, 6)).toBe(5.5)
    expect(smallerSize(6, 4.5)).toBeUndefined()
    const steps = [4]
    while (steps.length < 10) {
      const next = smallerSize(4, steps.at(-1)!)
      if (next === undefined) break
      steps.push(next)
    }
    expect(steps).toEqual([4, 3.5, 3])
  })

  it('a text mixing scripts is kept and drawn with the script fallbacks', () => {
    const t = fixture()
    const job = {
      id: t.id,
      targetLang: 'zh',
      items: [
        { key: 'p1/t1', text: 'Spring Fair', translation: '春季集市' },
        { key: 'p1/t3', text: 'ॐ Open daily', translation: 'ॐ 每日开放' },
      ],
    }
    const { problems, translation } = translationFromJob(job, t, families)
    expect(problems).toEqual([])
    const tr = translation as TemplateTranslation
    expect(tr.texts).toEqual({ 'p1/t1': '春季集市', 'p1/t3': 'ॐ 每日开放' })
    // the Chinese family draws the Chinese; Devanagari falls back to Noto Sans Devanagari
    expect(tr.fonts).toEqual({ 'p1/t1': 'Noto Sans SC', 'p1/t3': 'Noto Sans SC' })
    expect(needsFont('Noto Sans SC', '多哈滨海路١٤号', 'zh', families)).toBe(false)
    expect(needsFont('Noto Sans SC', 'ขาว（白色）', 'zh', families)).toBe(false)
  })

  it('a name or address kept in a zh translation keeps its original punctuation', () => {
    const kept = (text: string, translation: string) =>
      keptOriginal({ key: 'k', text, translation }, 'zh')
    expect(kept('8 rue des Lilas, Lyon', '8 rue des Lilas，Lyon')).toBe('8 rue des Lilas, Lyon')
    expect(kept('Python, TypeScript, Go', 'Python、TypeScript、Go')).toBe('Python, TypeScript, Go')
    expect(kept('12 Willow Lane  ·  @studio', '12 Willow Lane·@studio')).toBe(
      '12 Willow Lane  ·  @studio',
    )
    // a translation that changed the words, or one in Chinese, is kept as written
    expect(kept('बाघ विद्या\nBagh Vidya', 'Bagh Vidya')).toBe('Bagh Vidya')
    expect(kept('8 Αυγούστου 2026 · 21:30', '2026/8/8·21:30')).toBe('2026/8/8·21:30')
    expect(kept('Open daily', '每日开放')).toBe('每日开放')
    expect(keptOriginal({ key: 'k', text: 'A, B', translation: 'A，B' }, 'fr')).toBe('A，B')
    expect(
      itemProblems(
        { key: 'k', text: 'Westgate Car Park, 1970', translation: 'Westgate Car Park，1970' },
        'zh',
      ),
    ).toEqual([])
  })

  it('checks placeholders and the target script', () => {
    const item = { key: 'k', text: 'Hello and welcome, {{name}}' }
    expect(itemProblems({ ...item, translation: 'Bonjour' }, 'fr')).toEqual([
      'k: placeholders differ from the source',
    ])
    expect(itemProblems({ ...item, translation: '你好 {{name}}' }, 'fr')).toHaveLength(1)
    expect(itemProblems({ ...item, translation: 'Hi there, welcome {{name}}' }, 'zh')).toHaveLength(
      1,
    )
    // a text kept as it is (a brand name) or a romanized name is no problem
    expect(itemProblems({ ...item, translation: item.text }, 'zh')).toEqual([])
    expect(itemProblems({ key: 'n', text: '김도현', translation: 'Kim Do-hyun' }, 'zh')).toEqual([])
    expect(itemProblems({ key: 'n', text: '김도현', translation: '김도현' }, 'fr')).toHaveLength(2)
    expect(itemProblems({ ...item, translation: '你好 {{name}}' }, 'zh')).toEqual([])
    // a Greek word or symbol (a classics class, an axis named λ) may stay in en and fr
    expect(itemProblems({ key: 'g', text: 'λόγος', translation: 'λόγος' }, 'fr')).toEqual([])
    expect(itemProblems({ key: 'g', text: '波長', translation: 'λ' }, 'en')).toEqual([])
    // a handle, domain or address is an identifier and stays as it is
    expect(itemProblems({ key: 'h', text: 'ثهب.الخليج', translation: 'ثهب.الخليج' }, 'en')).toEqual(
      [],
    )
    expect(itemProblems({ key: 'h', text: '@茶屋.jp', translation: '@茶屋.jp' }, 'fr')).toEqual([])
    // a reviewer confirmed that this text rightly has no Chinese (a romanized name, a date)
    const confirmed = {
      key: 'c',
      text: 'Medova Kvitka / Honey Flower',
      translation: 'Medova Kvitka',
    }
    expect(itemProblems(confirmed, 'zh')).toHaveLength(1)
    expect(itemProblems({ ...confirmed, confirmed: true }, 'zh')).toEqual([])
    // a Korean-alphabet lesson keeps its hangul once confirmed
    const lesson = {
      key: 'l',
      text: 'ㄱ (기역): 가, 구, 기',
      translation: 'ㄱ（giyeok）例字：가、구、기',
    }
    expect(itemProblems(lesson, 'zh')).toHaveLength(1)
    expect(itemProblems({ ...lesson, confirmed: true }, 'zh')).toEqual([])
    // a confirmed Chinese character kept on purpose (a calligraphy design) in es, en, fr
    const fu = { key: 'f', text: '福', translation: '福' }
    expect(itemProblems(fu, 'es')).toHaveLength(1)
    expect(itemProblems({ ...fu, confirmed: true }, 'es')).toEqual([])
    expect(itemProblems({ ...fu, confirmed: true }, 'fr')).toEqual([])
    const sentence = 'Καλώς ήρθατε στο εργαστήριο μας'
    expect(itemProblems({ key: 'g', text: sentence, translation: sentence }, 'fr')).toHaveLength(1)
  })
})

describe('shipped translations', () => {
  const shipped = TRANSLATED_LANGS.flatMap((lang) => {
    const dir = join(root, 'translations', lang)
    return existsSync(dir)
      ? readdirSync(dir).map((f) => [lang, f.replace(/\.json$/, '')] as const)
      : []
  })
  const byId = new Map(TEMPLATE_INDEX.map((m) => [m.id, m]))

  const twSized = existsSync(join(root, 'translations', 'zh-TW'))
    ? readdirSync(join(root, 'translations', 'zh-TW')).map((f) => f.replace(/\.json$/, ''))
    : []
  it.skipIf(!twSized.length).each(twSized.length ? twSized : [''])(
    'shipped zh-TW sizes name existing texts of a template with zh-TW, no smaller than 70%: %s',
    (id) => {
      const stored = JSON.parse(
        readFileSync(join(root, 'translations', 'zh-TW', `${id}.json`), 'utf8'),
      ) as Record<string, unknown>
      expect(Object.keys(stored)).toEqual(['sizes'])
      const sizes = stored.sizes as Record<string, number>
      expect(Object.keys(sizes).length).toBeGreaterThan(0)
      const els = new Map(textElements(readTemplate(id)).map(({ key, el }) => [key, el]))
      for (const [key, size] of Object.entries(sizes)) {
        expect(els.has(key), key).toBe(true)
        expect(size, key).toBeGreaterThanOrEqual(els.get(key)!.fontSize * MIN_SCALE - 0.01)
      }
      expect(byId.get(id)?.tr, id).toContain('zh-TW')
    },
  )

  it('shipped translations are listed in the catalogue', () => {
    // one assertion for the whole list: one per translation took seconds
    expect(shipped.filter(([lang, id]) => !byId.get(id)?.tr?.includes(lang))).toEqual([])
  })

  it.skipIf(!shipped.length).each(shipped.length ? shipped : [['', '']])(
    'shipped translations name existing texts, hosted fonts that draw them, and sizes no smaller than 70%: %s %s',
    (lang, id) => {
      const tr = JSON.parse(
        readFileSync(join(root, 'translations', lang, `${id}.json`), 'utf8'),
      ) as TemplateTranslation
      const template = readTemplate(id)
      const entries = translationElements(template)
      const els = new Map(entries.map((entry) => [entry.key, entry]))
      // empty when every text stays as it is
      expect(tr.texts).toBeTypeOf('object')
      // the source it was made from (Source hashes and stale translations)
      expect(tr.source).toBeTypeOf('object')
      for (const key of Object.keys(tr.texts)) expect(els.get(key), key).toBeDefined()
      expect(drawProblems(template, tr, lang, families)).toEqual([])
      // a video template's caption cues by their ids
      expect(captionProblems(template, tr)).toEqual([])
      // a turned box is a stacked vertical one with a Latin translation
      for (const key of tr.turns ?? [])
        expect(canTurn(els.get(key)!.el, tr.texts[key] ?? '', lang), key).toBe(true)
      // the catalogue lists it, and the template is not in that language itself
      expect(byId.get(id)?.tr, id).toContain(lang)
      expect(byId.get(id)?.lang).not.toBe(lang)
    },
  )
})

it('a font that cannot draw a translation and a size too small or of no text are problems', () => {
  const t = {
    pages: [
      {
        id: 'p1',
        elements: [{ id: 't1', type: 'text', text: 'Hi', fontFamily: 'Chivo', fontSize: 100 }],
      },
    ],
  }
  const problems = (tr: object) => drawProblems(t, tr as TemplateTranslation, 'ko', families)
  expect(problems({ texts: { 'p1/t1': '안녕' } })).toEqual([
    'p1/t1: Chivo cannot draw the translation',
  ])
  const good = { texts: { 'p1/t1': '안녕' }, fonts: { 'p1/t1': 'Noto Sans KR' } }
  expect(problems({ ...good, sizes: { 'p1/t1': 70 } })).toEqual([])
  expect(problems({ ...good, sizes: { 'p1/t1': 69, 'p1/gone': 20 } })).toEqual([
    'p1/t1: size 69 is under 70% of 100',
    'p1/gone: a size for a text the template does not have',
  ])
})

it('a translated text without a font of its own needs one that draws it', () => {
  const chart = {
    id: 'c1',
    type: 'chart',
    width: 400,
    chart: { categories: ['Sales'], series: [{ name: 'Sales', values: [1] }] },
  }
  const t = { name: 'Chart', pages: [{ id: 'p1', elements: [chart] }] }
  const [entry] = translationElements(t)
  const texts = { [entry!.key]: '매출' }
  expect(drawProblems(t, { texts } as TemplateTranslation, 'ko', families)).toEqual([
    `${entry!.key}: no font given that draws the translation`,
  ])
  const fonts = fontsFor(t, texts, 'ko', families)
  expect(drawProblems(t, { texts, fonts } as TemplateTranslation, 'ko', families)).toEqual([])
})

it('the stored translations of a template are checked in every reader language, zh-TW sizes too', () => {
  const dir = tempDir('stored-')
  const t = {
    id: 'a',
    pages: [
      {
        id: 'p1',
        elements: [{ id: 't1', type: 'text', text: 'Hi', fontFamily: 'Chivo', fontSize: 100 }],
      },
    ],
  }
  for (const [lang, tr] of [
    ['ko', { texts: { 'p1/t1': '안녕' } }],
    ['zh-TW', { sizes: { 'p1/t1': 60 } }],
  ] as const) {
    mkdirSync(join(dir, 'translations', lang), { recursive: true })
    writeFileSync(join(dir, 'translations', lang, 'a.json'), JSON.stringify(tr))
  }
  expect(storedProblems(t, families, dir)).toEqual([
    'a (zh-TW): p1/t1: size 60 is under 70% of 100',
    'a (ko): p1/t1: Chivo cannot draw the translation',
  ])
})

describe('Chinese typography in translations', () => {
  it('a Chinese translation has no space between CJK and Latin and quotes with “”', () => {
    expect(polish('使用 GladOffice 设计「12」页', 'zh')).toBe('使用GladOffice设计“12”页')
    expect(polish('Save as « PDF » : 12 h', 'fr')).toBe('Save as « PDF » : 12 h')
  })
})

describe('Japanese, Korean and Spanish typography in translations', () => {
  it('Japanese, Korean and Spanish translations take their own spacing and quotes', () => {
    expect(polish('GladOffice で “デザイン” を 12 ページ', 'ja')).toBe(
      'GladOfficeで「デザイン」を12ページ',
    )
    expect(polish('"春" と ‘夏’', 'ja')).toBe('「春」と『夏』')
    expect(polish('Save as "PDF"', 'ja')).toBe('Save as "PDF"')
    expect(polish('GladOffice 로 「디자인」 12 페이지', 'ko')).toBe(
      'GladOffice 로 “디자인” 12 페이지',
    )
    expect(polish('"봄" 『여름』', 'ko')).toBe('“봄” ‘여름’')
    expect(polish('Diseña con "GladOffice"', 'es')).toBe('Diseña con «GladOffice»')
    expect(polish('Tom’s café', 'es')).toBe('Tom’s café')
    // a text kept as it is keeps the source's quotes
    const t = fixture()
    ;(t.pages[0]!.elements[0] as El).text = '"Blue" Studio'
    const job = {
      id: t.id,
      targetLang: 'es',
      items: [
        { key: 'p1/t1', text: '"Blue" Studio', translation: '"Blue" Studio' },
        { key: 'p1/t3', text: 'Open "daily"', translation: 'Abierto "cada día"' },
      ],
    }
    expect((translationFromJob(job, t, families).translation as TemplateTranslation).texts).toEqual(
      { 'p1/t3': 'Abierto «cada día»' },
    )
  })
})
