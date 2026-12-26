// SPDX-License-Identifier: MIT
// docs/spec/template-semantics.md, Translations, Source hashes and stale translations.
import {
  cpSync,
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
import { describe, expect, it, afterAll } from 'vitest'
import {
  sourceHash,
  staleItems,
  staleTranslations,
  translationCoverage,
} from '../scripts/translation-sources.mjs'
import { apply, baseline, extract, makeJob } from '../tools/translations.mjs'
import { readTemplate } from '../scripts/build-translations.mjs'
import { textElements } from '../scripts/translations-core.mjs'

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
const repo = join(here, '..')
const LANGS = ['fr', 'zh', 'es', 'ja', 'ko'] as const

type El = Record<string, unknown> & { id: string; type: string }
const text = (id: string, value: string): El => ({
  id,
  type: 'text',
  x: 0,
  y: 0,
  width: 600,
  height: 60,
  rotation: 0,
  opacity: 1,
  text: value,
  fontFamily: 'Montserrat',
  fontSize: 40,
  fontWeight: 700,
  lineHeight: 1.2,
  letterSpacing: 0,
})
const fixture = () => ({
  id: 'poster-fixture',
  name: 'Spring Fair',
  description: 'A poster for a spring fair.',
  category: 'poster',
  tags: ['poster', 'spring', 'fair'],
  width: 800,
  height: 1000,
  palette: ['#000', '#fff'],
  // made after the baseline: the i18n names record the English they were made from
  i18n: {
    fr: { name: 'Foire de printemps', source: { name: sourceHash('Spring Fair') } },
    zh: { name: '春季集市', source: { name: sourceHash('Spring Fair') } },
  },
  pages: [
    {
      id: 'p1',
      background: '#fff',
      elements: [text('t1', 'Spring Fair'), text('t2', 'Open daily'), text('t3', 'ACME')],
    },
  ],
})

/** What a translator writes for each item: the source in brackets, the brand kept. */
const TRANSLATED: Record<string, (s: string) => string> = {
  fr: (s) => `Fr ${s}`,
  zh: (s) => `中文${s}`,
  es: (s) => `Es ${s}`,
  ja: (s) => `日本語${s}`,
  ko: (s) => `한국어 ${s}`,
}

function root(template: object = fixture()) {
  const dir = tempDir('gladoffice-tr-sources-')
  mkdirSync(join(dir, 'templates'))
  writeTemplate(dir, template)
  return dir
}
const writeTemplate = (dir: string, t: object) =>
  writeFileSync(join(dir, 'templates', 'poster-fixture.json'), JSON.stringify(t))
const read = (dir: string, lang: string) =>
  JSON.parse(readFileSync(join(dir, 'translations', lang, 'poster-fixture.json'), 'utf8'))

/** Extracts and translates jobs (`--stale` ones too), then applies them. */
function translate(dir: string, langs: readonly string[], stale = false) {
  const jobs = tempDir('gladoffice-tr-sources-jobs-')
  for (const lang of langs) {
    extract({ ids: ['poster-fixture'], lang, out: jobs, root: dir, stale })
    const file = join(jobs, `poster-fixture.${lang}.json`)
    const job = JSON.parse(readFileSync(file, 'utf8'))
    for (const item of job.items)
      Object.assign(
        item,
        item.text === 'ACME'
          ? { translation: 'ACME', confirmed: true }
          : { translation: TRANSLATED[lang]!(item.text), confirmed: true },
      )
    writeFileSync(file, JSON.stringify(job))
  }
  const results = apply({ dir: jobs, root: dir })
  for (const r of results) expect(r.problems, r.file).toEqual([])
  return results
}

describe('source hashes', () => {
  it('a new or changed image alt is stale until its job is applied', () => {
    const t = fixture()
    const photo = { id: 'photo', type: 'image', alt: 'A path through the trees' }
    const dir = root(t)
    const translatedIds = new Set([t.id])
    translate(dir, ['fr'])
    t.pages[0]!.elements.push(photo)
    writeTemplate(dir, t)
    expect(staleItems(t, read(dir, 'fr'))).toEqual([{ key: 'p1/photo#alt', reason: 'new' }])
    expect(translationCoverage([t], new Set(), 'fr', dir)).toEqual({ missing: 1, pendingAlt: 1 })
    expect(translationCoverage([t], translatedIds, 'fr', dir)).toEqual({
      missing: 0,
      pendingAlt: 1,
    })

    translate(dir, ['fr'], true)
    const stored = read(dir, 'fr')
    expect(stored.texts['p1/t1']).toBe('Fr Spring Fair')
    expect(stored.texts['p1/photo#alt']).toBe('Fr A path through the trees')
    expect(stored.source['p1/photo#alt']).toBe(sourceHash(photo.alt))
    expect(staleItems(t, stored)).toEqual([])
    expect(translationCoverage([t], translatedIds, 'fr', dir)).toEqual({
      missing: 0,
      pendingAlt: 0,
    })

    photo.alt = 'A path along the river'
    writeTemplate(dir, t)
    expect(staleItems(t, stored)).toEqual([{ key: 'p1/photo#alt', reason: 'changed' }])
    const jobs = extract({
      ids: [t.id],
      lang: 'fr',
      out: tempDir('gladoffice-tr-alt-stale-'),
      root: dir,
      stale: true,
    })
    expect(jobs[0]!.items).toMatchObject([
      {
        key: 'p1/photo#alt',
        text: 'A path along the river',
        note: 'image text alternative, <= 125 characters',
        stale: 'changed',
        previous: 'Fr A path through the trees',
      },
    ])
  })

  it('a translation records the English it was made from', () => {
    const dir = root()
    translate(dir, ['es', 'zh'])
    // every item of the job: the brand kept as it is too; the name where the job asked for it
    expect(read(dir, 'es').source).toEqual({
      'p1/t1': sourceHash('Spring Fair'),
      'p1/t2': sourceHash('Open daily'),
      'p1/t3': sourceHash('ACME'),
      name: sourceHash('Spring Fair'),
    })
    expect(Object.keys(read(dir, 'zh').source)).toEqual(['p1/t1', 'p1/t2', 'p1/t3'])
    expect(Object.keys(read(dir, 'es')).at(-1)).toBe('source')

    // a job made from an older English records that English, so it is stale at once
    const jobs = tempDir('gladoffice-tr-sources-old-')
    const old = makeJob(fixture(), 'en', 'fr')!
    for (const item of old.items) Object.assign(item, { translation: `Fr ${item.text}` })
    writeFileSync(join(jobs, 'poster-fixture.fr.json'), JSON.stringify(old))
    const t = fixture()
    t.pages[0]!.elements[1]!.text = 'Open every day'
    writeTemplate(dir, t)
    expect(apply({ dir: jobs, root: dir })[0]!.problems).toEqual([])
    expect(read(dir, 'fr').source['p1/t2']).toBe(sourceHash('Open daily'))
    expect(staleTranslations({ root: dir, langs: ['fr'] })).toEqual([
      { id: 'poster-fixture', lang: 'fr', key: 'p1/t2', reason: 'changed' },
    ])
  })

  it('changing the English marks that item stale in every language', () => {
    const dir = root()
    translate(dir, LANGS)
    expect(staleTranslations({ root: dir })).toEqual([])
    const t = fixture()
    t.pages[0]!.elements[1]!.text = 'Open every day'
    t.pages[0]!.elements.push(text('t4', 'Free entry'))
    t.description = 'A poster for a spring fair in the park.'
    writeTemplate(dir, t)
    const stale = staleTranslations({ root: dir })
    for (const lang of LANGS)
      expect(stale.filter((s) => s.lang === lang).map(({ key, reason }) => [key, reason])).toEqual([
        ['p1/t2', 'changed'],
        ['p1/t4', 'new'],
      ])
    // a description the file holds is stale when the English one changes
    const es = read(dir, 'es')
    es.description = 'Un cartel.'
    es.source.description = sourceHash('A poster for a spring fair.')
    writeFileSync(
      join(dir, 'translations', 'es', 'poster-fixture.json'),
      JSON.stringify(es, null, 2),
    )
    expect(staleItems(t, es)).toContainEqual({ key: 'description', reason: 'changed' })
  })

  it('re-translating the item clears it', () => {
    const dir = root()
    translate(dir, LANGS)
    const before = read(dir, 'es')
    const t = fixture()
    t.pages[0]!.elements[1]!.text = 'Open every day'
    writeTemplate(dir, t)

    // a stale job holds exactly the stale items, with the stored translation as context
    const jobs = tempDir('gladoffice-tr-sources-stale-')
    const [job] = extract({
      ids: ['poster-fixture'],
      lang: 'es',
      out: jobs,
      root: dir,
      stale: true,
    })
    expect(job).toMatchObject({ mode: 'stale', targetLang: 'es' })
    expect(job.items).toEqual([
      expect.objectContaining({
        key: 'p1/t2',
        text: 'Open every day',
        stale: 'changed',
        previous: 'Es Open daily',
      }),
    ])

    translate(dir, ['es'], true)
    const after = read(dir, 'es')
    expect(after.texts).toEqual({ ...before.texts, 'p1/t2': 'Es Open every day' })
    expect(after.name).toBe(before.name)
    expect(after.source).toEqual({ ...before.source, 'p1/t2': sourceHash('Open every day') })
    expect(staleTranslations({ root: dir }).map((s) => s.lang)).toEqual(['fr', 'zh', 'ja', 'ko'])
    // nothing stale: no stale job
    expect(
      extract({ ids: ['poster-fixture'], lang: 'es', out: jobs, root: dir, stale: true }),
    ).toEqual([])
  })

  it('the baseline marks nothing stale', () => {
    const dir = root()
    translate(dir, ['es', 'zh'])
    const es = read(dir, 'es')
    const zh = read(dir, 'zh')
    // a file written before source hashes: everything is new until the baseline
    delete zh.source
    writeFileSync(join(dir, 'translations', 'zh', 'poster-fixture.json'), JSON.stringify(zh))
    const t = fixture()
    t.pages[0]!.elements[1]!.text = 'Open every day'
    writeTemplate(dir, t)
    expect(staleTranslations({ root: dir, langs: ['zh'] }).map((s) => s.reason)).toEqual([
      'new',
      'new',
      'new',
    ])
    expect(baseline({ root: dir })).toEqual({ written: 1, kept: 1, entries: 0 })
    // the baseline records the English as it is now; a file with hashes keeps them
    expect(staleTranslations({ root: dir, langs: ['zh'] })).toEqual([])
    expect(read(dir, 'zh').source['p1/t2']).toBe(sourceHash('Open every day'))
    expect(read(dir, 'es')).toEqual(es)
    expect(staleTranslations({ root: dir, langs: ['es'] })).toHaveLength(1)
  })

  it('a fixed English string of website-first-hour-sepsis-day-g33673 marks exactly that key stale in es, fr, ja, ko and zh', () => {
    const id = 'website-first-hour-sepsis-day-g33673'
    const dir = tempDir('gladoffice-tr-sources-g33673-')
    mkdirSync(join(dir, 'templates'))
    // a copy of its own, as the shared store's files are read-only
    writeFileSync(
      join(dir, 'templates', `${id}.json`),
      readFileSync(join(repo, 'templates', `${id}.json`)),
    )
    for (const lang of LANGS) {
      mkdirSync(join(dir, 'translations', lang), { recursive: true })
      cpSync(
        join(repo, 'translations', lang, `${id}.json`),
        join(dir, 'translations', lang, `${id}.json`),
      )
    }
    const key = (s: { lang: string; key: string; reason: string }) =>
      `${s.lang} ${s.key} ${s.reason}`
    const before = new Set(staleTranslations({ root: dir }).map(key))
    const t = readTemplate(id, dir)
    const { key: edited, el } = textElements(t).find(({ key }) =>
      LANGS.every(
        (lang) =>
          typeof JSON.parse(readFileSync(join(dir, 'translations', lang, `${id}.json`), 'utf8'))
            .texts[key] === 'string',
      ),
    )!
    el.text = `${el.text} (fixed)`
    writeFileSync(join(dir, 'templates', `${id}.json`), JSON.stringify(t))
    const after = staleTranslations({ root: dir })
      .map(key)
      .filter((s) => !before.has(s))
    expect(after.sort()).toEqual(LANGS.map((lang) => `${lang} ${edited} changed`).sort())
    expect(readdirSync(join(dir, 'translations')).sort()).toEqual([...LANGS].sort())
  })
})

describe('source hashes of the metadata in the template’s i18n', () => {
  const ENGLISH_TAGS = ['poster', 'spring', 'fair']
  /** A template made before the baseline: i18n entries without hashes, a pending one too. */
  const withMeta = () => {
    const i18n: Record<string, object> = {
      fr: {
        name: 'Foire de printemps',
        description: 'Une affiche.',
        tags: ['affiche', 'printemps', 'foire'],
      },
      zh: { name: '春季集市', description: '一张海报。', tags: ['海报', '春季', '集市'] },
      es: {
        name: 'Feria de primavera',
        description: 'Un cartel.',
        tags: ['cartel', 'primavera', 'feria'],
      },
      de: {
        name: 'Frühlingsmarkt',
        description: 'Ein Plakat.',
        tags: ['Plakat', 'Frühling', 'Markt'],
      },
      // the English itself, and a language still pending (template-semantics.md, Pending catalogue metadata)
      en: { name: 'Spring Fair', description: 'A poster for a spring fair.', tags: ENGLISH_TAGS },
      it: {
        name: 'EN: Spring Fair',
        description: 'EN: A poster for a spring fair.',
        tags: ['EN: poster'],
      },
    }
    const t = { ...fixture(), i18n }
    return t
  }
  const META_LANGS = ['fr', 'zh', 'es', 'de']
  type Entry = {
    name: string
    description: string
    tags: string[]
    source?: Record<string, string>
  }
  type WithMeta = { name: string; tags: string[]; i18n: Record<string, Entry> }
  const readMeta = (dir: string) => readTemplate('poster-fixture', dir) as unknown as WithMeta
  const templateText = (dir: string) =>
    readFileSync(join(dir, 'templates', 'poster-fixture.json'), 'utf8')
  /** The template text without its i18n source lines: what the file was before. */
  const withoutSources = (s: string) => s.replace(/,\n\s*"source": \{[^}\n]*\}/g, '')
  const metaRoot = () => {
    const dir = tempDir('gladoffice-tr-sources-meta-')
    mkdirSync(join(dir, 'templates'))
    writeFileSync(
      join(dir, 'templates', 'poster-fixture.json'),
      `${JSON.stringify(withMeta(), null, 2)}\n`,
    )
    return dir
  }
  const i18nStale = (dir: string) =>
    staleTranslations({ root: dir }).map(({ lang, key, reason }) => `${lang} ${key} ${reason}`)

  it('the baseline covers i18n metadata', () => {
    const dir = metaRoot()
    const before = templateText(dir)
    // before the baseline every translated item is new; English and pending ones are not
    expect(i18nStale(dir)).toEqual(
      META_LANGS.flatMap((lang) =>
        ['name', 'description', 'tags'].map((key) => `${lang} i18n.${key} new`),
      ),
    )
    expect(baseline({ root: dir })).toEqual({ written: 0, kept: 0, entries: 4 })
    expect(i18nStale(dir)).toEqual([])
    const t = readMeta(dir)
    for (const lang of META_LANGS)
      expect(t.i18n[lang]!.source).toEqual({
        name: sourceHash('Spring Fair'),
        description: sourceHash('A poster for a spring fair.'),
        tags: sourceHash(ENGLISH_TAGS.join('\n')),
      })
    expect(t.i18n.en!.source).toBeUndefined()
    expect(t.i18n.it!.source).toBeUndefined()
    // one line per entry, last in it; no other byte of the file changes
    const after = templateText(dir)
    expect(after).toContain(
      `"tags": [\n        "affiche",\n        "printemps",\n        "foire"\n      ],\n      "source": {"name":"${sourceHash('Spring Fair')}",`,
    )
    expect(withoutSources(after)).toBe(before)
    // an entry with hashes keeps them
    expect(baseline({ root: dir })).toEqual({ written: 0, kept: 0, entries: 0 })
    expect(templateText(dir)).toBe(after)
  })

  it('changing the English name marks the i18n names stale in every language', () => {
    const dir = metaRoot()
    baseline({ root: dir })
    const t = readMeta(dir)
    t.name = 'Spring Fair 2027'
    writeFileSync(join(dir, 'templates', 'poster-fixture.json'), JSON.stringify(t, null, 2))
    expect(i18nStale(dir)).toEqual(META_LANGS.map((lang) => `${lang} i18n.name changed`))
    expect(staleTranslations({ root: dir, langs: ['de'] })).toEqual([
      { id: 'poster-fixture', lang: 'de', key: 'i18n.name', reason: 'changed' },
    ])
    // texts translated now are current; the template's i18n name stays stale
    translate(dir, ['es'])
    expect(
      staleTranslations({ root: dir, langs: ['es'] }).map(({ key, reason }) => `${key} ${reason}`),
    ).toEqual(['i18n.name changed'])
  })

  it('re-translating i18n metadata clears it and changes no other byte', () => {
    const dir = metaRoot()
    baseline({ root: dir })
    // the English name and tags fixed in the file as it stands
    const fixed = templateText(dir)
      .replace('"name": "Spring Fair",', '"name": "Spring Fair 2027",')
      .replace(
        '"tags": [\n    "poster",\n    "spring",\n    "fair"\n  ]',
        '"tags": [\n    "poster",\n    "spring",\n    "fair",\n    "market"\n  ]',
      )
    writeFileSync(join(dir, 'templates', 'poster-fixture.json'), fixed)
    const t = readMeta(dir)
    expect([t.name, t.tags]).toEqual(['Spring Fair 2027', [...ENGLISH_TAGS, 'market']])
    const before = templateText(dir)

    const jobs = tempDir('gladoffice-tr-sources-meta-jobs-')
    // de is outside the six translated languages: its job holds only its metadata
    for (const lang of ['fr', 'de']) {
      const [job] = extract({ ids: ['poster-fixture'], lang, out: jobs, root: dir, stale: true })
      expect(job).toMatchObject({ mode: 'stale', targetLang: lang })
      expect(job.items).toEqual([
        expect.objectContaining({
          key: 'i18n.name',
          text: 'Spring Fair 2027',
          stale: 'changed',
          previous: t.i18n[lang]!.name,
        }),
        expect.objectContaining({
          key: 'i18n.tags',
          text: 'poster\nspring\nfair\nmarket',
          stale: 'changed',
          previous: t.i18n[lang]!.tags.join('\n'),
        }),
      ])
      for (const item of job.items as { key: string; previous?: string }[])
        Object.assign(item, {
          translation:
            item.key === 'i18n.tags' ? `${item.previous}\n${lang} market` : `${item.previous} 2027`,
        })
      writeFileSync(join(jobs, `poster-fixture.${lang}.json`), JSON.stringify(job))
    }
    for (const r of apply({ dir: jobs, root: dir })) expect(r.problems, r.file).toEqual([])
    expect(i18nStale(dir)).toEqual([
      'zh i18n.name changed',
      'zh i18n.tags changed',
      'es i18n.name changed',
      'es i18n.tags changed',
    ])
    const after = readMeta(dir)
    expect(after.i18n.fr).toEqual({
      ...t.i18n.fr!,
      name: 'Foire de printemps 2027',
      tags: ['affiche', 'printemps', 'foire', 'fr market'],
      source: {
        ...t.i18n.fr!.source,
        name: sourceHash('Spring Fair 2027'),
        tags: sourceHash('poster\nspring\nfair\nmarket'),
      },
    })
    expect(after.i18n.de!.name).toBe('Frühlingsmarkt 2027')
    // only the values written and their hashes changed; no translation file was written
    const expected = { ...t, i18n: { ...t.i18n, fr: after.i18n.fr, de: after.i18n.de } }
    expect(after).toEqual(expected)
    expect(templateText(dir).split('\n').length).toBe(before.split('\n').length + 2)
    expect(readdirSync(dir)).toEqual(['templates'])
  })

  it('metadata in the template’s i18n records the English it was made from', () => {
    const dir = metaRoot()
    baseline({ root: dir })
    const t = readMeta(dir)
    t.name = 'Spring Fair 2027'
    writeFileSync(join(dir, 'templates', 'poster-fixture.json'), JSON.stringify(t, null, 2))
    const jobs = tempDir('gladoffice-tr-sources-meta-old-')
    const [job] = extract({
      ids: ['poster-fixture'],
      lang: 'zh',
      out: jobs,
      root: dir,
      stale: true,
    })
    Object.assign(job.items[0]!, { translation: '春季集市 2027' })
    writeFileSync(join(jobs, 'poster-fixture.zh.json'), JSON.stringify(job))
    // the English changes again before the job comes back: its item stays stale
    t.name = 'Spring Fair 2028'
    writeFileSync(join(dir, 'templates', 'poster-fixture.json'), JSON.stringify(t, null, 2))
    expect(apply({ dir: jobs, root: dir })[0]!.problems).toEqual([])
    const zh = readMeta(dir).i18n.zh!
    expect(zh.name).toBe('春季集市2027')
    expect(zh.source!.name).toBe(sourceHash('Spring Fair 2027'))
    expect(staleTranslations({ root: dir, langs: ['zh'] })).toEqual([
      { id: 'poster-fixture', lang: 'zh', key: 'i18n.name', reason: 'changed' },
    ])
  })
})

