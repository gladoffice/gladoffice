// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { contentsOf, readConfig, type Collection } from '../src/config'
import {
  entriesIn,
  localeOf,
  mediaAddress,
  mediaPath,
  newEntryPath,
  newMediaPath,
  pathInLocale,
  shownIn,
  slugOf,
  unhidden,
} from '../src/files'

const posts = (more = '', i18n = '') =>
  contentsOf(
    readConfig(
      `i18n: { default: en, locales: [en, fr] }\ncontent: [{ name: p, type: collection, path: content/posts, ${more} ${i18n && `i18n: { scheme: files, path: ${i18n} },`} fields: [{ name: title, type: string }, { name: date, type: date }] }]`,
    ).items,
  )[0] as Collection
const NOW = '2026-03-01T08:09:10'

it('the entries of a collection are its files, without others', () => {
  const paths = [
    'content/posts/a.md',
    'content/posts/in/b.md',
    'content/posts/README.md',
    'content/posts/a.png',
    'content/posts2/c.md',
    'content/posts/.x.md',
    'content/posts/.drafts/d.md',
  ]
  const found = (more: string) => entriesIn(posts(more), paths).map(({ path }) => path)
  expect(found('exclude: [README.md],')).toEqual(['content/posts/a.md', 'content/posts/in/b.md'])
  expect(found('subfolders: false,')).toEqual(['content/posts/a.md', 'content/posts/README.md'])
})

it('a new entry is named by the template, in every script, and never takes a name that is there', () => {
  const name = (title: string, more = '', taken: string[] = [], own?: string) =>
    newEntryPath(posts(more), { title, date: '2027-05-06' }, NOW, taken, own)
  expect(name('Hello, World!')).toBe('content/posts/2026-03-01-hello-world.md')
  expect(name('面包 与 Crème', "filename: '{primary}.md',")).toBe('content/posts/面包-与-creme.md')
  expect(name('', "filename: '{primary}.md',")).toBe('content/posts/untitled.md')
  expect(name('../../x', "filename: '/{year}/{fields.date}/{primary}.md',")).toBe(
    'content/posts/2026/2027-05-06/x.md',
  )
  expect(
    name('A', "filename: '{primary}.md',", ['content/posts/a.md', 'content/posts/A-2.md']),
  ).toBe('content/posts/a-3.md')
  expect(name('A', "filename: '{primary}.md',", [], 'My Name')).toBe('content/posts/my-name.md')
})

it('no new article of a Hugo project is called index or a number alone', () => {
  const name = (title: string, template: string, own?: string, settings = 'hugo.toml') =>
    newEntryPath(posts(`filename: '${template}',`), { title }, NOW, [settings], own)
  expect(name('Index', '{primary}.md')).toBe('content/posts/index_.md')
  expect(name('A', '{primary}.md', 'Index')).toBe('content/posts/index_.md')
  expect(name('2', '{primary}.md')).toBe('content/posts/post-2.md')
  expect(name('Index', '{year}-{primary}.md')).toBe('content/posts/2026-index.md')
  expect(name('A', '{primary}/index.md')).toBe('content/posts/a/index.md')
  // data, and a website of another kind
  expect(name('Index', '{primary}.json')).toBe('content/posts/index.json')
  expect(name('Index', '{primary}.md', undefined, 'src/hugo.toml')).toBe('content/posts/index.md')
})

it('a path that would hide other articles of a Hugo project gets another name', () => {
  const paths = ['hugo.toml', 'content/posts/a/index.md', 'content/posts/2026/b.md']
  const free = (path: string) => unhidden(`content/posts/${path}`, posts(), paths)
  expect(free('index.md')).toBe('content/posts/index_.md')
  expect(free('index.fr.md')).toBe('content/posts/index_.fr.md')
  expect(free('2026/index.md')).toBe('content/posts/2026/index_.md')
  expect(free('2.md')).toBe('content/posts/post-2.md')
  // an article with a folder of its own
  for (const own of ['c/index.md', 'a/index.fr.md', 'bread.md'])
    expect(free(own)).toBe(`content/posts/${own}`)
})

it('a new entry of the default language has that language’s mark', () => {
  const place = { at: 'suffix', separator: '.', omit: false } as const
  const codes = ['en', 'fr'].map((code) => ({ code, label: code }))
  const locales = { codes, default: 'en', scheme: 'files', place } as const
  const made = newEntryPath({ ...posts(), locales: { ...locales, codes } }, { title: 'A' }, NOW, [])
  expect(made).toMatch(/a\.en\.md$/)
})

