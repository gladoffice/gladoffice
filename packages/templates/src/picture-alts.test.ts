// SPDX-License-Identifier: MIT
// docs/spec/document-accessibility.md, Part G: the texts of the templates' pictures.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { toTraditional } from '../../../tools/zh-tw.mjs'
import { altFiles, altReader, altText, describeTemplate } from '../scripts/picture-alts.mjs'
import { buildTranslations } from '../scripts/build-translations.mjs'
import { applyTranslation, shardOf } from '../scripts/translations-core.mjs'
import { resolveAssetRefs } from './assets'

it.each([
  ['an open blue umbrella', 'An open blue umbrella'],
  // what was meant for the maker of the picture
  ['an original hand-painted fan, no text or logos', 'A hand-painted fan'],
  ['one whole unbranded kettle, quiet left side, soft steam', 'One kettle, soft steam'],
  ['A COBALT BAG on a court; no brands, prices or lettering', 'A cobalt BAG on a court'],
  [
    'a cloud bank, no real forecast, location, sun symbol, lettering, numbers or people',
    'A cloud bank',
  ],
  ['a toy van; no lettering, route number or logo; a low sun', 'A toy van, a low sun'],
  ['a vinyl record, absolutely no letters', 'A vinyl record'],
  // what the picture is, for what it shows
  ['a separate close gouache study of two pears', 'Two pears'],
  ['an outdoor scene: a path leads to a house', 'A path leads to a house'],
  // a drawing in the picture is what it shows
  ['a hand holding a drawing of a boat', 'A hand holding a drawing of a boat'],
])('%s reads %s', (sentence, text) => {
  expect(altText(sentence)).toBe(text)
})

it('a text is at most 125 characters and ends where a phrase ends', () => {
  const clauses = `a long wooden table with ${'many bowls, '.repeat(20)}`
  expect(altText(clauses)).toMatch(/^A long wooden table with many bowls(, many bowls)+$/)
  const one = altText(`a table ${'very '.repeat(18)}long with a cloth that hangs to the floor`)!
  expect(one.length).toBeLessThanOrEqual(125)
  expect(one).toMatch(/long with a cloth$/)
})

it('a sentence that names no subject gives no text', () => {
  expect(altText(undefined)).toBeUndefined()
  expect(altText('no people, no text')).toBeUndefined()
  expect(altText('a chalk drawing')).toBeUndefined()
  expect(altText('the same complete bag in the attached image')).toBeUndefined()
})