describe('pending catalogue metadata', () => {
  it("a translation job fills a pending name and description in the template's i18n", () => {
    // committed English first: the fr and zh entries are placeholders
    const entry = () => ({
      name: 'EN: Spring Fair',
      tags: ['EN: poster', 'EN: spring', 'EN: fair'],
      description: 'EN: A poster for a spring fair.',
    })
    const dir = root({ ...fixture(), i18n: { fr: entry(), zh: entry() } })
    const jobs = tempDir('gladoffice-tr-pending-')
    const [job] = extract({ ids: ['poster-fixture'], lang: 'fr', out: jobs, root: dir })
    const metaItems = job.items.filter((it: { key: string }) => it.key.startsWith('i18n.'))
    expect(metaItems).toEqual([
      expect.objectContaining({ key: 'i18n.name', text: 'Spring Fair' }),
      expect.objectContaining({ key: 'i18n.description', text: 'A poster for a spring fair.' }),
    ])
    // the template's name goes to i18n, not into the translation file as well
    expect(job.items.some((it: { key: string }) => it.key === 'name')).toBe(false)
    for (const item of job.items) Object.assign(item, { translation: `Fr ${item.text}` })
    writeFileSync(join(jobs, 'poster-fixture.fr.json'), JSON.stringify(job))
    for (const r of apply({ dir: jobs, root: dir })) expect(r.problems, r.file).toEqual([])
    const fr = JSON.parse(readFileSync(join(dir, 'templates', 'poster-fixture.json'), 'utf8')).i18n
      .fr
    expect(fr).toEqual({
      name: 'Fr Spring Fair',
      tags: ['EN: poster', 'EN: spring', 'EN: fair'],
      description: 'Fr A poster for a spring fair.',
      source: {
        name: sourceHash('Spring Fair'),
        description: sourceHash('A poster for a spring fair.'),
      },
    })
    expect(read(dir, 'fr').texts['p1/t1']).toBe('Fr Spring Fair')
    // a translated name or description is no longer asked for
    const again = extract({ ids: ['poster-fixture'], lang: 'fr', out: jobs, root: dir, all: true })
    expect(again[0].items.filter((it: { key: string }) => it.key.startsWith('i18n.'))).toEqual([])
  })
})

