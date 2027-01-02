// SPDX-License-Identifier: Apache-2.0
// docs/spec/site-content.md, 12: `content add`. GitHub is the core's own fake.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fakeContent, GITHUB_TOKEN } from '../../site-content/tests/fake-content'
import { run, tempDir } from './helpers'

const CONFIG = `media: { input: public, output: '' }
content:
  - name: posts
    type: collection
    path: posts
    filename: '{primary}.md'
    fields:
      - { name: title, type: string, required: true }
      - { name: date, type: date }
      - { name: draft, type: boolean }
      - { name: tag, type: string, required: true }
      - { name: body, type: rich-text }
  - { name: about, type: file, path: about.json, format: json, fields: [{ name: text, type: string }] }
`
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const fixture = (name: string) => join(__dirname, '../../../fixtures/docs', name)

let site: ReturnType<typeof fakeContent>
let dir: string
beforeEach(() => {
  site = fakeContent({
    '.pages.yml': CONFIG,
    'posts/bread.md': '---\ntitle: Bread\ndate: 2020-01-02\ntag: old\n---\n\nOld.\n',
  })
  vi.stubGlobal('fetch', site.fetch)
  dir = tempDir()
  file('tag.json', '{ "tag": "news" }')
  file('loaf.png', PNG)
  file('bread.md', '# Bread\n\nWarm ![A loaf](loaf.png).\n\n# Flour\n')
})
afterEach(() => vi.unstubAllGlobals())

function file(name: string, content: string | Buffer) {
  writeFileSync(join(dir, name), content)
  return join(dir, name)
}
const env = {
  ...process.env,
  GLADOFFICE_AUDIT_LOG: 'off',
  GLADOFFICE_CONFIG_DIR: tempDir(),
  GITHUB_TOKEN,
}
const add = (...args: string[]) => run(['content', 'add', 'ada/bakery', ...args], { env })
const tagged = () => ['--values', join(dir, 'tag.json')]

it('content add makes drafts of Word and Markdown files with their pictures, in one commit', async () => {
  const commits = site.github.commits.size
  const made = await add(
    join(dir, 'bread.md'),
    fixture('06-images-inline.docx'),
    fixture('12-footnotes-endnotes.docx'),
    ...tagged(),
    '--json',
  )
  expect(made.code, made.stdout).toBe(0)
  const { added, skipped } = made.json().detail
  expect(skipped).toEqual([])
  expect(added).toHaveLength(3)
  expect(site.github.commits.size).toBe(commits + 1)
  const files = site.github.files()
  // the one that is there stays
  expect(files['posts/bread.md']).toContain('Old.')
  expect(files['posts/bread-2.md']).toMatch(
    /^---\ntitle: Bread\ndate: \d{4}-\d\d-\d\d\ndraft: true\ntag: news\n---\n\nWarm !\[A loaf\]\(\/bread-1\.png\)\.\n\n## Flour\n$/,
  )
  expect(files).toHaveProperty(['public/bread-1.png'])
  const [, pictures, notes] = added
  expect(pictures.pictures.length).toBeGreaterThan(0)
  for (const path of pictures.pictures) expect(files).toHaveProperty([path])
  expect(files[pictures.path]).not.toContain('data:')
  expect(files[notes.path]).toMatch(/\[\^1\][^]*\n\[\^1\]: /)
})

it('--replace keeps the date and the state of the entry, --publish saves no draft', async () => {
  const made = await add(join(dir, 'bread.md'), '--replace', '--json')
  expect(made.code, made.stdout).toBe(0)
  expect(made.json().detail.added).toMatchObject([{ path: 'posts/bread.md', replaced: true }])
  const text = site.github.files()['posts/bread.md']!
  expect(text).toMatch(/^---\ntitle: Bread\ndate: 2020-01-02\ntag: old\n---\n\nWarm /)

  const published = await add(join(dir, 'bread.md'), '--publish', ...tagged())
  expect(published.code, published.stderr).toBe(0)
  expect(site.github.files()['posts/bread-2.md']).toContain('draft: false')
})

