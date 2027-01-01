// SPDX-License-Identifier: Apache-2.0
// The forms are those of real websites of seven site builders, written anew and small.
import { expect, it } from 'vitest'
import { contentsOf, readConfig, type Collection } from '../src/config'
import { configText, findContent } from '../src/detect'
import { readEntry, writeEntry } from '../src/entry'
import { entriesIn } from '../src/files'

const post = (more = '', body = 'Text.\n') => `---\ntitle: One\n${more}---\n\n${body}`

async function look(files: Record<string, string>) {
  const asked: string[][] = []
  const texts = new Map<string, string>()
  const proposal = await findContent({
    paths: () => Object.keys(files),
    load: async (paths) => {
      asked.push(paths)
      for (const path of paths) texts.set(path, files[path]!)
    },
    textAt: (path) => texts.get(path),
  })
  const text = configText(proposal, proposal.found)
  const config = readConfig(text)
  expect(config.problems).toEqual([])
  const contents = contentsOf(config.items)
  // whatever is proposed reads the files, and an entry that did not change is the same bytes
  for (const content of contents) {
    const paths =
      content.type === 'file'
        ? [content.path]
        : entriesIn(content, Object.keys(files)).map(({ path }) => path)
    for (const path of paths)
      expect(writeEntry(files[path]!, readEntry(files[path]!, content), content)).toBe(files[path])
  }
  const at = (path: string) => contents.find((each) => each.path === path) as Collection
  const types = (path: string) =>
    Object.fromEntries(
      at(path).fields.map(({ name, type, list }) => [name, type + (list ? '[]' : '')]),
    )
  return { ...proposal, asked, text, config, at, types }
}
const brief = ({ found }: Awaited<ReturnType<typeof look>>) =>
  found.map(({ label, path, count }) => [label, path, count])

it('an Astro blog, with its pictures beside the source', async () => {
  const image = 'heroImage: ../../assets/a.jpg\n'
  const site = await look({
    'README.md': post(),
    'src/content.config.ts': `glob({ base: './src/notes', pattern: '**/*.md' }), glob({ base: \`./\${X}\` })`,
    'src/assets/a.jpg': '',
    'src/content/blog/one.md': post(image),
    'src/content/blog/two.md': post(image),
    'src/content/blog/three.mdx': post(),
    'src/content/authors/ada.json': '{ "name": "Ada" }\n',
    'src/content/authors/eva.json': '{ "name": "Eva" }\n',
    'src/notes/only.md': post(),
    'src/pages/about.md': post('layout: ../layouts/A.astro\n'),
  })
  expect(brief(site)).toEqual([
    ['Blog', 'src/content/blog', 2],
    ['Blog (mdx)', 'src/content/blog', 1],
    ['Notes', 'src/notes', 1],
    ['Authors', 'src/content/authors', 2],
    ['Pages', 'src/pages', 1],
  ])
  expect(site.media).toEqual({ input: 'src/assets', output: '../../assets' })
  expect(site.types('src/content/blog')).toEqual({
    title: 'string',
    heroImage: 'image',
    body: 'rich-text',
  })
  expect(site.at('src/content/blog').filename.template).toBe('{primary}.md')
  expect(site.at('src/content/authors')).toMatchObject({
    format: 'json',
    filename: { template: '{primary}.json' },
  })
})

it('a Hugo site with TOML and YAML front matter, sections and bundles', async () => {
  const toml = '+++\ntitle = "One"\ndate = 2026-01-02T03:04:05+01:00\ndraft = true\n+++\n\nText.\n'
  const site = await look({
    'content/_index.md': post(),
    'content/about.md': post(),
    'content/posts/_index.md': post(),
    'content/posts/one.md': toml,
    'content/posts/two.md': toml,
    'content/posts/old.md': post('date: 2020-01-02T03:04:05Z\n'),
    'content/trips/rome/index.md': post(),
    'content/trips/rome/a.jpg': '',
    'content/trips/bern/index.md': post(),
    'content/en/news/one.md': post(),
    'archetypes/default.md': post(),
    'themes/x/content/posts/one.md': post(),
    'static/uploads/a.png': '',
  })
  expect(brief(site)).toEqual([
    ['Posts', 'content/posts', 3],
    ['News', 'content/en/news', 1],
    ['Trips', 'content/trips', 2],
    ['Pages', 'content', 1],
  ])
  expect(site.at('content/posts')).toMatchObject({
    format: 'toml-front-matter',
    exclude: ['_index.md'],
    view: { primary: 'title', by: 'date', descending: true, fields: ['title', 'date', 'draft'] },
  })
  expect(site.at('content/posts').fields[1]!.options).toEqual({
    time: true,
    format: "yyyy-MM-dd'T'HH:mm:ssXXX",
  })
  expect(site.at('content/trips').filename.template).toBe('{primary}/index.md')
  expect(site.at('content').subfolders).toBe(false)
  expect(site.media).toEqual({ input: 'static/uploads', output: '/uploads' })
})

