// SPDX-License-Identifier: Apache-2.0
// Publishing a website through a GitHub repository (docs/spec/publish-site.md, 7), against an API
// of our own.
import { expect, it } from 'vitest'
import { publishToGithub, type GithubOptions } from '../src/github-site'
import type { PublishError } from '../src/site'
import { fakeGithub, GITHUB_TOKEN } from './fake-github'

const encode = (files: Record<string, string | Uint8Array>) =>
  new Map(
    Object.entries(files).map(([path, data]) => [
      path,
      typeof data === 'string' ? new TextEncoder().encode(data) : data,
    ]),
  )
const picture = (byte: number) => new Uint8Array([0xff, 0xd8, byte, 0])
const PAGES = { 'index.html': '<h1>Bakery – ü</h1>', 'css/site.css': 'h1{}' }
const repository = 'ada/bakery'
const place = { repository, branch: 'main' }

function setup(start?: Record<string, string>) {
  const github = fakeGithub(repository, start)
  const waited: number[] = []
  const publish = (options: Partial<GithubOptions> = {}) =>
    publishToGithub({
      files: encode({ ...PAGES, 'assets/a.jpg': picture(1) }),
      site: { repository },
      document: 'doc-1',
      token: GITHUB_TOKEN,
      fetch: github.fetch,
      wait: async (seconds) => void waited.push(seconds),
      ...options,
    })
  const failure = (options?: Partial<GithubOptions>) =>
    publish(options).then(
      () => undefined,
      (error: PublishError) => {
        expect(error.message).not.toContain(GITHUB_TOKEN)
        return { reason: error.reason, ...(error.detail ? { detail: error.detail } : {}) }
      },
    )
  const posts = (what: string) => github.log.filter((line) => line === `POST /git/${what}`).length
  return { github, waited, publish, failure, posts }
}

it('a site becomes one commit, with the settings Cloudflare builds from', async () => {
  const { github, publish, posts } = setup({ 'README.md': 'Mine', LICENSE: 'MIT' })
  const progress: number[][] = []
  const done = await publish({
    files: encode({ ...PAGES, 'assets/a.jpg': picture(1), 'README.md': 'Notes' }),
    onProgress: (...sent) => progress.push(sent),
  })
  expect(done).toMatchObject({
    site: place,
    address: 'https://github.com/ada/bakery',
    worker: 'bakery',
    files: 3,
    uploaded: 5,
  })
  expect(github.commits.size).toBe(2)
  const files = github.files()
  expect(Object.keys(files).sort()).toEqual([
    '.gladoffice.json',
    'LICENSE',
    'README.md',
    'public/assets/a.jpg',
    'public/css/site.css',
    'public/index.html',
    'wrangler.jsonc',
  ])
  expect(files['public/index.html']).toBe(PAGES['index.html'])
  expect(files['README.md']).toBe('Mine')
  expect(files['wrangler.jsonc']).toContain('"name": "bakery"')
  expect(files['wrangler.jsonc']).toContain('"directory": "./public"')
  // only the picture needs a request of its own
  expect(posts('blobs')).toBe(1)
  expect(progress).toEqual([
    [0, 5],
    [1, 5],
    [5, 5],
  ])
  expect(github.log.join()).not.toContain(GITHUB_TOKEN)
  expect(Object.values(files).join()).not.toContain(GITHUB_TOKEN)
})

it('publishing again sends only what changed, and nothing without a change', async () => {
  const { github, publish, posts } = setup({ 'README.md': 'Mine' })
  await publish()
  const again = await publish()
  expect(again.commit).toBeUndefined()
  expect(again.uploaded).toBe(0)
  expect(github.commits.size).toBe(2)
  const files = encode({ ...PAGES, 'index.html': 'New', 'assets/a.jpg': picture(1) })
  expect(await publish({ files })).toMatchObject({ uploaded: 1 })
  expect(github.files()['public/index.html']).toBe('New')
  expect(posts('blobs')).toBe(1)
})

it('a file that is gone from the site is removed, one of the user stays', async () => {
  const { github, publish } = setup({ 'README.md': 'Mine' })
  await publish()
  github.push({ 'notes.txt': 'Mine too', 'public/css/site.css': null })
  await publish({ files: encode({ 'index.html': 'One page' }) })
  const files = Object.keys(github.files())
  expect(files).toContain('notes.txt')
  expect(files.filter((path) => path.startsWith('public/'))).toEqual(['public/index.html'])
})

