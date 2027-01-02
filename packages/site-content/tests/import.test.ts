// SPDX-License-Identifier: Apache-2.0
// docs/spec/site-content.md, 12.
import { zipSync, strToU8 } from 'fflate'
import { expect, it } from 'vitest'
import { contentsOf, readConfig, type Collection } from '../src/config'
import { BODY } from '../src/entry'
import {
  articleFrom,
  articlePath,
  articleText,
  inLanguage,
  overOld,
  type Source,
} from '../src/import'
import { takesFiles } from '../src/places'
import { wordFacts } from '../src/word'

const FIELDS = `
      - { name: title, type: string, required: true }
      - { name: date, type: date }
      - { name: description, type: text }
      - { name: authors, type: string, list: true }
      - { name: slug, type: string }
      - { name: lang, type: string }
      - { name: draft, type: boolean }
      - { name: weight, type: number }
      - { name: body, type: rich-text }`
function site(
  more = '',
  fields = FIELDS,
  media = 'media: { input: public/assets, output: /assets }',
) {
  const config = readConfig(`${media}
content:
  - name: posts
    type: collection
    path: posts
${more}    fields:${fields}
`)
  return { config, collection: contentsOf(config.items)[0] as Collection }
}
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const NOW = '2027-01-01T10:00:00'
const from = (source: Partial<Source>, where = site(), taken: string[] = []) =>
  articleFrom({ name: 'my_old-notes.docx', text: '', ...source }, where.collection, where.config, {
    taken,
    now: NOW,
  })

it('the title is the property, the Title paragraph, the heading at the start or the file’s name', async () => {
  const both = await from({
    text: '# Bread\n\nWarm.\n\n## Flour\n\nRye.\n',
    info: { title: 'All about bread' },
  })
  expect(both.values).toMatchObject({
    title: 'All about bread',
    [BODY]: '## Bread\n\nWarm.\n\n### Flour\n\nRye.\n',
  })
  const same = await from({
    text: '# **Bread** & salt\n\nWarm.\n',
    info: { title: 'Bread & salt' },
  })
  expect(same.values).toMatchObject({ title: 'Bread & salt', [BODY]: 'Warm.\n' })
  const styled = await from({ text: 'My bread\n\n# Flour\n', info: { heading: 'My bread' } })
  expect(styled.values).toMatchObject({ title: 'My bread', [BODY]: '## Flour\n' })
  const heading = await from({ text: '### Bread\n\nWarm.\n\n#### Flour\n\n##### Rye\n' })
  expect(heading.values).toMatchObject({
    title: 'Bread',
    [BODY]: 'Warm.\n\n## Flour\n\n### Rye\n',
  })
  const later = await from({ text: 'Warm.\n\n# Flour\n\nRye.\n' })
  expect(later.values).toMatchObject({
    title: 'my old notes',
    [BODY]: 'Warm.\n\n## Flour\n\nRye.\n',
  })
})

it('date, description, authors, slug, language and the draft mark go where the collection has them', async () => {
  const info = {
    title: 'Été à Paris',
    description: 'Hot.',
    authors: ['Ada', 'Bob'],
    created: '2026-03-02T09:00:00',
  }
  const made = await from({ text: 'Hot.\n', info, language: 'fr' })
  expect(made.values).toEqual({
    title: 'Été à Paris',
    date: '2026-03-02',
    description: 'Hot.',
    authors: ['Ada', 'Bob'],
    slug: 'ete-a-paris',
    lang: 'fr',
    draft: true,
    [BODY]: 'Hot.\n',
  })
  const few = await from(
    { text: 'Hot.\n', info },
    site('', '\n      - { name: title, type: string }\n      - { name: body, type: rich-text }'),
  )
  expect(few.values).toEqual({ title: 'Été à Paris', [BODY]: 'Hot.\n' })
  expect((await from({ text: 'x' })).values.date).toBe('2027-01-01')
})

