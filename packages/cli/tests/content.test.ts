// SPDX-License-Identifier: Apache-2.0
// docs/spec/site-content.md, 10. GitHub is the core's own fake.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fakeContent, GITHUB_TOKEN } from '../../site-content/tests/fake-content'
import { run, tempDir } from './helpers'

const CONFIG = `content:
  - name: posts
    label: Posts
    type: collection
    path: posts
    filename: '{year}-{primary}.md'
    view: { fields: [title, date], primary: title, sort: [date], default: { sort: date, order: desc } }
    fields:
      - { name: title, type: string, required: true }
      - { name: date, type: date }
      - { name: tags, type: string, list: true }
      - { name: author, type: string, readonly: true }
      - { name: body, type: rich-text }
  - { name: about, type: file, path: about.json, format: json, fields: [{ name: text, type: string }] }
`
const bread = '---\n# mine\ntitle: Bread\ndate: 2026-01-02\nauthor: Ada\n---\n\nWarm *bread*.\n'
const files = {
  '.pages.yml': CONFIG,
  'posts/bread.md': bread,
  'posts/cake.md': '---\ntitle: Cake\ndate: 2026-03-04\n---\nSweet.\n',
  'about.json': '{ "text": "We bake." }\n',
}

let site: ReturnType<typeof fakeContent>
beforeEach(() => {
  site = fakeContent(files)
  vi.stubGlobal('fetch', site.fetch)
})
afterEach(() => vi.unstubAllGlobals())

const env = {
  ...process.env,
  GLADOFFICE_AUDIT_LOG: 'off',
  // no sign-in of the person who runs the tests
  GLADOFFICE_CONFIG_DIR: tempDir(),
  GITHUB_TOKEN,
}
const content = (what: string, ...more: string[]) =>
  run(['content', what, 'ada/bakery', ...more], { env })
function values(data: unknown): string {
  const file = join(tempDir(), 'values.json')
  writeFileSync(file, JSON.stringify(data))
  return file
}

it('gladoffice content lists, reads and writes entries', async () => {
  const all = await content('list', '--json')
  expect(all.code, all.stdout).toBe(0)
  expect(all.json().detail).toMatchObject({
    repository: 'ada/bakery',
    branch: 'main',
    content: [
      { name: 'posts', type: 'collection', path: 'posts', entries: 2 },
      { name: 'about', type: 'file', path: 'about.json' },
    ],
  })
  const posts = await content('list', '--collection', 'posts')
  expect(posts.stdout.split('\n')).toEqual(['posts/cake.md  Cake', 'posts/bread.md  Bread'])
  const found = (await content('list', '--collection', 'posts', '--search', 'bre', '--json')).json()
  expect(found.detail.entries).toEqual([
    { path: 'posts/bread.md', title: 'Bread', values: { date: '2026-01-02' } },
  ])
  // a search that nothing looks through is not passed over
  const nowhere = await content('list', '--search', 'bre')
  expect(nowhere.code).toBe(1)
  expect(nowhere.stderr).toContain('--collection')

  expect(`${(await content('read', 'posts/bread.md')).stdout}\n`).toBe(bread)
  const read = (await content('read', 'posts/bread.md', '--json')).json().detail
  expect(read).toMatchObject({
    content: 'posts',
    text: bread,
    values: { title: 'Bread', body: 'Warm *bread*.\n' },
  })

  const written = await content(
    'write',
    'posts/bread.md',
    '--values',
    values({ title: 'Rye', date: null }),
    '--base',
    read.sha,
    '--json',
  )
  expect(written.code, written.stdout).toBe(0)
  expect(site.github.files()['posts/bread.md']).toBe(
    '---\n# mine\ntitle: Rye\nauthor: Ada\n---\n\nWarm *bread*.\n',
  )
  expect(written.stdout).not.toContain(GITHUB_TOKEN)
  // what is written is the base of the next change
  const { sha } = written.json().detail
  expect((await content('read', 'posts/bread.md', '--json')).json().detail.sha).toBe(sha)
  const same = await content('write', 'posts/bread.md', '--values', values({ title: 'Rye' }))
  expect(same.stdout).toContain('nothing had changed')
})