it('a repository with other content is left alone, and a folder in it takes the site', async () => {
  const { github, publish, failure } = setup({ 'package.json': '{}', docs: 'a file' })
  expect(await failure()).toEqual({ reason: 'content', detail: 'package.json' })
  expect(await failure({ replace: true })).toMatchObject({ reason: 'content' })
  expect(await failure({ site: { repository, folder: 'docs/site' } })).toEqual({
    reason: 'content',
    detail: 'docs',
  })
  expect(github.commits.size).toBe(1)
  const done = await publish({ site: { repository, folder: 'web/site' } })
  expect(done.worker).toBe('bakery-web-site')
  expect(github.files()).toMatchObject({
    'package.json': '{}',
    'web/site/public/index.html': PAGES['index.html'],
    'web/site/.gladoffice.json': expect.any(String),
  })
})

it('a file of the user is never written over, also beside a published site', async () => {
  const { github, publish, failure } = setup({ 'README.md': 'Mine' })
  await publish()
  github.push({ 'public/about.html': 'Mine' })
  expect(await failure({ files: encode({ ...PAGES, 'about.html': 'New' }) })).toEqual({
    reason: 'content',
    detail: 'public/about.html',
  })
  // git would drop the user's file for a folder of the same name
  github.push({ 'public/blog': 'Mine' })
  expect(await failure({ files: encode({ ...PAGES, 'blog/one.html': 'New' }) })).toEqual({
    reason: 'content',
    detail: 'public/blog',
  })
  // a list that cannot be read claims nothing
  github.push({ '.gladoffice.json': 'broken' })
  expect(await failure()).toMatchObject({ reason: 'content' })
})

it('another document’s site is replaced only when asked', async () => {
  const { github, publish, failure } = setup({ 'README.md': '' })
  await publish()
  const files = encode({ 'index.html': 'Other' })
  const other = { document: 'doc-2', files }
  expect(await failure(other)).toEqual({ reason: 'taken' })
  await publish({ ...other, replace: true })
  expect(github.files()['public/index.html']).toBe('Other')
  expect(await failure()).toEqual({ reason: 'taken' })
})

it('a wrangler.jsonc the user changed or brought is kept', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  await publish()
  github.push({ 'wrangler.jsonc': '{ "name": "mine" }' })
  const files = encode({ 'index.html': 'New' })
  expect((await publish({ files })).worker).toBeUndefined()
  expect(github.files()['wrangler.jsonc']).toBe('{ "name": "mine" }')
  expect((await publish()).worker).toBeUndefined()
  expect(github.files()['wrangler.jsonc']).toBe('{ "name": "mine" }')

  github.push({ 'wrangler.jsonc': null, 'wrangler.toml': 'name = "mine"' })
  await publish({ files })
  expect(Object.keys(github.files())).not.toContain('wrangler.jsonc')
})

it('an Astro project lies at the root, and changing the form leaves nothing behind', async () => {
  const { github, publish } = setup({ 'README.md': 'Mine' })
  await publish()
  const astro = encode({ 'package.json': '{}', 'src/pages/index.astro': 'x', 'README.md': 'Ours' })
  await publish({ files: astro, site: { repository, astro: true } })
  const files = github.files()
  expect(Object.keys(files).sort()).toEqual([
    '.gladoffice.json',
    'README.md',
    'package.json',
    'src/pages/index.astro',
    'wrangler.jsonc',
  ])
  expect(files['README.md']).toBe('Mine')
  expect(files['wrangler.jsonc']).toContain('"directory": "./dist"')
})

/** an Astro project with posts, and a page of the design with a picture of its own */
const project = (posts: Record<string, string>, more: Record<string, string | Uint8Array> = {}) =>
  encode({
    'package.json': '{}',
    'src/content/index.json': '{"title":"Bakery"}',
    'src/pages/index.astro': '<img src="assets/home.jpg">',
    'public/assets/home.jpg': picture(1),
    ...Object.fromEntries(Object.entries(posts).map(([n, t]) => [`${POST}/${n}.md`, t])),
    ...more,
  })
const POST = 'src/content/posts'
const astro = { repository, astro: true as const }