it('front matter fills fields of its name, and what fits none is named', async () => {
  const text =
    '---\ntitle: Rye\npubDate: 2025-05-06T07:08:00Z\nsummary: Dark\nauthor: Ada\nweight: heavy\nlayout: post\ndraft: false\n---\n# Rye\n\nDark.\n'
  const made = await from({ name: 'rye.md', text })
  expect(made.values).toMatchObject({
    title: 'Rye',
    date: '2025-05-06',
    description: 'Dark',
    authors: ['Ada'],
    draft: true,
    [BODY]: 'Dark.\n',
  })
  expect(made.values).not.toHaveProperty('weight')
  expect(made.left).toEqual([{ what: 'details', names: ['weight', 'layout'] }])
})

it('pictures go into the library once, with a safe name and their alternative text', async () => {
  const url = `data:image/png;base64,${PNG}`
  const text = `# Warm bread\n\n![A loaf](${url})\n\nAgain ![](${url}) and ![far](https://a.example/b.png).\n`
  const made = await from({ text }, site(), ['public/assets/warm-bread-1.png'])
  expect(made.files.map(({ path }) => path)).toEqual(['public/assets/warm-bread-1-2.png'])
  expect(made.files[0]!.content.slice(0, 4)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))
  const address = '/assets/warm-bread-1-2.png'
  expect(made.values[BODY]).toBe(
    `![A loaf](${address})\n\nAgain ![](${address}) and ![far](https://a.example/b.png).\n`,
  )
  expect(made.left).toEqual([])
})

it('a picture the library does not take is written in a format it takes, or named', async () => {
  const where = site('', FIELDS, 'media: { input: i, output: /i, extensions: [webp] }')
  const source = { name: 'x.md', text: `![A loaf](data:image/png;base64,${PNG})\n` }
  const options = { taken: [], now: NOW }
  const without = await articleFrom(source, where.collection, where.config, options)
  expect(without.values[BODY]).toBe('A loaf\n')
  expect(without.left).toEqual([{ what: 'pictures', names: ['A loaf'] }])
  const asked: string[] = []
  const fitted = await articleFrom(source, where.collection, where.config, {
    ...options,
    fit: async (_, type) => (asked.push(type), new Uint8Array([1])),
  })
  expect(asked).toEqual(['webp'])
  expect(fitted.values[BODY]).toBe('![A loaf](/i/x-1.webp)\n')
  // no library at all
  const none = await from(source, site('', FIELDS, ''))
  expect(none.left).toEqual([{ what: 'pictures', names: ['A loaf'] }])
})

it('a Markdown file’s pictures are taken from beside it', async () => {
  const bytes = new Uint8Array(Buffer.from(PNG, 'base64'))
  const made = await from({
    name: 'rye.md',
    text: 'A ![loaf](img/my%20loaf.png) and ![gone](gone.png "Title").\n\n`![code](gone.png)`\n',
    beside: async (path) => (path === 'img/my loaf.png' ? bytes : undefined),
  })
  expect(made.values[BODY]).toBe('A ![loaf](/assets/rye-1.png) and gone.\n\n`![code](gone.png)`\n')
  expect(made.left).toEqual([{ what: 'pictures', names: ['gone.png'] }])
})

it('a text for MDX has no sign that would be code', async () => {
  const where = site("    filename: '{primary}.mdx'\n")
  const made = await from(
    { text: 'If {x} < 3 and a<b.\n\n```\n{x} < 3\n```\n\nSee `{y}`.\n' },
    where,
  )
  expect(made.values[BODY]).toBe('If \\{x} \\< 3 and a\\<b.\n\n```\n{x} < 3\n```\n\nSee `{y}`.\n')
})

it('tables, lists, footnotes, links and code stay as they are', async () => {
  const text =
    'A [link](https://a.example) and a note[^1].\n\n- one\n  - two\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n> Quote\n\n```js\n# no heading\n```\n\n[^1]: The note.\n'
  expect((await from({ text })).values[BODY]).toBe(text)
})

it('what stands beside the title in its heading stays', async () => {
  const text = `# Docs ![logo](data:image/png;base64,${PNG}) [site](https://a.example)[^1]\n\nWarm.\n\n[^1]: Note.\n`
  const made = await from({ text, info: { title: 'Docs site' } })
  expect(made.values).toMatchObject({
    title: 'Docs site',
    [BODY]:
      '![logo](/assets/docs-site-1.png) [site](https://a.example) [^1]\n\nWarm.\n\n[^1]: Note.\n',
  })
})