it('--values changes one field of a group in an entry that is replaced, and not what is read-only', async () => {
  const group =
    '      - { name: seo, type: object, fields: [{ name: label, type: string }, { name: id, type: number, readonly: true }] }\n'
  const old = '---\ntitle: Bread\ntag: old\nseo:\n  label: old\n  id: 123\n---\n\nOld.\n'
  site.github.push({
    '.pages.yml': CONFIG.replace('      - { name: body', `${group}      - { name: body`),
    'posts/bread.md': old,
  })
  const replace = (seo: unknown) => {
    const values = file('seo.json', JSON.stringify({ seo }))
    return add(join(dir, 'bread.md'), '--replace', '--values', values, '--json')
  }
  expect((await replace({ id: 5 })).json().code).toBe('unsupported')
  expect((await replace(null)).json().code).toBe('unsupported')
  expect(site.github.files()['posts/bread.md']).toBe(old)
  const made = await replace({ label: 'new' })
  expect(made.code, made.stdout).toBe(0)
  expect(site.github.files()['posts/bread.md']).toContain('seo:\n  label: new\n  id: 123\n')
})

it('--replace takes no word of a title for a language, and keeps what is inside a group', async () => {
  const group =
    '      - { name: seo, type: object, fields: [{ name: social, type: object, fields: [{ name: title, type: string }, { name: image, type: string }] }] }\n'
  const make =
    '---\ntitle: Make\ntag: old\nseo:\n  social:\n    title: Old\n    image: /a.png\n---\n\nOld.\n'
  site.github.push({
    '.pages.yml': CONFIG.replace('      - { name: body', `${group}      - { name: body`).replace(
      "    filename: '{primary}.md'\n",
      "    filename: '{primary}.md'\n    i18n: { locales: [en, it], scheme: files, path: { type: filename, position: suffix, separator: '-', default: omit } }\n",
    ),
    'posts/make.md': make,
  })
  const it = await add(file('it.md', '# Make It\n\nNew.\n'), '--replace', ...tagged(), '--json')
  expect(it.code, it.stdout).toBe(0)
  expect(site.github.files()['posts/make.md']).toBe(make)
  expect(it.json().detail.added[0].path).toBe('posts/make-it-2.md')
  const page = file('make.md', '---\ntitle: Make\nseo:\n  social:\n    title: New\n---\nNew.\n')
  const made = await add(page, '--replace', '--json')
  expect(made.code, made.stdout).toBe(0)
  expect(site.github.files()['posts/make.md']).toContain('    title: New\n    image: /a.png\n')
})

it('a picture that --values takes out of the text is not committed', async () => {
  const values = file('none.json', '{ "tag": "news", "body": "Warm." }')
  const made = await add(join(dir, 'bread.md'), '--values', values, '--json')
  expect(made.code, made.stdout).toBe(0)
  expect(made.json().detail.added[0].pictures).toEqual([])
  expect(site.github.files()).not.toHaveProperty(['public/bread-1.png'])
})

it('a dry run says what would be written, and a file that fails does not stop the others', async () => {
  const commits = site.github.commits.size
  const broken = file('broken.docx', 'no zip')
  const page = file('page.html', '<title>Rye</title><h1>Rye</h1><p>A <b>dark</b> bread.</p>')
  const dry = await add(broken, page, file('a.pdf', ''), ...tagged(), '--dry-run', '--json')
  expect(dry.code, dry.stdout).toBe(0)
  const { added, skipped } = dry.json().detail
  expect(added).toMatchObject([{ path: 'posts/rye.md', title: 'Rye' }])
  expect(added[0].text).toContain('\nA **dark** bread.\n')
  expect(skipped.map((each: { file: string }) => each.file)).toEqual([broken, join(dir, 'a.pdf')])

  // a required field that is empty is said, and nothing is written
  const asked = await add(page, join(dir, 'bread.md'))
  expect(asked.code).not.toBe(0)
  expect(asked.stderr).toContain('tag is required')
  expect((await add('--json')).json().code).toBe('missing_argument')
  expect(site.github.commits.size).toBe(commits)
})