it('an article changed, added or removed in the repository stays so', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  const first = project({ bread: 'Bread', cake: 'Cake', rolls: 'Rolls', pie: 'Pie' })
  expect((await publish({ files: first, site: astro })).kept).toBeUndefined()
  github.push({
    [`${POST}/bread.md`]: 'My bread',
    [`${POST}/cake.md`]: null,
    [`${POST}/mine.md`]: 'Mine',
    [`${POST}/tart.md`]: 'My tart',
    'src/content/index.json': '{"title":"Changed"}',
  })
  // the document has all of them anew, two posts more and one less
  const next = project({ bread: 'B2', cake: 'C2', rolls: 'R2', tart: 'T2', bun: 'Bun' })
  for (let time = 0; time < 2; time++) {
    expect((await publish({ files: next, site: astro })).kept).toBe(3)
    const files = github.files()
    expect(Object.fromEntries(Object.entries(files).filter(([p]) => p.startsWith(POST)))).toEqual({
      [`${POST}/bread.md`]: 'My bread',
      [`${POST}/mine.md`]: 'Mine',
      [`${POST}/tart.md`]: 'My tart',
      [`${POST}/rolls.md`]: 'R2',
      [`${POST}/bun.md`]: 'Bun',
    })
    // the design's own texts are GladOffice's
    expect(files['src/content/index.json']).toBe('{"title":"Bakery"}')
  }
  expect(github.commits.size).toBe(4)

  // put back as GladOffice wrote it, it follows the document again
  github.push({ [`${POST}/bread.md`]: 'Bread' })
  await publish({ files: next, site: astro })
  expect(github.files()[`${POST}/bread.md`]).toBe('B2')
  // a changed article outlives its post, and the HTML form
  github.push({ [`${POST}/bread.md`]: 'My bread' })
  await publish()
  expect(
    Object.keys(github.files())
      .filter((path) => path.startsWith(POST))
      .sort(),
  ).toEqual([`${POST}/bread.md`, `${POST}/mine.md`, `${POST}/tart.md`])
})

it('an article removed in the repository stays away, also after a publish without the blog', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  const all = project({ bread: 'Bread', cake: 'Cake' })
  await publish({ files: all, site: astro })
  github.push({ [`${POST}/bread.md`]: null })
  expect((await publish({ files: project({}), site: astro })).kept).toBeUndefined()
  await publish()
  expect((await publish({ files: all, site: astro })).kept).toBe(1)
  expect(Object.keys(github.files()).filter((path) => path.startsWith(POST))).toEqual([
    `${POST}/cake.md`,
  ])
})

it('an article there that is the document’s own word for word is no obstacle', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  await publish({ files: project({}), site: astro })
  github.push({ [`${POST}/bread.md`]: 'Bread' })
  await publish({ files: project({ bread: 'Bread' }), site: astro })
  // and is GladOffice's from then on
  await publish({ files: project({ bread: 'B2' }), site: astro })
  expect(github.files()[`${POST}/bread.md`]).toBe('B2')
})

it('a list without hashes takes every article that differs as the user’s', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  await publish({ files: project({ bread: 'Bread', cake: 'Cake', old: 'Old' }), site: astro })
  const { articles: _, ...list } = JSON.parse(github.files()['.gladoffice.json']!)
  github.push({ '.gladoffice.json': JSON.stringify(list) })
  const files = project({ bread: 'Bread', cake: 'C2', bun: 'Bun' })
  expect((await publish({ files, site: astro })).kept).toBe(2)
  expect(github.files()).toMatchObject({
    [`${POST}/cake.md`]: 'Cake',
    [`${POST}/old.md`]: 'Old',
    [`${POST}/bun.md`]: 'Bun',
  })
  await publish({ files: project({ bread: 'B2' }), site: astro })
  expect(github.files()[`${POST}/bread.md`]).toBe('B2')
})