it('front matter called as the field of the text does not take its place', async () => {
  const where = site(
    '',
    '\n      - { name: title, type: string }\n      - { name: content, type: rich-text }',
  )
  const text = '---\ncontent: teaser\n---\nThe whole article.\n'
  const made = await from({ name: 'a.md', text }, where)
  expect(made.values.content).toBe('The whole article.\n')
  expect(made.left).toEqual([{ what: 'details', names: ['content'] }])
})

it('in MDX nothing outside of code begins a component or an expression', async () => {
  const text =
    'Use List<T> with <Box a={1}>.<br>\n\n<div style="x">{y}</div>\n\n![{a}](https://a.example/b.png) H<sub>2</sub>O\n\n[^1]: {note}\n'
  const made = await from({ text }, site("    filename: '{primary}.mdx'\n"))
  expect(made.values[BODY]).toBe(
    'Use List\\<T> with \\<Box a=\\{1}>.<br/>\n\n\\<div style="x">\\{y}\\</div>\n\n![\\{a}](https://a.example/b.png) H<sub>2</sub>O\n\n[^1]: \\{note}\n',
  )
})

it('a date with an offset stays the same moment', async () => {
  const fields = `
      - { name: title, type: string }
      - { name: date, type: date, options: { format: "yyyy-MM-dd'T'HH:mm:ssXXX" } }
      - { name: body, type: rich-text }`
  const text = '---\ndate: 2026-07-14T09:00:00-07:00\n---\nx\n'
  const { values } = await from({ name: 'a.md', text }, site('', fields))
  expect(new Date(String(values.date)).toISOString()).toBe('2026-07-14T16:00:00.000Z')
})

it('an entry that is replaced gets only what the file itself names', async () => {
  const where = site(
    '',
    `
      - { name: title, type: string }
      - { name: featured, type: boolean, required: true }
      - { name: expiry, type: date }
      - { name: kind, type: string, default: note }
      - { name: weight, type: number }
      - { name: body, type: rich-text }`,
  )
  const { values, start } = await from(
    { name: 'rye-bread.md', text: '---\nweight: 2\n---\nNew.\n' },
    where,
  )
  const old =
    '---\ntitle: Rye, bread\nfeatured: true\nexpiry: 2030-01-01\nkind: story\nweight: 1\n---\n\nOld.\n'
  const made = articleText(where.collection, values, { draft: true, old, start })
  expect(made.text).toBe(old.replace('weight: 1', 'weight: 2').replace('Old.', 'New.'))
  // what the person sets afterwards counts as named
  const set = { ...values, kind: 'recipe' }
  expect(articleText(where.collection, set, { draft: true, old, start }).text).toContain('recipe')
})

it('only pictures that the final text shows go with it', async () => {
  const where = site()
  const text = `# Rye\n\n![A loaf](data:image/png;base64,${PNG})\n`
  const { values, files } = await from({ text }, where)
  const pictures = (given: Record<string, unknown>) =>
    articleText(where.collection, values, { draft: true, given, files, media: where.config.media })
      .files
  expect(pictures({})).toEqual(files)
  expect(pictures({ [BODY]: 'None.' })).toEqual([])
})

it('an entry that is replaced keeps what the file says nothing of, and its draft mark', () => {
  const { collection } = site()
  const old = { title: 'Old', weight: 3, draft: false, extra: 1, [BODY]: 'Old.' }
  const made = { title: 'New', draft: true, description: '', [BODY]: 'New.' }
  expect(overOld(old, made, collection)).toEqual({ ...old, title: 'New', [BODY]: 'New.' })
  // at every depth
  const seo = { social: { title: 'Old', image: '/a.png' }, id: 1 }
  expect(overOld({ seo }, { seo: { social: { title: 'New', image: '' } } }, collection)).toEqual({
    seo: { social: { title: 'New', image: '/a.png' }, id: 1 },
  })
  // one without the mark is on the website
  expect(overOld({ title: 'Old' }, made, collection)).not.toHaveProperty('draft')
})