it('a name that is taken in any language gets its number before the language', () => {
  const marked = posts("filename: '{primary}.md',", '{ type: filename, position: suffix }')
  const made = (taken: string[]) => newEntryPath(marked, { title: 'Hello' }, NOW, taken)
  for (const code of ['en', 'fr']) {
    const path = made([`content/posts/hello.${code}.md`])
    expect(path).toBe('content/posts/hello-2.en.md')
    expect(entriesIn(marked, [path])).toHaveLength(1)
  }
  expect(made(['content/posts/hello.en.md', 'content/posts/Hello-2.fr.md'])).toBe(
    'content/posts/hello-3.en.md',
  )
})

it('a translation lies where the configuration says, and is read back', () => {
  const file = 'content/posts/guides/about.md'
  for (const [place, french] of [
    ['{ type: filename, position: suffix, default: omit }', 'content/posts/guides/about.fr.md'],
    [
      '{ type: filename, position: prefix, separator: _, default: omit }',
      'content/posts/guides/fr_about.md',
    ],
    ['{ type: folder, position: root, default: omit }', 'fr/content/posts/guides/about.md'],
    ['{ type: folder, position: collection, default: omit }', 'content/posts/fr/guides/about.md'],
    ['{ type: folder, position: parent, default: omit }', 'content/posts/guides/fr/about.md'],
    [
      '{ type: folder, position: custom, after: content, default: omit }',
      'content/fr/posts/guides/about.md',
    ],
  ] as const) {
    const collection = posts('', place)
    expect(pathInLocale(file, 'fr', collection)).toBe(french)
    expect(localeOf(french, collection)).toEqual({ path: file, code: 'fr' })
    expect(entriesIn(collection, [french, file])).toEqual([
      { path: file, locales: { en: file, fr: french } },
    ])
  }
  const explicit = posts('', '{ type: folder, position: collection }')
  expect(pathInLocale('content/posts/a.md', 'en', explicit)).toBe('content/posts/en/a.md')
})

it('languages in folders beside the entry are found in a collection at the root too', () => {
  const place = '{ type: folder, position: parent }'
  const collection = { ...posts('', place), path: '' }
  const [english, french] = ['en', 'fr'].map((code) => pathInLocale('a.md', code, collection))
  expect([english, french]).toEqual(['en/a.md', 'fr/a.md'])
  expect(entriesIn(collection, [english!, french!, 'then/a.md'])).toEqual([
    { path: 'a.md', locales: { en: english, fr: french } },
  ])
})

it('a picture’s address and its file are found from each other', () => {
  const media = readConfig(
    'media: [{ name: a, input: public/assets, output: /assets }, { name: b, input: public, output: "" }]',
  ).media
  expect(mediaAddress('public/assets/in/a.png', media[0]!)).toBe('/assets/in/a.png')
  expect(mediaPath('/assets/in/a%20b.png?x', media)).toBe('public/assets/in/a b.png')
  expect(mediaPath('/logo.svg', media)).toBe('public/logo.svg')
  expect(mediaPath('https://example.com/a.png', media)).toBeUndefined()
  expect(mediaPath('/assets/../../x', media)).toBeUndefined()
})

it('a file is used where its whole address stands', () => {
  const { media } = readConfig('media: { input: public/assets, output: /assets }')
  const uses = (text: string) => shownIn(text, [{ path: 'public/assets/my photo.jpg' }], media)
  for (const text of [
    '![](/assets/my%20photo.jpg)',
    'image: /assets/my photo.jpg',
    '<img src="https://ada.example/assets/my%20photo.jpg?w=2">',
    '../assets/my photo.jpg.',
  ])
    expect(uses(text), text).toHaveLength(1)
  for (const text of [
    '![](/assets/my%20photo.jpg.webp)',
    '/assets/my photo.jpg-old',
    '/old/assets/my photo.jpg',
  ])
    expect(uses(text), text).toEqual([])
})

it('a new picture gets a free name, and one the library does not take is refused', () => {
  const [media] = readConfig(
    'media: { input: public, output: "", extensions: [jpg], maxsize: 1KB }',
  ).media
  expect(
    newMediaPath({ name: 'My photo (1).JPG', size: 9 }, media!, ['public/my-photo-1-.jpg']),
  ).toBe('public/My-photo-1--2.jpg')
  expect(newMediaPath({ name: 'a.png', size: 9 }, media!, [])).toEqual({ refused: 'type' })
  expect(newMediaPath({ name: 'a.jpg', size: 9999 }, media!, [])).toEqual({ refused: 'size' })
})

it('a name keeps the letters of its script and fits a file system', () => {
  expect(['Йога и ёлка', 'Їжак', 'Žlutý kůň'].map(slugOf)).toEqual([
    'йога-и-ёлка',
    'їжак',
    'zluty-kun',
  ])
  expect(
    new TextEncoder().encode(`2026-12-31-${slugOf('文'.repeat(100))}-2.md`).length,
  ).toBeLessThan(256)
})
