// SPDX-License-Identifier: Apache-2.0
// Which files a batch of articles writes, whatever happens before and while it is published
// (docs/spec/site-content.md, 12).
import { forgetGithubToken, keepGithubToken } from '@gladoffice/platform/github-token'
import type { Collection } from '@gladoffice/site-content/config'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryStorage } from '../../../../packages/platform/tests/memory-storage'
import { fakeContent, GITHUB_TOKEN } from '../../../../packages/site-content/tests/fake-content'
import { Adding, type AddedFile } from '../../src/content/add-files.svelte'
import { EntryForm } from '../../src/content/entry.svelte'
import { openSite, type Site } from '../../src/content/site.svelte'

const storage = vi.hoisted(() => ({ value: undefined as unknown }))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform')>()),
  IndexedDbStorage: function () {
    return storage.value
  },
}))
beforeEach(() => {
  storage.value = new MemoryStorage()
  keepGithubToken(GITHUB_TOKEN, false)
})
afterEach(() => {
  forgetGithubToken()
  vi.unstubAllGlobals()
})

const config = (more = '', i18n = '') => `media: { input: public, output: /p }
content:
  - name: posts
    type: collection
    path: posts
    filename: '{primary}.md'
${i18n}    fields:
      - { name: title, type: string, required: true }
      - { name: lang, type: string }
      - { name: draft, type: boolean }
      - { name: note, type: string }
      - { name: image, type: image${more} }
      - { name: body, type: rich-text }
`
const LANGUAGES =
  "    i18n: { locales: [en, it], scheme: files, path: { type: filename, position: suffix, separator: '-', default: omit } }\n"

async function open(files: Record<string, string> = {}, yml = config()) {
  const fake = fakeContent({ '.pages.yml': yml, ...files })
  vi.stubGlobal('fetch', fake.fetch)
  const site = (await openSite({ repository: 'ada/bakery' })) as Site
  const adding = new Adding(site, site.contents[0] as Collection)
  const add = async (...texts: string[]) => {
    await adding.add(texts.map((text, i) => new File([text], `f${i}.md`)))
    return adding.rows.slice(-texts.length)
  }
  const cover = (form: EntryForm, text: string) => {
    const file = new File([text], 'cover.png')
    return site
      .upload(site.config.media[0]!, form, file)
      .then((address) => form.change('image', address))
  }
  return { ...fake, site, adding, add, cover }
}
const shown = (adding: Adding, row: AddedFile) => adding.places().get(row.key)!
const titled = (row: AddedFile, title: string) => row.form!.change('title', title)

it('two pictures of one name stay two, each in its own article', async () => {
  const { adding, add, cover, github } = await open({}, config(', required: true'))
  const rows = await add('# One\n', '# Two\n')
  await cover(rows[0]!.form!, 'first')
  await cover(rows[1]!.form!, 'second')
  expect((await adding.save(true))?.count).toBe(2)
  const files = github.files()
  expect(files).toMatchObject({ 'public/cover.png': 'first', 'public/cover-2.png': 'second' })
  expect(files['posts/one.md']).toContain('image: /p/cover.png')
  expect(files['posts/two.md']).toContain('image: /p/cover-2.png')
})

it('leave to replace ends when the row goes elsewhere, and is not the next one’s', async () => {
  const old = '---\ntitle: News\n---\nOld.\n'
  const { adding, add, github } = await open({ 'posts/news.md': old }, config(', required: true'))
  const image = (text: string) => `---\ntitle: News\n${text}---\nNew.\n`
  const [first, second] = await add(image(''), image('image: https://a.example/b.png\n'))
  adding.replace(second!, 'posts/news.md')
  expect(shown(adding, second!)).toMatchObject({ path: 'posts/news.md', over: true })
  adding.replace(first!, 'posts/news.md')
  adding.lapse()
  expect(shown(adding, first!)).toMatchObject({ path: 'posts/news.md', over: true })
  expect(shown(adding, second!).path).toBe('posts/news-2.md')
  expect(second!.agreed).toBeUndefined()
  // the first lacks a picture and stays; its name is still its own
  await adding.save(true)
  expect(github.files()['posts/news.md']).toBe(old)
  expect(github.files()).toHaveProperty(['posts/news-2.md'])
  expect(adding.rows.map(({ key }) => key)).toEqual([first!.key])
})

it('what is typed while it is published is a draft of the published article', async () => {
  const old = '---\ntitle: Rye\nextra: 1\n---\nOld.\n'
  const { adding, add, site, github, slowly } = await open({ 'posts/rye.md': old })
  const [row, other] = await add('# Rye\n\nDark.\n', '# Oats\n')
  adding.replace(row!, 'posts/rye.md')
  const form = row!.form!
  const { asked, end } = slowly(async () => void (await adding.save(false)))
  await asked
  titled(row!, 'Dark rye')
  // opened meanwhile, it waits for the save
  const opened = new EntryForm(site, adding.collection, '', undefined, other!.key)
  const opening = opened.open()
  await end()
  await opening
  expect(github.files()['posts/rye.md']).toBe('---\ntitle: Rye\nextra: 1\n---\nDark.\n')
  expect(adding.rows).toEqual([])
  expect([...site.drafted]).toEqual(['posts/rye.md'])
  expect(opened.path).toBe('posts/oats.md')
  expect(form.dirty).toBe(true)
  const later = new EntryForm(site, adding.collection, 'posts/rye.md')
  await later.open()
  expect(later.conflict).toBeUndefined()
  await later.save()
  expect(github.files()['posts/rye.md']).toBe('---\ntitle: Dark rye\nextra: 1\n---\nDark.\n')
})