it('the articles go along when the website becomes a Hugo project, and back', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  const uses = '![](/assets/oven.jpg)'
  const files = project(
    { bread: 'Bread', cake: 'Cake', pie: 'Pie' },
    { 'public/assets/oven.jpg': picture(7) },
  )
  await publish({ files, site: astro })
  github.push({
    [`${POST}/bread.md`]: `Mine ${uses}`,
    [`${POST}/2026/new.md`]: 'New',
    [`${POST}/pie.md`]: null,
    'public/assets/mine.jpg': 'my picture',
  })
  const before = github.files()
  const made = encode({
    'hugo.toml': '',
    'layouts/page-index.html': '<img src="assets/home.jpg">',
    'static/assets/home.jpg': picture(1),
    'content/_index.md': '',
    'content/blog/bread.md': 'B2',
    'content/blog/cake.md': 'C2',
    'content/blog/pie.md': 'P2',
  })
  const hugo = { repository, hugo: true as const }
  const done = await publish({ files: made, site: hugo })
  expect(done).toMatchObject({ site: { ...place, hugo: true }, kept: 2 })
  const now = github.files()
  expect(Object.keys(now).sort()).toEqual([
    '.gladoffice.json',
    'README.md',
    'content/_index.md',
    'content/blog/2026/new.md',
    'content/blog/bread.md',
    'content/blog/cake.md',
    'hugo.toml',
    'layouts/page-index.html',
    'public/assets/mine.jpg',
    'src/content/posts/2026/new.md',
    'static/assets/home.jpg',
    'static/assets/mine.jpg',
    'static/assets/oven.jpg',
    'wrangler.jsonc',
  ])
  expect(now['content/blog/bread.md']).toBe(`Mine ${uses}`)
  expect(now['content/blog/cake.md']).toBe('C2')
  expect(now['static/assets/mine.jpg']).toBe('my picture')
  expect(now['wrangler.jsonc']).toContain('"directory": "./public"')
  expect((await publish({ files: made, site: hugo })).commit).toBeUndefined()

  // what the user added was copied, so it is still where they put it, and so are the copies
  await publish({ files, site: astro })
  expect(github.files()).toEqual({
    ...before,
    '.gladoffice.json': expect.any(String),
    'content/blog/2026/new.md': 'New',
    'static/assets/mine.jpg': 'my picture',
  })
})

it('a publish in the same form moves nothing, whatever lies in the other form’s folders', async () => {
  const { github, publish } = setup()
  await publish({ files: project({ bread: 'Bread' }), site: astro })
  const mine = { 'static/assets/print.pdf': 'mine', 'content/blog/notes.md': 'mine too' }
  github.push(mine)
  await publish({ files: project({ bread: 'New bread' }), site: astro })
  const files = github.files()
  expect(files).toMatchObject(mine)
  expect(files).not.toHaveProperty(['public/assets/print.pdf'])
  expect(files).not.toHaveProperty([`${POST}/notes.md`])
})

it('an article named index that was removed in the repository stays away in the other form', async () => {
  const { github, publish } = setup()
  await publish({ files: project({ index: 'Index' }), site: astro })
  github.push({ [`${POST}/index.md`]: null })
  const made = encode({ 'hugo.toml': '', 'content/blog/index_.md': 'Index' })
  await publish({ files: made, site: { repository, hugo: true } })
  expect(github.files()).not.toHaveProperty(['content/blog/index_.md'])
})

it('two articles never become one file in the other form', async () => {
  const { github, publish } = setup()
  await publish({ files: project({ index: 'Index', 'post-2': 'Two' }), site: astro })
  github.push({
    [`${POST}/index.md`]: 'My index',
    [`${POST}/index_.md`]: 'Another',
    [`${POST}/2.md`]: 'A third',
  })
  const made = encode({
    'hugo.toml': '',
    'content/blog/index_.md': 'Index',
    'content/blog/post-2.md': 'Two',
  })
  await publish({ files: made, site: { repository, hugo: true } })
  const files = github.files()
  const texts = Object.entries(files).filter(([path]) => path.startsWith('content/'))
  expect(Object.fromEntries(texts)).toEqual({
    'content/blog/index_.md': 'My index',
    'content/blog/index_-2.md': 'Another',
    'content/blog/post-2.md': 'Two',
    'content/blog/post-2-2.md': 'A third',
  })
  expect(files[`${POST}/index_.md`]).toBe('Another')
})

it('the workflow builds Hugo from its own release, whose checksum it knows', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  await publish({
    files: encode({ 'hugo.toml': '' }),
    site: { repository, hugo: true, actions: true },
  })
  const workflow = github.files()['.github/workflows/gladoffice-website.yml']!
  expect(workflow).toMatch(
    /https:\/\/github\.com\/gohugoio\/hugo\/releases\/download\/v[\d.]+\/hugo_[\d.]+_linux-amd64\.tar\.gz\n/,
  )
  expect(workflow).toMatch(/echo '[0-9a-f]{64} {2}hugo_\S+' \| sha256sum --check\n/)
  expect(workflow).toContain('- run: hugo\n')
  expect(workflow).not.toContain('npm install')
  expect(
    [...workflow.matchAll(/uses: (\S+?)\/\S+@(\S+)/g)].every(
      ([, by, at]) => by === 'actions' && at!.length === 40,
    ),
  ).toBe(true)
})

