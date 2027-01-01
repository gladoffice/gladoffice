// SPDX-License-Identifier: Apache-2.0
// docs/spec/publish-site.md, 5 and 7. Cloudflare and GitHub are the core's own fakes; the export runs in the local
// browser, as `convert --to html` does.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ACCOUNT, fakeCloudflare, TOKEN } from '../../cloud-storage/tests/fake-cloudflare'
import { fakeGithub, GITHUB_TOKEN } from '../../cloud-storage/tests/fake-github'
import { fakeContent } from '../../site-content/tests/fake-content'
import { findBrowser } from '../src/formats/diagrams'
import { readGladFile, run, tempDir, writeGladFile } from './helpers'

const browser = !!findBrowser()
const env = {
  ...process.env,
  GLADOFFICE_AUDIT_LOG: 'off',
  // no sign-in of the person who runs the tests
  GLADOFFICE_CONFIG_DIR: tempDir(),
  CLOUDFLARE_API_TOKEN: TOKEN,
  GITHUB_TOKEN,
}
const own = { account: ACCOUNT, name: 'bakery' }
const address = 'https://bakery.bakery.workers.dev'

let cloud: ReturnType<typeof fakeCloudflare>
beforeEach(() => {
  cloud = fakeCloudflare()
  vi.stubGlobal('fetch', cloud.fetch)
})
afterEach(() => vi.unstubAllGlobals())

async function design(kind = 'site', edit?: (doc: any) => void) {
  const file = join(tempDir(), 'Bakery.glad')
  const made = await run(['design', 'create', '--kind', kind, '--blank', '800x600', '--out', file])
  expect(made.code, made.stderr).toBe(0)
  if (edit) {
    const doc = await readGladFile(file)
    edit(doc)
    await writeGladFile(file, doc)
  }
  return file
}
const publish = (file: string, ...more: string[]) =>
  run(['publish', file, '--cloudflare', '--json', ...more], { env })

it.skipIf(!browser)(
  'publish puts the design’s website folder on the web and prints the address',
  async () => {
    const file = await design()
    const done = await run(['publish', file, '--cloudflare', '--name', 'bakery'], { env })
    expect(done.code, done.stderr).toBe(0)
    expect(done.stdout.split('\n')[0]).toBe(address)
    expect(done.stdout + done.stderr).not.toContain(TOKEN)
    expect(cloud.visit('bakery', '/index.html')!.text).toContain('<html')
    expect((await readGladFile(file)).site).toEqual({
      publish: { cloudflare: { ...own, address } },
    })
  },
  120_000,
)

it.skipIf(!browser)(
  'publishing again needs no name and sends only what changed',
  async () => {
    const file = await design()
    const first = (await publish(file, '--name', 'bakery')).json()
    expect(first.detail).toMatchObject({ ...own, address })
    expect(first.detail.uploaded).toBeGreaterThan(0)
    const again = await publish(file)
    expect(again.code, again.stdout).toBe(0)
    expect(again.json().detail).toMatchObject({ ...own, address, uploaded: 0 })
  },
  120_000,
)

it.skipIf(!browser)(
  'a Worker the document did not publish needs --replace',
  async () => {
    await publish(await design(), '--name', 'bakery')
    const other = await design('site', (doc) => (doc.name = 'Other'))
    const refused = await publish(other, '--name', 'bakery')
    expect(refused.code).toBe(2)
    expect(refused.json().code).toBe('output_exists')
    expect((await readGladFile(other)).site).toBeUndefined()
    const done = await publish(other, '--name', 'bakery', '--replace')
    expect(done.code, done.stdout).toBe(0)
  },
  120_000,
)