it('a picture whose name somebody took gets another with the next try', async () => {
  const { adding, add, cover, site, github } = await open()
  const [row] = await add('# One\n')
  await cover(row!.form!, 'mine')
  github.push({ 'public/cover.png': 'theirs' })
  expect(await adding.save(true)).toBeUndefined()
  expect((await adding.save(true))?.count).toBe(1)
  const form = new EntryForm(site, adding.collection, 'posts/one.md')
  await form.open()
  await cover(form, 'again')
  github.push({ 'public/cover-3.png': 'theirs too' })
  // one article alone needs no second try
  expect(await form.save()).toBe('posts/one.md')
  const files = github.files()
  expect(files).toMatchObject({
    'public/cover.png': 'theirs',
    'public/cover-2.png': 'mine',
    'public/cover-3.png': 'theirs too',
    'public/cover-3-2.png': 'again',
  })
  expect(files['posts/one.md']).toContain('image: /p/cover-3-2.png')
  expect(form.dirty).toBe(false)
})

it('another language is that of the file’s name and of the article’s own field', async () => {
  const { adding, add, github } = await open({}, config('', LANGUAGES))
  const [row] = await add('---\ntitle: Pane\nlang: it\n---\nx\n')
  expect(shown(adding, row!).path).toBe('posts/pane-it.md')
  adding.speak(row!, 'en')
  expect(shown(adding, row!).path).toBe('posts/pane.md')
  await adding.save(true)
  expect(github.files()['posts/pane.md']).toContain('lang: en')
})

it('no order of steps writes over a file without leave, or loses what was typed', async () => {
  for (let seed = 1; seed <= 40; seed++) {
    let state = seed * 7919
    const dice = (n: number) => (state = (state * 48271) % 2147483647) % n
    const { adding, add, cover, site, github, slowly } = await open(
      { 'posts/news.md': '---\ntitle: News\n---\nn0\n', 'posts/make-it.md': 'm0\n' },
      config('', LANGUAGES),
    )
    const rows = await add('# News\n', '# News\n', '# Make\n')
    /** the last thing typed in each, and its pictures */
    const typed = new Map<string, string>()
    /** the text a row was allowed to replace */
    const leave = new Map<string, string>()
    const name = (row: AddedFile) => rows.findIndex(({ key }) => key === row.key)
    let count = 0
    const edit = async (row: AddedFile) => {
      const note = `note-${name(row)}-${++count}.`
      const form = row.form!
      form.change('note', note)
      typed.set(row.key, note)
      if (dice(2)) titled(row, ['News', 'Make it', 'Make', 'Oats'][dice(4)]!)
      if (!dice(3)) await cover(form, `picture-${name(row)}-${count}`)
    }
    const steps: string[] = []
    for (let i = 0; i < 14; i++) {
      const row = adding.rows[dice(adding.rows.length || 1)]
      if (!row) break
      const step = dice(6)
      steps.push(`${step}:${name(row)}`)
      if (step === 0) await edit(row)
      else if (step === 1) adding.speak(row, ['en', 'it'][dice(2)]!)
      else if (step === 2) {
        const there = dice(4) ? shown(adding, row).there : undefined
        adding.replace(row, there)
        if (there) leave.set(row.key + there, (await site.content.read(there))!.text)
      } else if (step === 3) {
        const all = ['posts/news.md', 'posts/news-2.md', 'posts/make-it.md', 'public/cover.png']
        github.push({ [all[dice(4)]!]: `theirs-${++count}\n` })
      } else {
        adding.lapse()
        const before = github.files()
        const agreed = new Map(
          adding.rows.flatMap((each) => {
            const { over, path } = shown(adding, each)
            return over ? [[path, leave.get(each.key + path)] as const] : []
          }),
        )
        const { asked, end } = slowly(async () => void (await adding.save(!!dice(2))))
        await asked
        if (dice(2)) await edit(row)
        await end()
        for (const [path, text] of Object.entries(before)) {
          const now = github.files()[path]
          if (now !== text)
            expect(agreed.get(path), `${seed} ${steps.join(' ')}: ${path}`).toBe(text)
        }
      }
      adding.lapse()
    }
    await adding.leave()
    const drafts = await site.drafts.all()
    const files = github.files()
    const kept = JSON.stringify([files, drafts.map(({ values }) => values)])
    for (const note of typed.values()) expect(kept, `${seed} ${steps.join(' ')}`).toContain(note)
    for (const [path, text] of Object.entries(files)) {
      const own = /note: note-(\d)/.exec(text)?.[1]
      const image = /image: \/p\/(.*)/.exec(text)?.[1]
      if (own && image)
        expect(files[`public/${image}`], `${seed} ${path}`).toContain(`picture-${own}-`)
    }
  }
})