it('what is saved is a draft or not, and an entry that is replaced stays what it is', () => {
  const { collection } = site()
  const values = { title: 'New', draft: true, [BODY]: 'New.\n' }
  const text = (draft: boolean, old?: string) =>
    articleText(collection, values, { draft, old }).text
  expect(text(true)).toBe('---\ntitle: New\ndraft: true\n---\n\nNew.\n')
  expect(text(false)).toBe('---\ntitle: New\ndraft: false\n---\n\nNew.\n')
  const live = '---\ntitle: Old\nextra: 1\n---\n\nOld.\n'
  expect(text(true, live)).toBe('---\ntitle: New\nextra: 1\n---\n\nNew.\n')
  expect(text(false, live)).toBe(text(true, live))
  const kept = '---\ntitle: Old\ndraft: true\n---\n\nOld.\n'
  expect(text(true, kept)).toContain('draft: true')
  expect(text(false, kept)).toContain('draft: false')
  expect(articleText(collection, { title: '' }, { draft: true }).problems).toEqual([
    { at: 'title', reason: 'required' },
  ])
})

it('a name that is taken gets a number, and the entry that has it is said', () => {
  const { collection } = site()
  const path = (title: string, paths: string[], beside: string[] = []) =>
    articlePath(collection, { title }, NOW, paths, { beside })
  const name = path('Rye', []).path
  expect(path('Rye', [])).toEqual({ path: name })
  const second = name.replace('.md', '-2.md')
  expect(path('Rye', [name])).toEqual({ path: second, there: name })
  expect(path('Rye', [], [name])).toEqual({ path: second })
  // what another of the files replaces is not there to replace again
  expect(path('Rye', [name], [name])).toEqual({ path: second })
  const { collection: many } = site(
    "    i18n: { locales: [en, fr], scheme: files, path: { type: folder, position: collection } }\n    filename: '{primary}.md'\n",
  )
  expect(articlePath(many, { title: 'Rye' }, NOW, ['posts/en/rye.md'], { language: 'fr' })).toEqual(
    {
      // no translation of the English one, which may be about something else
      path: 'posts/fr/rye-2.md',
    },
  )
})

it('the number of a name that is taken stands before the language', () => {
  const at = (language?: string, position = 'suffix') => {
    const { collection } = site(
      `    i18n: { locales: [en, fr], scheme: files, path: { type: filename, position: ${position} } }\n    filename: '{primary}.md'\n`,
    )
    const paths = ['posts/news.en.md', 'posts/news.fr.md']
    return articlePath(collection, { title: 'News' }, NOW, paths, language ? { language } : {})
  }
  expect(at('fr')).toEqual({ path: 'posts/news-2.fr.md', there: 'posts/news.fr.md' })
  expect(at()).toEqual({ path: 'posts/news-2.en.md', there: 'posts/news.en.md' })
})

it('the last word of a title is no language, and replaces no other article', () => {
  const { collection } = site(
    "    i18n: { locales: [en, it], scheme: files, path: { type: filename, position: suffix, separator: '-', default: omit } }\n    filename: '{primary}.md'\n",
  )
  const at = (title: string, paths: string[], language?: string) =>
    articlePath(collection, { title }, NOW, paths, language ? { language } : {})
  expect(at('Make It', ['posts/make.md'])).toEqual({ path: 'posts/make-it-2.md' })
  // that file is the Italian article "Make"
  expect(at('Make It', ['posts/make-it.md'])).toEqual({ path: 'posts/make-it-2.md' })
  expect(at('Make It', ['posts/make-it-2.md'])).toEqual({
    path: 'posts/make-it-3.md',
    there: 'posts/make-it-2.md',
  })
  expect(at('Make', ['posts/make-it.md'], 'it')).toEqual({
    path: 'posts/make-2-it.md',
    there: 'posts/make-it.md',
  })
})

it('the file is named for the language its own field says, and the field follows the choice', () => {
  const { collection } = site(
    "    i18n: { locales: [en, fr], scheme: files, path: { type: filename, position: suffix } }\n    filename: '{primary}.md'\n",
  )
  const values = { title: 'Rye', lang: 'fr-CA', [BODY]: '' }
  const at = (values: Record<string, unknown>, language?: string) =>
    articlePath(collection, values, NOW, [], language ? { language } : {}).path
  expect(at(values, 'en')).toBe('posts/rye.fr.md')
  expect(at({ title: 'Rye' }, 'fr')).toBe('posts/rye.fr.md')
  const english = inLanguage(collection, values, 'en')
  expect(english).toEqual({ ...values, lang: 'en' })
  expect(at(english, 'fr')).toBe('posts/rye.en.md')
})