it('a new entry gets its name from the collection, or the path it is given', async () => {
  const made = await content(
    'write',
    '--collection',
    'posts',
    '--values',
    values({ title: 'Été', body: 'Hot.\n' }),
    '--json',
  )
  expect(made.code, made.stdout).toBe(0)
  const { path } = made.json().detail
  expect(path).toMatch(/^posts\/\d{4}-ete\.md$/)
  expect(site.github.files()[path]).toMatch(
    /^---\ntitle: Été\ndate: \d{4}-\d\d-\d\d\n---\n+Hot\.\n$/,
  )
  const named = await content('write', 'posts/new.md', '--values', values({ title: 'New' }))
  expect(named.code, named.stderr).toBe(0)
  expect(site.github.files()['posts/new.md']).toContain('title: New')
})

it('a path that Hugo takes for the whole folder is refused, with the one to use', async () => {
  const text = CONFIG.replace('path: posts', 'path: content/blog')
  site.github.push({ '.pages.yml': text, 'hugo.toml': '' })
  const write = (path: string) => content('write', path, '--values', values({ title: 'x' }))
  const said = await write('content/blog/index.md')
  expect(said.code).not.toBe(0)
  expect(said.stderr).toContain('content/blog/index_.md')
  expect(site.github.files()).not.toHaveProperty(['content/blog/index.md'])
  expect((await write('content/blog/index_.md')).code).toBe(0)
})

it('--dry-run shows the file and commits nothing', async () => {
  const commits = site.github.commits.size
  const dry = await content('write', 'about.json', '--values', values({ text: 'Hi' }), '--dry-run')
  expect(dry.stdout).toBe('{ "text": "Hi" }')
  expect(site.github.commits.size).toBe(commits)
})

it('what cannot be written is refused, and nothing is committed', async () => {
  const commits = site.github.commits.size
  const some = values({ title: 'x' })
  const refusals: [string[], string][] = [
    [['write', 'ada/bakery', 'posts/bread.md'], 'missing_argument'],
    [['write', 'ada/bakery', '--values', some], 'missing_argument'],
    [['write', 'ada/bakery', 'README.md', '--values', some], 'target_not_found'],
    [['write', 'ada/bakery', 'posts/../x.md', '--values', some], 'target_not_found'],
    [['write', 'ada/bakery', '--collection', 'cakes', '--values', some], 'target_not_found'],
    [['write', 'ada/bakery', 'posts/bread.md', '--values', values([])], 'invalid_argument'],
    [
      ['write', 'ada/bakery', 'posts/bread.md', '--values', values({ titel: 'x' })],
      'unknown_field',
    ],
    [['write', 'ada/bakery', 'posts/bread.md', '--values', values({ author: 'x' })], 'unsupported'],
    [
      ['write', 'ada/bakery', 'posts/bread.md', '--values', values({ title: '' })],
      'invalid_argument',
    ],
    [
      ['write', 'ada/bakery', 'posts/bread.md', '--values', some, '--base', 'a'.repeat(40)],
      'stale',
    ],
    [['read', 'ada/bakery', 'posts/none.md'], 'target_not_found'],
    [['read', 'ada/bakery'], 'missing_argument'],
    [['read', 'bakery', 'x'], 'invalid_argument'],
    [['look', 'ada/bakery'], 'invalid_argument'],
    [['list'], 'missing_argument'],
  ]
  for (const [args, code] of refusals)
    expect((await run(['content', ...args, '--json'], { env })).json().code, args.join(' ')).toBe(
      code,
    )
  const said = await content('write', 'posts/bread.md', '--values', values({ title: '' }))
  expect(said.stderr).toContain('title')
  expect(site.github.commits.size).toBe(commits)
})

