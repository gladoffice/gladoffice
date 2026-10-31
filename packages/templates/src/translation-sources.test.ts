// SPDX-License-Identifier: MIT
// docs/spec/template-semantics.md, Translations, Source hashes and stale translations.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sourceHash, staleItems, staleTranslations } from '../scripts/translation-sources.mjs'
import { apply, baseline, extract, makeJob } from '../tools/translations.mjs'
import { readTemplate } from '../scripts/build-translations.mjs'
import { textElements } from '../scripts/translations-core.mjs'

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
  i18n: { fr: { name: 'Foire de printemps' }, zh: { name: '春季集市' } },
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
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-tr-sources-'))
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
  const jobs = mkdtempSync(join(tmpdir(), 'gladoffice-tr-sources-jobs-'))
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
    const jobs = mkdtempSync(join(tmpdir(), 'gladoffice-tr-sources-old-'))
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
    const jobs = mkdtempSync(join(tmpdir(), 'gladoffice-tr-sources-stale-'))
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
    expect(baseline({ root: dir })).toEqual({ written: 1, kept: 1 })
    // the baseline records the English as it is now; a file with hashes keeps them
    expect(staleTranslations({ root: dir, langs: ['zh'] })).toEqual([])
    expect(read(dir, 'zh').source['p1/t2']).toBe(sourceHash('Open every day'))
    expect(read(dir, 'es')).toEqual(es)
    expect(staleTranslations({ root: dir, langs: ['es'] })).toHaveLength(1)
  })

  it('a fixed English string of website-first-hour-sepsis-day-g33673 marks exactly that key stale in es, fr, ja, ko and zh', () => {
    const id = 'website-first-hour-sepsis-day-g33673'
    const dir = mkdtempSync(join(tmpdir(), 'gladoffice-tr-sources-g33673-'))
    mkdirSync(join(dir, 'templates'))
    cpSync(join(repo, 'templates', `${id}.json`), join(dir, 'templates', `${id}.json`))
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