it('a picture an article of the repository uses stays as it is there', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  const pictures = (...names: string[]) =>
    Object.fromEntries(names.map((name, at) => [`public/assets/${name}.jpg`, picture(at + 10)]))
  const uses = (name: string) => `![](/assets/${name}.jpg)`
  await publish({
    files: project(
      { bread: uses('bread'), cake: uses('cake'), rolls: uses('rolls') },
      pictures('bread', 'cake', 'rolls', 'spare', 'hall'),
    ),
    site: astro,
  })
  github.push({
    [`${POST}/bread.md`]: `Mine ${uses('bread')}`,
    [`${POST}/cake.md`]: 'No picture',
    [`${POST}/new.md`]: uses('hall'),
    'public/assets/cake.jpg': null,
    'public/assets/rolls.jpg': 'my rolls',
    'public/assets/home.jpg': 'my home',
    'public/assets/mine.jpg': 'mine',
  })
  // the document no longer has the pictures of bread, spare and hall
  const files = project(
    { bread: 'B2', cake: uses('cake'), rolls: uses('rolls') },
    pictures('new', 'cake', 'rolls'),
  )
  const shown = () =>
    Object.keys(github.files())
      .flatMap((path) => /^public\/assets\/(\w+)/.exec(path)?.[1] ?? [])
      .sort()
  for (let time = 0; time < 2; time++) {
    expect((await publish({ files, site: astro })).kept).toBe(2)
    expect(shown()).toEqual(['bread', 'hall', 'home', 'mine', 'new', 'rolls'])
    expect(github.files()['public/assets/rolls.jpg']).toBe('my rolls')
    // the design's own picture is GladOffice's
    expect(github.files()['public/assets/home.jpg']).not.toBe('my home')
  }
  // no article uses it any more
  github.push({ [`${POST}/new.md`]: null })
  await publish({ files, site: astro })
  expect(shown()).toEqual(['bread', 'home', 'mine', 'new', 'rolls'])
})

const CMS =
  'media:\n  input: public/assets\ncontent:\n  - name: posts\n    path: src/content/posts\n'

it('.pages.yml lies at the root of the repository with the paths of the site’s folder', async () => {
  const { github, publish } = setup({ 'package.json': '{}' })
  const files = project({}, { '.pages.yml': CMS })
  await publish({ files, site: { ...astro, folder: 'web/site' } })
  expect(github.files()['.pages.yml']).toBe(
    'media:\n  input: web/site/public/assets\ncontent:\n  - name: posts\n    path: web/site/src/content/posts\n',
  )
  expect(github.files()['web/site/.pages.yml']).toBeUndefined()
  // it goes with what it describes
  await publish({ site: { repository, folder: 'web/site' } })
  expect(github.files()['.pages.yml']).toBeUndefined()
})

it('a .pages.yml the user changed, removed or brought is kept', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  const with_ = (cms: string) => ({ files: project({}, { '.pages.yml': cms }), site: astro })
  await publish(with_(CMS))
  await publish(with_('two'))
  expect(github.files()['.pages.yml']).toBe('two')
  github.push({ '.pages.yml': 'mine' })
  await publish(with_(CMS))
  await publish(with_('three'))
  expect(github.files()['.pages.yml']).toBe('mine')
  github.push({ '.pages.yml': null })
  await publish(with_(CMS))
  await publish(with_('three'))
  expect(github.files()['.pages.yml']).toBeUndefined()

  github.push({ '.pages.yml': 'brought' })
  await publish({ ...with_(CMS), site: { ...astro, folder: 'web' } })
  await publish({ site: { repository, folder: 'web' } })
  expect(github.files()['.pages.yml']).toBe('brought')
})