describe('a real template', () => {
  it('a fixed English name of presentation-a-chair-turned-inward-g31003 marks its name stale in fr, zh, es, ja and ko', () => {
    const id = 'presentation-a-chair-turned-inward-g31003'
    const dir = tempDir('gladoffice-tr-sources-g31003-')
    mkdirSync(join(dir, 'templates'))
    // a copy of its own, as the shared store's files are read-only
    writeFileSync(
      join(dir, 'templates', `${id}.json`),
      readFileSync(join(repo, 'templates', `${id}.json`)),
    )
    for (const lang of LANGS) {
      mkdirSync(join(dir, 'translations', lang), { recursive: true })
      cpSync(
        join(repo, 'translations', lang, `${id}.json`),
        join(dir, 'translations', lang, `${id}.json`),
      )
    }
    const key = (s: { lang: string; key: string; reason: string }) =>
      `${s.lang} ${s.key} ${s.reason}`
    expect(staleTranslations({ root: dir }).map(key)).toEqual([])
    const path = join(dir, 'templates', `${id}.json`)
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace(
        '"name": "A Chair Turned Inward"',
        '"name": "The Chair Turned Inward"',
      ),
    )
    // the template's own i18n in every language it holds; es, ja and ko also hold the
    // name in their translation file
    expect(staleTranslations({ root: dir }).map(key)).toEqual([
      'fr i18n.name changed',
      'zh i18n.name changed',
      'es name changed',
      'es i18n.name changed',
      'ja name changed',
      'ja i18n.name changed',
      'ko name changed',
      'ko i18n.name changed',
    ])
  })
})