/** a package root with a picture index that holds the texts of three pictures */
function packageRoot() {
  const root = mkdtempSync(join(tmpdir(), 'picture-alts-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['templates', 'src/library', 'translations/zh'])
    mkdirSync(join(root, dir), { recursive: true })
  const { langs, files } = altFiles(
    { 'a.webp': { subjectSentence: 'a red kite' }, 'b.webp': { subjectSentence: 'a boat' } },
    { en: { 'c.webp': '' }, zh: { 'a.webp': '红色的软件风筝' } },
    toTraditional,
  )
  for (const [name, content] of Object.entries({ 'index.json': { altLangs: langs }, ...files }))
    writeFileSync(join(root, 'src', 'library', name), JSON.stringify(content))
  return root
}

it('the texts are read by name and language, and none is made up', () => {
  const read = altReader(join(packageRoot(), 'src', 'library'))
  expect(read('a.webp', 'en')).toBe('A red kite')
  expect(read('a.webp', 'zh')).toBe('红色的软件风筝')
  expect(read('a.webp', 'zh-TW')).toBe('紅色的軟體風箏')
  expect(read('b.webp', 'zh')).toBeUndefined()
  expect(read('a.webp', 'fr')).toBeUndefined()
  expect(altReader('/nowhere')('a.webp', 'en')).toBeUndefined()
})

it('the English table adds to the rule and wins over it, and decoration is so in every language', () => {
  const sentence = { subjectSentence: 'a red kite' }
  const { langs, files } = altFiles(
    { 'a.webp': sentence, 'b.webp': {}, 'c.webp': sentence },
    {
      en: { 'a.webp': 'A kite', 'b.webp': 'A boat', 'c.webp': '' },
      zh: { 'a.webp': '风筝' },
      fr: {},
    },
    toTraditional,
  )
  const texts = (lang: string) =>
    Object.assign(
      {},
      ...Object.keys(files).map((f) => (f.startsWith(`alt.${lang}.`) ? files[f] : {})),
    )
  expect(texts('en')).toEqual({ 'a.webp': 'A kite', 'b.webp': 'A boat', 'c.webp': '' })
  expect(texts('zh')).toEqual({ 'a.webp': '风筝', 'c.webp': '' })
  expect(texts('zh-TW')).toEqual({ 'a.webp': '風箏', 'c.webp': '' })
  // a language without a table gets no files for decoration alone
  expect(langs.sort()).toEqual(['en', 'zh', 'zh-TW'])
})

it('a translation brings the texts of the pictures that have none of their own', async () => {
  const root = packageRoot()
  const picture = { type: 'image', role: 'picture', src: 'asset:a.webp' }
  const elements = [
    { ...picture, id: 'kite' },
    { ...picture, id: 'quiet', src: 'asset:c.webp' },
    { ...picture, id: 'own', alt: 'Ours' },
    { ...picture, id: 'plain', role: undefined },
  ]
  writeFileSync(
    join(root, 'templates', 'deck.json'),
    JSON.stringify({ id: 'deck', lang: 'en', pages: [{ id: 'p', elements }] }),
  )
  writeFileSync(join(root, 'translations', 'zh', 'deck.json'), JSON.stringify({ texts: {} }))
  const out = join(root, 'out')
  await buildTranslations({ root, out })
  const texts = (lang: string) =>
    JSON.parse(readFileSync(join(out, lang, `${shardOf('deck')}.json`), 'utf8')).deck.texts
  expect(texts('zh')).toEqual({ 'p/kite#alt': '红色的软件风筝', 'p/quiet#alt': '' })
  expect(texts('zh-TW')).toEqual({ 'p/kite#alt': '紅色的軟體風箏', 'p/quiet#alt': '' })
})

it("the library's texts are those of the language opened, whatever the source has", () => {
  const picture = { type: 'image', role: 'picture', src: 'asset:a.webp' }
  const elements = [
    { ...picture, id: 'kite' },
    { ...picture, id: 'own', alt: 'Ours' },
  ]
  const source = { id: 'deck', name: 'Deck', lang: 'en', pages: [{ id: 'p', elements }] }
  const opened = (template: object, texts: object, lang: string) =>
    applyTranslation(template as typeof source, { texts } as never, lang).pages[0]!.elements.map(
      (el) => (el as { alt?: string }).alt,
    )
  const english = structuredClone(source)
  describeTemplate(
    english,
    Object.assign(() => 'A red kite', { langs: ['en'] }),
  )
  const french = { 'p/kite#alt': 'Un cerf-volant rouge' }
  // as the build wrote it, and as the editor has it once the picture has its address
  for (const template of [english, resolveAssetRefs(english as never, (name) => `/${name}`)]) {
    expect(opened(template, {}, 'fr')).toEqual([undefined, 'Ours'])
    expect(opened(template, french, 'fr')).toEqual(['Un cerf-volant rouge', 'Ours'])
  }
  expect(opened(source, { 'p/kite#alt': 'A red kite' }, 'en')).toEqual(['A red kite', 'Ours'])
  // decoration
  expect(opened(english, { 'p/kite#alt': '' }, 'fr')).toEqual(['', 'Ours'])
  const quiet = structuredClone(source)
  describeTemplate(
    quiet,
    Object.assign(() => '', { langs: ['en'] }),
  )
  expect(opened(quiet, {}, 'en')).toEqual([undefined, 'Ours'])
})

it('the app finds library pictures by words, for the assistant', async () => {
  const { templateLibrary } = await import('./index')
  const { pictureLibrary } = await import('./picture-library')
  const library = pictureLibrary as Required<typeof pictureLibrary>
  const search = vi.spyOn(library, 'search').mockResolvedValue([])
  onTestFinished(() => search.mockRestore())
  await templateLibrary.pictures!.search!('kite', { n: 1 })
  expect(search).toHaveBeenCalledWith('kite', { n: 1 })
})

it('a library picture is described from the one part that holds it', async () => {
  vi.stubEnv('GLADOFFICE_TEMPLATES_URL', 'https://tmpl.example.test/')
  onTestFinished(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  const { files } = altFiles({ 'a.webp': { subjectSentence: 'a red kite' } })
  const fetch = vi.fn(async (url: URL) => {
    const name = url.pathname.split('/').pop()!
    return Response.json(name === 'index.json' ? { altLangs: ['en'] } : files[name])
  })
  vi.stubGlobal('fetch', fetch)
  const { pictureLibrary } = await import('./picture-library')
  expect(await pictureLibrary.describe!('a.webp', 'en')).toBe('A red kite')
  expect(await pictureLibrary.describe!('a.webp', 'en')).toBe('A red kite')
  expect(await pictureLibrary.describe!('a.webp', 'fr')).toBeUndefined()
  expect(fetch).toHaveBeenCalledTimes(2)
})