it('the GitHub Actions workflow deploys with the repository’s secrets and pinned actions', async () => {
  const { github, publish, failure } = setup({ 'README.md': '' })
  const actions = { repository, actions: true as const }
  github.state.workflows = false
  expect(await failure({ site: actions })).toEqual({ reason: 'permission' })
  github.state.workflows = true
  await publish({ site: actions })
  const path = '.github/workflows/gladoffice-website.yml'
  const html = github.files()[path]!
  expect(html).toContain("branches: ['main']")
  expect(html).toContain('${{ secrets.CLOUDFLARE_API_TOKEN }}')
  expect(html).toContain('${{ secrets.CLOUDFLARE_ACCOUNT_ID }}')
  expect(html).not.toContain('npm run build')
  for (const [, used] of html.matchAll(/uses: (.+)/g)) expect(used).toMatch(/@[0-9a-f]{40} # v/)

  const files = encode({ 'package.json': '{}' })
  await publish({ files, site: { ...actions, astro: true } })
  expect(github.files()[path]).toContain('npm run build')
  await publish({ files, site: { repository, astro: true } })
  expect(github.files()[path]).toBeUndefined()

  await publish({ files, site: { ...actions, astro: true, folder: 'web' } })
  const inside = github.files()['.github/workflows/gladoffice-website-web.yml']!
  expect(inside).toContain("paths: ['web/**'")
  expect(inside).toContain("working-directory: './web'")
})

it('an empty repository gets its first commit', async () => {
  const { github, publish, failure } = setup()
  expect(await failure({ site: { repository, branch: 'other' } })).toEqual({ reason: 'branch' })
  expect(github.log.some((line) => line.startsWith('PUT'))).toBe(false)
  await publish()
  expect(github.files()['public/index.html']).toBe(PAGES['index.html'])
})

it('a new branch GitHub does not show at once is asked for again, a few times', async () => {
  const slow = (times: number) => {
    const all = setup()
    const late = (async (input: string, init?: RequestInit) => {
      const answer = await all.github.fetch(input, init)
      if (init?.method === 'PUT') all.github.fail(/^GET \/git\/ref\//, { status: 404 }, times)
      return answer
    }) as typeof fetch
    return { ...all, late }
  }
  const first = slow(3)
  await first.publish({ fetch: first.late })
  expect(first.waited).toEqual([1, 2, 4])
  expect(first.github.files()['public/index.html']).toBe(PAGES['index.html'])
  const never = slow(4)
  expect(await never.failure({ fetch: never.late })).toEqual({ reason: 'busy' })
  expect(never.waited).toEqual([1, 2, 4])
})

it('folders whose names differ in a hyphen have workflows and Workers of their own', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  const workers: unknown[] = []
  for (const folder of ['a/b', 'a-b', 'a-/b', 'a--b'])
    workers.push((await publish({ site: { repository, folder, actions: true } })).worker)
  expect(workers).toEqual(['bakery-a-b', 'bakery-a--b', 'bakery-a---b', 'bakery-a----b'])
  expect(github.files()['a-b/wrangler.jsonc']).toContain('"name": "bakery-a--b"')
  const names = Object.keys(github.files()).filter((path) => path.startsWith('.github/'))
  expect(names.map((path) => path.slice('.github/workflows/gladoffice-website-'.length))).toEqual([
    'a-b.yml',
    'a--b.yml',
    'a---b.yml',
    'a----b.yml',
  ])
})

it('a branch that moved is read again once, and never forced', async () => {
  const { github, waited, publish, failure, posts } = setup({ 'README.md': '' })
  const real = github.fetch
  await publish()
  let moves = 1
  const moving = (async (input: string, init?: RequestInit) => {
    if (init?.method === 'PATCH' && moves-- > 0) github.push({ 'notes.txt': `${moves}` })
    return real(input, init)
  }) as typeof fetch
  const files = encode({ ...PAGES, 'assets/a.jpg': picture(2) })
  await publish({ fetch: moving, files })
  expect(github.files()['notes.txt']).toBe('0')
  expect((await publish({ files })).commit).toBeUndefined()
  expect(posts('blobs')).toBe(2)
  moves = 2
  expect(await failure({ fetch: moving, files: encode({ 'index.html': 'x' }) })).toEqual({
    reason: 'busy',
  })
  expect(waited).toEqual([])
})

it('a renamed repository is found under its new name', async () => {
  const { github, publish } = setup({ 'README.md': '' })
  github.state.full_name = 'ada/bread'
  expect(await publish()).toMatchObject({
    site: { repository: 'ada/bread', branch: 'main' },
    address: 'https://github.com/ada/bread',
  })
})

it('each refusal has its reason, and nothing is changed', async () => {
  const { github, failure } = setup({ 'README.md': '' })
  const refused = (match: RegExp, status: number, message?: string) => {
    github.fail(match, { status, ...(message ? { message } : {}) })
    return failure()
  }
  expect(await failure({ token: 'wrong' })).toEqual({ reason: 'token' })
  // a slip while pasting is no lost connection
  expect(await failure({ token: 'two\nlines' })).toEqual({ reason: 'token' })
  expect(await failure({ site: { repository: 'ada/none' } })).toEqual({ reason: 'repository' })
  expect(await failure({ site: { repository, branch: 'none' } })).toEqual({ reason: 'branch' })
  const denied = 'Resource not accessible by personal access token'
  expect(await refused(/blobs$/, 403, denied)).toEqual({ reason: 'permission' })
  // no permission of the token's would help: GitHub's own words say what does
  for (const detail of [
    'Repository was archived so is read-only.',
    "`ada` forbids access via a fine-grained personal access tokens if the token's lifetime is greater than 366 days.",
    'Resource protected by organization SAML enforcement. You must grant your Personal Access token access to this organization.',
    'Although you appear to have the correct authorization credentials, the `ada` organization has an IP allow list enabled.',
  ])
    expect(await refused(/blobs$/, 403, detail)).toEqual({ reason: 'refused', detail })
  expect(await refused(/^PATCH/, 422, 'Repository rule violations found')).toEqual({
    reason: 'protected',
  })
  expect(await refused(/^PATCH/, 403, 'Protected branch update failed')).toEqual({
    reason: 'protected',
  })
  expect(await refused(/trees$/, 422, 'Their words')).toEqual({
    reason: 'refused',
    detail: 'Their words',
  })
  github.fail(/trees$/, 'cut')
  expect(await failure()).toEqual({ reason: 'offline' })
  expect(Object.keys(github.files())).toEqual(['README.md'])
})

it('what cannot be published is refused before any request', async () => {
  const { github, failure } = setup({})
  const large = new Uint8Array((100 << 20) + 1)
  expect(await failure({ files: new Map([['index.html', large]]) })).toEqual({
    reason: 'too-large',
    detail: 'index.html',
  })
  expect(await failure({ files: new Map() })).toEqual({ reason: 'empty' })
  for (const [site, reason] of [
    [{ repository: 'bakery' }, 'name'],
    [{ repository: 'ada/../x' }, 'name'],
    [{ repository, branch: "a'b" }, 'branch'],
    [{ repository, folder: '../x' }, 'folder'],
    [{ repository, folder: '.git' }, 'folder'],
  ] as const)
    expect(await failure({ site })).toEqual({ reason })
  expect(github.log).toEqual([])
})

it('a limit of GitHub is waited for when it is short', async () => {
  const { github, waited, publish, failure } = setup({ 'README.md': '' })
  const limit = 'You have exceeded a secondary rate limit.'
  github.fail(/blobs$/, { status: 403, message: limit, headers: { 'retry-after': '30' } })
  github.fail(/trees$/, { status: 502 })
  await publish()
  expect(waited).toEqual([30, 1])

  const reset = String(Math.round(Date.now() / 1000) + 3000)
  const spent = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }
  github.fail(/^GET $/, { status: 403, message: 'API rate limit exceeded', headers: spent })
  expect(await failure()).toEqual({ reason: 'busy' })
  expect(waited).toHaveLength(2)
})