it('a collection takes files when new entries and a rich text are possible', () => {
  expect(takesFiles(site().collection)).toBe(true)
  expect(takesFiles(site('    operations: { create: false }\n').collection)).toBe(false)
  const code = '\n      - { name: title, type: string }\n      - { name: body, type: code }'
  expect(takesFiles(site('', code).collection)).toBe(false)
})

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
function docx(body: string, more: Record<string, string> = {}, rels = '') {
  const parts: Record<string, string> = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    '_rels/.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="a" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="b" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    'word/document.xml': `<w:document ${W}><w:body>${body}</w:body></w:document>`,
    'word/_rels/document.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
    ...more,
  }
  return zipSync(
    Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)])),
  )
}

it('a Word file says its title, authors and day, and what Markdown has no form for', () => {
  const core =
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"><dc:title>Bread</dc:title><dc:creator>Ada; Bob</dc:creator><dcterms:created>2026-03-02T12:00:00Z</dcterms:created></cp:coreProperties>'
  const facts = wordFacts(
    docx(
      `<w:p><w:pPr><w:pStyle w:val="Titel"/></w:pPr><w:r><w:t>My </w:t></w:r><w:r><w:t>bread</w:t></w:r></w:p>
<w:p><w:r><w:rPr><w:color w:val="FF0000"/></w:rPr><w:t>Red</w:t></w:r><w:ins w:id="1"><w:r><w:t>new</w:t></w:r></w:ins></w:p>
<w:p><w:r><w:txbxContent><w:p/></w:txbxContent></w:r></w:p>
<w:sectPr><w:cols w:num="2"/></w:sectPr>`,
      {
        'docProps/core.xml': core,
        'word/styles.xml': `<w:styles ${W}><w:style w:styleId="Titel"><w:name w:val="Title"/></w:style></w:styles>`,
        'word/comments.xml': `<w:comments ${W}><w:comment w:id="0"/></w:comments>`,
        'word/header1.xml': `<w:hdr ${W}><w:p><w:r><w:t>Secret</w:t></w:r></w:p></w:hdr>`,
      },
      ['styles', 'comments', 'header']
        .map((type) => {
          const file = type === 'header' ? 'header1' : type
          return `<Relationship Id="${type}" Type="${REL}/${type}" Target="${file}.xml"/>`
        })
        .join(''),
    ),
  )
  expect(facts.info).toMatchObject({ title: 'Bread', authors: ['Ada', 'Bob'], heading: 'My bread' })
  expect(facts.info.created).toMatch(/^2026-03-0[123]T/)
  expect(facts.left).toEqual(['comments', 'headers', 'colors', 'columns', 'boxes', 'changes'])
  const plain = wordFacts(docx('<w:p><w:r><w:rPr><w:color w:val="auto"/></w:rPr></w:r></w:p>'))
  expect(plain).toEqual({ info: {}, left: [] })
})

it('the title of a Word file is the text that is seen and accepted', () => {
  const run = (text: string, more = '') => `<w:r>${more}<w:t>${text}</w:t></w:r>`
  const title = '<w:pPr><w:pStyle w:val="T"/></w:pPr>'
  const { info } = wordFacts(
    docx(
      `<w:p>${title}<w:del w:id="1"><w:r><w:delText>Gone</w:delText></w:r></w:del></w:p>
<w:p>${title}${run('Report')}<w:del w:id="2"><w:r><w:delText> Client A</w:delText></w:r></w:del>${run(' internal', '<w:rPr><w:vanish/></w:rPr>')}<w:ins w:id="3">${run(' 2')}</w:ins></w:p>`,
      {
        'word/styles.xml': `<w:styles ${W}><w:style w:styleId="T"><w:name w:val="Title"/></w:style></w:styles>`,
      },
      `<Relationship Id="s" Type="${REL}/styles" Target="styles.xml"/>`,
    ),
  )
  expect(info.heading).toBe('Report 2')
})