it('a Jekyll site: dated names, drafts, folders of years, data', async () => {
  const site = await look({
    '_config.yml': 'title: Site\n',
    '_includes/a.md': post(),
    '_drafts/idea.md': post('layout: post\n'),
    '_posts/2025/2025-01-02-one.md': post('layout: post\ntags: a b\n', 'See {{ site.url }}.\n'),
    '_posts/2025/2025-01-03-two.md': post('layout: post\ntags: [a]\n'),
    '_posts/2026/2026-01-02-three.md': post('layout: post\n'),
    '_posts/2026/2026-01-02-old.html': post('', '<p>Text</p>\n'),
    '_recipes/bread.md': post('minutes: 90\n'),
    '_data/people.yml': '- name: Ada\n  # born\n  year: 1815\n- name: Eva\n',
    '_data/nav.json': '{ "main": [{ "text": "Home", "url": "/" }], "open": true }',
    '_data/words.yml': '- one\n- two\n',
  })
  expect(brief(site)).toEqual([
    ['Posts', '_posts', 3],
    ['Posts (html)', '_posts', 1],
    ['Recipes', '_recipes', 1],
    ['Drafts', '_drafts', 1],
    ['People', '_data/people.yml', 1],
    ['Nav', '_data/nav.json', 1],
  ])
  expect(site.found.map(({ chosen }) => chosen)).toEqual([true, true, true, true, false, false])
  const posts = site.at('_posts')
  expect(posts.filename.template).toBe('/{year}/{year}-{month}-{day}-{primary}.md')
  // a new article needs its design, and nobody writes it
  expect(posts.fields.find(({ name }) => name === 'layout')).toMatchObject({
    hidden: true,
    default: 'post',
  })
  // one text in one file and a list in another
  expect(site.found[0]!.left).toEqual(['tags'])
  expect(posts.fields.at(-1)!.options.preserve).toEqual([{ start: '{{', end: '}}' }])
  expect(site.types('_data/people.yml')).toEqual({ name: 'string', year: 'number' })
  expect(site.at('_data/people.yml')).toMatchObject({ list: true, format: 'yaml' })
  expect(site.types('_data/nav.json')).toEqual({ main: 'object[]', open: 'boolean' })
})

it('any folder with two articles, and none of the others', async () => {
  const site = await look({
    'docs/guide/one.md': post(),
    'docs/guide/two.md': post(),
    'docs/guide/more/three.md': post(),
    'journal/2025/one.md': post(),
    'journal/2025/two.md': post(),
    'journal/2026/three.md': post(),
    'notes/one.md': 'No front matter\n',
    'notes/two.md': 'None\n',
    'single/one.md': post(),
    'node_modules/x/a.md': post(),
    'node_modules/x/b.md': post(),
    '.github/a.md': post(),
    '.github/b.md': post(),
    'docs/guide/CHANGELOG.md': post(),
  })
  expect(brief(site)).toEqual([
    ['Journal', 'journal', 3],
    ['Guide', 'docs/guide', 3],
  ])
  expect(site.at('docs/guide').exclude).toEqual(['CHANGELOG.md'])
  const none = await look({ 'README.md': '# Hi', 'src/a.ts': '' })
  expect(none).toMatchObject({ found: [], skipped: [] })
})

it('what is counted is what is sampled and listed', async () => {
  const blog = await look({
    'content/blog/a.md': post(),
    'content/blog/.drafts/b.md': post(),
    'content/blog/tests/example.md': post('level: 1\n'),
  })
  expect(brief(blog)).toEqual([['Blog', 'content/blog', 2]])
  expect(blog.asked).toEqual([['content/blog/a.md', 'content/blog/tests/example.md']])
  const pages = await look({ 'content/rome/index.md': post(), 'content/bern/index.md': post() })
  expect(brief(pages)).toEqual([['Pages', 'content', 2]])
  const years = await look({ 'posts/2025/a.md': post(), 'posts/2026/b.md': post() })
  expect(brief(years)).toEqual([['Posts', 'posts', 2]])
})

it('a file of data may have a field named body', async () => {
  const site = await look({ 'data/site.json': '{ "body": "Welcome", "more": { "body": "x" } }' })
  expect(site.types('data/site.json')).toEqual({ body: 'string', more: 'object' })
})

it('fields get the type all samples agree on', async () => {
  const front = (more: string) =>
    `date: 2026-01-02 03:04:05 +0100\ntags: [a]\nseo: { on: yes }\n${more}`
  const site = await look({
    'posts/a.md': post(
      `${front('year: 2020\nsummary: x\nodd: 1\n')}links:\n  - { url: a, n: 1 }\n`,
    ),
    'posts/b.md': post(`${front('year: x\nodd: [1]\nempty:\n')}og:image: x\nlinks: []\n`),
    'posts/c.md': post(`${front(`long: ${'word '.repeat(30)}\n`)}day: 2026/01/02\nsizes: [1, 2]\n`),
  })
  expect(site.types('posts')).toEqual({
    title: 'string',
    date: 'date',
    tags: 'string[]',
    seo: 'object',
    year: 'string',
    summary: 'text',
    links: 'object[]',
    long: 'text',
    day: 'date',
    sizes: 'number[]',
    body: 'rich-text',
  })
  expect(site.found[0]!.left.sort()).toEqual(['empty', 'odd', 'og:image'])
  const { fields } = site.at('posts')
  const field = (name: string) => fields.find((each) => each.name === name)!
  expect(field('date').options.format).toBe('yyyy-MM-dd HH:mm:ss xx')
  expect(field('day').options).toEqual({ format: 'yyyy/MM/dd' })
  expect(fields.filter(({ required }) => required).map(({ name }) => name)).toEqual([
    'title',
    'date',
    'tags',
    'seo',
  ])
})