it('Cancel stops the requests, and what was sent is not sent again', async () => {
  const { github, publish, failure, posts } = setup({ 'README.md': '' })
  const sent = new Set<string>()
  const stop = new AbortController()
  const files = encode({ ...PAGES, 'a.jpg': picture(1), 'b.jpg': picture(2) })
  const cut = { sent, files, signal: stop.signal, onProgress: (n: number) => n && stop.abort() }
  expect(await failure(cut)).toEqual({ reason: 'cancelled' })
  expect(posts('blobs')).toBe(1)
  expect(github.commits.size).toBe(1)
  await publish({ sent, files })
  expect(posts('blobs')).toBe(2)

  // a pause ends with it too
  github.fail(/^GET $/, { status: 503 })
  const later = new AbortController()
  const never = () => (later.abort(), new Promise<void>(() => {}))
  expect(await failure({ signal: later.signal, wait: never })).toEqual({ reason: 'cancelled' })
})

it('many files go slower than GitHub’s limit', async () => {
  const { waited, publish } = setup({ 'README.md': '' })
  const many = Array.from({ length: 61 }, (_, at) => [`${at}.jpg`, picture(at)] as const)
  await publish({ files: encode({ ...PAGES, ...Object.fromEntries(many) }) })
  expect(waited).toEqual(Array(61).fill(0.8))
})