it('a field inside a group is changed alone, and what cannot be changed stays at every depth', async () => {
  const config = `i18n: { default: en, locales: [en, fr] }
content:
  - name: page
    type: file
    path: page.json
    i18n: { scheme: fields }
    fields:
      - { name: title, type: string, localized: true }
      - name: seo
        type: object
        fields:
          - { name: label, type: string }
          - { name: id, type: number, readonly: true }
          - { name: more, type: object, fields: [{ name: a, type: string }, { name: b, type: string }] }
      - name: links
        type: object
        list: true
        fields: [{ name: url, type: string }, { name: id, type: number, readonly: true }]
`
  const page = {
    title: { en: 'Bread', fr: 'Pain' },
    seo: { label: 'old', id: 123, more: { a: '1', b: '2' }, own: true },
    links: [
      { url: '/a', id: 1 },
      { url: '/b', id: 2, own: true },
    ],
  }
  site.github.push({ '.pages.yml': config, 'page.json': JSON.stringify(page) })
  const write = async (data: unknown) => {
    const said = await content('write', 'page.json', '--values', values(data), '--json')
    return { code: said.json().code, now: JSON.parse(site.github.files()['page.json']!) }
  }
  const change = { title: { en: 'Rye' }, seo: { label: 'new', more: { a: null } } }
  const now = {
    ...page,
    title: { en: 'Rye', fr: 'Pain' },
    seo: { ...page.seo, label: 'new', more: { b: '2' } },
  }
  expect((await write(change)).now).toEqual(now)
  for (const [data, code] of [
    [{ seo: { id: 5 } }, 'unsupported'],
    [{ seo: { id: null } }, 'unsupported'],
    [{ seo: null }, 'unsupported'],
    [{ seo: { lable: 'x' } }, 'unknown_field'],
    [{ title: { de: 'Brot' } }, 'unknown_field'],
    [{ links: [{ url: '/new' }, now.links[1]] }, 'unsupported'],
    [{ links: [{ url: '/a', id: 9 }, now.links[1]] }, 'unsupported'],
  ] as const)
    expect(await write(data), JSON.stringify(data)).toEqual({ code, now })
  // a list as it was read: one item changed, moved, taken away and added
  const [a, b] = now.links
  for (const links of [[b, { ...a, url: '/c' }], [b], [{ url: '/new' }, b]])
    expect((await write({ links })).now).toEqual({ ...now, links })
})

it('init shows what it found, writes it once, and never over a .pages.yml', async () => {
  const there = await content('init', '--json')
  expect(there.json().code).toBe('output_exists')
  site.github.push({ '.pages.yml': null, '_data/nav.yml': 'home: /\n' })
  const commits = site.github.commits.size
  const dry = await content('init', '--dry-run')
  expect(dry.code, dry.stderr).toBe(0)
  expect(dry.stdout).toContain('path: posts')
  expect((await content('init', '--collection', 'cakes', '--json')).json().code).toBe(
    'target_not_found',
  )
  expect(site.github.commits.size).toBe(commits)

  const made = (await content('init', '--json')).json().detail
  expect(made.found).toMatchObject([
    { name: 'posts', path: 'posts', count: 2, chosen: true },
    { name: 'nav', path: '_data/nav.yml', chosen: false },
  ])
  expect(site.github.files()['.pages.yml']).toBe(made.text)
  const posts = await content('list', '--collection', 'posts')
  expect(posts.stdout.split('\n')).toEqual(['posts/cake.md  Cake', 'posts/bread.md  Bread'])
  expect((await content('init', '--json')).json().code).toBe('output_exists')

  site.github.push({ '.pages.yml': null, 'posts/bread.md': null, '_data/nav.yml': null })
  expect((await content('init', '--json')).json().code).toBe('target_not_found')
})

it('a repository without .pages.yml, and no token, are named', async () => {
  site.github.push({ '.pages.yml': null })
  const none = await content('list', '--json')
  expect(none.json().message).toContain('.pages.yml')
  const token = await run(['content', 'list', 'ada/bakery', '--json'], {
    env: { ...env, GITHUB_TOKEN: '' },
  })
  expect(token.json().message).toContain('GITHUB_TOKEN')
  const wrong = await run(['content', 'list', 'ada/bakery', '--json'], {
    env: { ...env, GITHUB_TOKEN: 'wrong' },
  })
  expect(wrong.json().message).toContain('did not accept')
})