it('MDX with components and HTML are edited as text', async () => {
  const kind = async (path: string, body: string) => {
    const site = await look({ [`content/posts/a.${path}`]: post('', body) })
    return site.types('content/posts').body
  }
  expect(await kind('mdx', "import A from 'a'\n\nText\n")).toBe('code')
  expect(await kind('mdx', 'Text <Chart data={a} />\n')).toBe('code')
  expect(await kind('mdx', 'Plain `{code}` and\n\n```js\nconst a = {}\n```\n')).toBe('rich-text')
  expect(await kind('md', 'Text { x }\n')).toBe('rich-text')
})

it('what cannot be edited is named with the reason', async () => {
  const site = await look({
    'content/blog/a.md': '---js\nconst title = 1\n---\nText\n',
    'content/blog/b.md': '---js\nconst title = 1\n---\nText\n',
    'content/notes/a.org': '* A',
    'content/notes/b.org': '* B',
  })
  expect(site.found).toEqual([])
  expect(site.skipped).toEqual([
    { path: 'content/notes', count: 2, reason: 'format' },
    { path: 'content/blog', count: 2, reason: 'unreadable' },
  ])
})

it('the media folder is found from the addresses in the articles', async () => {
  const media = async (address: string, picture: string, path = 'content/posts/a.md') =>
    (await look({ [path]: post('', `![x](${address})\n`), [picture]: '' })).media
  expect(await media('/images/2026/a.png', 'public/images/2026/a.png')).toEqual({
    input: 'public/images',
    output: '/images',
  })
  expect(await media('/static/images/a.png', 'public/static/images/a.png')).toEqual({
    input: 'public/static',
    output: '/static',
  })
  expect(await media('img/a.png', 'static/img/a.png')).toEqual({
    input: 'static/img',
    output: 'img',
  })
  expect(await media('/a.png', 'static/a.png')).toEqual({ input: 'static', output: '' })
  expect(await media('https://x.org/images/a.png', 'src/a.png')).toBeUndefined()
  // beside its article, and another file of the same name
  expect(await media('./a.png', 'content/posts/a.png')).toBeUndefined()
  expect(await media('/other/a.png', 'src/icons/a.png')).toBeUndefined()
})

it('the media folder is that of the articles’ own project among several', async () => {
  const text = post('', '![x](/images/cover.jpg)\n')
  for (const [own, other] of [
    ['b/', 'a/'],
    ['', 'docs/'],
    ['docs/', ''],
  ]) {
    const site = await look({
      [`${other}astro.config.mjs`]: '',
      [`${other}public/images/cover.jpg`]: '',
      [`${own}astro.config.mjs`]: '',
      [`${own}public/images/cover.jpg`]: '',
      [`${own}src/content/blog/one.md`]: text,
      [`${own}src/content/blog/two.md`]: text,
    })
    expect(site.media, own).toEqual({ input: `${own}public/images`, output: '/images' })
  }
  // one that only another project has is no picture of theirs
  const without = await look({
    'a/astro.config.mjs': '',
    'a/public/images/cover.jpg': '',
    'b/astro.config.mjs': '',
    'b/src/content/blog/one.md': text,
    'b/src/content/blog/two.md': text,
  })
  expect(without.media).toBeUndefined()
})

it('one request for at most 40 texts', async () => {
  const files = Object.fromEntries(
    Array.from({ length: 20 }, (_, i) =>
      Array.from({ length: 50 }, (_, n) => [`content/s${i}/${n}.md`, post()]),
    ).flat(),
  )
  const { asked, found } = await look(files)
  expect(asked).toHaveLength(1)
  expect(asked[0]!.length).toBeLessThanOrEqual(40)
  expect(found).toHaveLength(12)
})

it('the file is read back without a problem, and has the chosen names', async () => {
  const { found, ...rest } = await look({
    'content/文章/一.md': post(),
    'content/posts/a.md': post(),
    '_posts/2026-01-01-a.md': post(),
  })
  expect(found.map(({ name, label }) => [name, label])).toEqual([
    ['posts', 'Posts'],
    ['posts-2', '_posts'],
    ['content', '文章'],
  ])
  const text = configText({ found, ...rest }, [{ name: 'content', label: ' Essays: 1 ' }])
  const { items } = readConfig(text)
  expect(items).toMatchObject([{ name: 'content', label: 'Essays: 1', path: 'content/文章' }])
  expect(text).toContain('merge: true')
})