it.skipIf(!browser)(
  'an article gets its address in the file and keeps it',
  async () => {
    const file = await design('site', (doc) => {
      const page = (id: string, text: string) => ({
        ...doc.pages[0],
        id,
        elements: [
          {
            id: `${id}t`,
            type: 'text',
            text,
            x: 0,
            y: 0,
            width: 400,
            height: 80,
            role: 'title',
          },
        ],
        role: 'article',
        post: { date: '2026-12-31', slug: '' },
      })
      doc.pages.push(page('p1', '面包'), page('p2', 'Cake'))
    })
    const slugs = async () => (await readGladFile(file)).pages.map((page: any) => page.post?.slug)
    expect((await publish(file, '--name', 'bakery')).code).toBe(0)
    expect(await slugs()).toEqual([undefined, '面包', 'cake'])
    expect(cloud.visit('bakery', '/blog/面包/index.html')).toBeTruthy()
    const doc = await readGladFile(file)
    doc.pages.splice(1, 1)
    doc.pages[1].elements[0].text = 'Tart'
    await writeGladFile(file, doc)
    expect((await publish(file)).code).toBe(0)
    expect(await slugs()).toEqual([undefined, 'cake'])
    expect(cloud.visit('bakery', '/blog/cake/index.html')!.text).toContain('Tart')
  },
  120_000,
)

it.skipIf(!browser)(
  'an edit saved while the site is sent stays in the file',
  async () => {
    const file = await design()
    let edited = false
    vi.stubGlobal('fetch', async (...asked: Parameters<typeof fetch>) => {
      if (!edited) {
        edited = true
        const doc = await readGladFile(file)
        doc.name = 'Edited meanwhile'
        await writeGladFile(file, doc)
      }
      return cloud.fetch(...asked)
    })
    const done = await publish(file, '--name', 'bakery')
    expect(done.code, done.stdout).toBe(0)
    expect(await readGladFile(file)).toMatchObject({
      name: 'Edited meanwhile',
      site: { publish: { cloudflare: { ...own, address } } },
    })
  },
  120_000,
)

it('the token comes from the environment only', async () => {
  const file = await design()
  const args = ['publish', file, '--cloudflare', '--name', 'bakery', '--json']
  const none = await run(args, { env: { ...env, CLOUDFLARE_API_TOKEN: '' } })
  expect(none.code).toBe(1)
  expect(none.json().message).toContain('CLOUDFLARE_API_TOKEN')
  expect((await run([...args, '--token', TOKEN], { env })).json().code).toBe('unknown_option')
  expect(cloud.log).toEqual([])
})

it('what cannot be published is refused before the export', async () => {
  const file = await design()
  const refusals: [string[], string][] = [
    [['publish'], 'missing_argument'],
    [['publish', file, '--name', 'bakery'], 'missing_argument'],
    [['publish', file, '--cloudflare'], 'missing_argument'],
    [['publish', file, '--cloudflare', '--name', 'My Bakery'], 'invalid_argument'],
    [['publish', file, '--cloudflare', '--name', 'a', '--account', 'me'], 'invalid_argument'],
    [['publish', await design('app'), '--cloudflare', '--name', 'a'], 'unsupported'],
  ]
  for (const [args, code] of refusals)
    expect((await run([...args, '--json'], { env })).json().code, args.join(' ')).toBe(code)
  expect(cloud.log).toEqual([])
})

const onGithub = (file: string, ...more: string[]) =>
  run(['publish', file, '--github', 'ada/bakery', ...more], { env })

it.skipIf(!browser)(
  'publish --github commits the website and says what connects it to Cloudflare',
  async () => {
    const github = fakeGithub('ada/bakery', { 'README.md': 'Mine' })
    vi.stubGlobal('fetch', github.fetch)
    const file = await design()
    const done = await onGithub(file)
    expect(done.code, done.stderr).toBe(0)
    expect(done.stdout.split('\n')[0]).toBe('https://github.com/ada/bakery')
    expect(done.stdout).toContain('project name bakery, branch main')
    expect(done.stdout + done.stderr).not.toContain(GITHUB_TOKEN)
    expect(github.files()['public/index.html']).toContain('<html')
    const place = { repository: 'ada/bakery', branch: 'main' }
    expect((await readGladFile(file)).site).toEqual({ publish: { github: place } })
    const again = (await onGithub(file, '--json')).json()
    expect(again.detail).toMatchObject({ ...place, uploaded: 0 })

    const other = await design('site', (doc) => Object.assign(doc, { id: 'other', name: 'Other' }))
    const refused = await onGithub(other, '--json')
    expect(refused.json().code).toBe('output_exists')
    expect((await onGithub(other, '--replace')).code).toBe(0)
  },
  240_000,
)

it.skipIf(!browser)(
  'publish --github --astro --actions commits the project and its workflow',
  async () => {
    const github = fakeGithub('ada/bakery', { 'package.json': '{}' })
    vi.stubGlobal('fetch', github.fetch)
    const done = await onGithub(await design(), '--astro', '--actions', '--folder', 'web/')
    expect(done.code, done.stderr).toBe(0)
    expect(done.stdout).toContain('settings/secrets/actions')
    const files = Object.keys(github.files())
    expect(files).toContain('web/src/pages/index.astro')
    expect(files).toContain('.github/workflows/gladoffice-website-web.yml')
  },
  240_000,
)

it.skipIf(!browser)(
  'publish --github --hugo commits the project, whose articles gladoffice content edits',
  async () => {
    const github = fakeGithub('ada/bakery', { 'README.md': '' })
    vi.stubGlobal('fetch', github.fetch)
    const file = await design('site', (doc) => {
      const { id: _, ...page } = structuredClone(doc.pages[0]!)
      const post = { date: '2026-12-30', author: 'Ada', category: 'Bread', tags: ['Rye'] }
      doc.pages.push({ ...page, id: 'post', name: 'Rye', role: 'article', post })
    })
    const done = await onGithub(file, '--hugo')
    expect(done.code, done.stderr).toBe(0)
    expect(done.stdout).toContain('build command hugo')

    const texts = Object.entries(github.files()).filter(([path]) => /\.(md|yml)$/.test(path))
    const site = fakeContent(Object.fromEntries(texts))
    vi.stubGlobal('fetch', site.fetch)
    const content = async (what: string, ...args: string[]) => {
      const answer = await run(['content', what, 'ada/bakery', ...args, '--json'], { env })
      expect(answer.code, answer.stdout + answer.stderr).toBe(0)
      return answer.json().detail
    }
    const { entries } = await content('list', '--collection', 'posts')
    expect(entries).toHaveLength(1)
    const { path } = entries[0]
    const { text, values } = await content('read', path)
    expect(path).toMatch(/^content\/blog\//)
    const given = join(tempDir(), 'values.json')
    const all = {
      ...values,
      title: 'Dark rye',
      excerpt: 'Slow',
      lead: 'Slow bread',
      image: '/assets/rye.webp',
      imageAlt: 'A loaf',
      draft: true,
    }
    writeFileSync(given, JSON.stringify(all))
    await content('write', path, '--values', given)
    expect((await content('read', path)).values).toEqual(all)
    expect(site.github.files()[path]!.split('---')[2]).toBe(text.split('---')[2])
  },
  240_000,
)

it('what cannot go to GitHub is refused before the export', async () => {
  const github = fakeGithub('ada/bakery', {})
  vi.stubGlobal('fetch', github.fetch)
  const file = await design()
  const refusals: [string[], string][] = [
    [['--github', 'bakery'], 'invalid_argument'],
    [['--github', 'ada/bakery', '--cloudflare'], 'missing_argument'],
    [['--github', 'ada/bakery', '--name', 'x'], 'invalid_argument'],
    [['--cloudflare', '--name', 'x', '--astro'], 'invalid_argument'],
    [['--cloudflare', '--name', 'x', '--hugo'], 'invalid_argument'],
    [['--github', 'ada/bakery', '--astro', '--hugo'], 'invalid_argument'],
    [['--github', 'ada/bakery', '--folder', '../x'], 'invalid_argument'],
    [['--github', 'ada/bakery', '--branch', "a'b"], 'invalid_argument'],
  ]
  for (const [args, code] of refusals)
    expect(
      (await run(['publish', file, ...args, '--json'], { env })).json().code,
      args.join(' '),
    ).toBe(code)
  const none = await run(['publish', file, '--github', 'ada/bakery', '--json'], {
    env: { ...env, GITHUB_TOKEN: '' },
  })
  expect(none.json().message).toContain('GITHUB_TOKEN')
  expect(github.log).toEqual([])
})
