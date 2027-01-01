// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { ContentConflict, openContent } from '../src/repository'
import { fakeContent, GITHUB_TOKEN } from './fake-content'

const CONFIG =
  'content: [{ name: posts, type: collection, path: posts, fields: [{ name: title, type: string }] }]\n'
const post = (title: string) => `---\ntitle: ${title}\n---\nText\n`

async function site(files: Record<string, string>) {
  const { github, asked, answers, slowly, fetch } = fakeContent({ '.pages.yml': CONFIG, ...files })
  const content = await openContent({
    repository: 'ada/bakery',
    token: GITHUB_TOKEN,
    fetch,
    wait: async () => {},
  })
  return { github, content, asked, answers, slowly }
}

it('a folder of 500 posts costs ten requests', async () => {
  const files = Object.fromEntries(
    Array.from({ length: 500 }, (_, i) => [`posts/${i}.md`, post(`Post ${i}`)]),
  )
  const { github, content, asked } = await site(files)
  expect((await content.config())!.items).toHaveLength(1)
  let parts = 0
  await content.load(Object.keys(files), () => parts++)
  expect(asked).toEqual([100, 100, 100, 100, 100])
  expect(parts).toBe(5)
  expect(github.log.length + asked.length).toBe(10)
  expect(content.textAt('posts/499.md')).toBe(post('Post 499'))
  // an entry that is opened, and a second look at the list, cost none
  await content.read('posts/7.md')
  await content.load(Object.keys(files))
  expect(github.log.length + asked.length).toBe(10)
})

it('a text GitHub cut is not taken for the file’s', async () => {
  const { content, answers } = await site({ 'posts/a.md': post('A') })
  answers.cut = true
  await content.load(['posts/a.md'])
  expect(content.textAt('posts/a.md')).toBeUndefined()
  expect((await content.read('posts/a.md'))!.text).toBe(post('A'))
})

it('a save is one commit with the entry and its pictures', async () => {
  const { github, content } = await site({ 'posts/a.md': post('A') })
  const commits = github.commits.size
  await content.save(
    [
      { path: 'posts/a.md', base: content.shaOf('posts/a.md'), content: post('B') },
      { path: 'public/p.png', content: new Uint8Array([137, 80, 0, 255]) },
    ],
    'Update posts/a.md',
  )
  expect(github.commits.size).toBe(commits + 1)
  expect(github.files()['posts/a.md']).toBe(post('B'))
  expect(content.textAt('posts/a.md')).toBe(post('B'))
  expect(content.paths()).toContain('public/p.png')
})

it('the builds of a save are followed, by the workflow runs where the token reads no checks', async () => {
  const { github, content } = await site({ 'posts/a.md': post('A') })
  const change = { path: 'posts/a.md', base: content.shaOf('posts/a.md'), content: post('B') }
  const commit = (await content.save([change], 'x'))!
  expect(github.commits.has(commit)).toBe(true)
  // the same once more is no commit
  expect(await content.save([{ ...change, base: undefined }], 'x')).toBeUndefined()

  expect(await content.build(commit)).toEqual({ state: 'none' })
  const run = (status: string, conclusion: string | null) => ({ status, conclusion, html_url: 'p' })
  for (const checks of [false, true]) {
    github.state.checks = checks
    github.state.builds = [run('completed', 'success'), run('in_progress', null)]
    expect(await content.build(commit)).toEqual({ state: 'building' })
    github.state.builds = [run('completed', 'success'), run('completed', 'skipped')]
    expect(await content.build(commit)).toEqual({ state: 'live' })
    // a build that was stopped, or none that ran, brings nothing to the website
    for (const conclusions of [['success', 'cancelled'], ['skipped'], ['neutral', 'skipped']]) {
      github.state.builds = conclusions.map((each) => run('completed', each))
      expect(await content.build(commit)).toEqual({ state: 'failed', page: 'p' })
    }
    github.state.builds = [run('completed', 'failure'), run('queued', null)]
    expect(await content.build(commit)).toEqual({ state: 'failed', page: 'p' })
  }
  github.state.checks = false
  github.fail(/actions/, { status: 403 })
  await expect(content.build(commit)).rejects.toMatchObject({ reason: 'permission' })
})

it('a rename is one commit, and a deleted entry is gone', async () => {
  const { github, content } = await site({ 'posts/a.md': post('A') })
  const base = content.shaOf('posts/a.md')
  await content.save(
    [
      { path: 'posts/a.md', base },
      { path: 'posts/b.md', content: post('A') },
    ],
    'Rename',
  )
  expect(Object.keys(github.files()).sort()).toEqual(['.pages.yml', 'posts/b.md'])
  await content.save([{ path: 'posts/b.md', base }], 'Delete')
  expect(Object.keys(github.files())).toEqual(['.pages.yml'])
})

it('another person’s change of another entry stays, and of the same one stops the save', async () => {
  const { github, content } = await site({ 'posts/a.md': post('A'), 'posts/b.md': post('B') })
  const base = content.shaOf('posts/a.md')
  github.push({ 'posts/b.md': post('Theirs') })
  await content.save([{ path: 'posts/a.md', base, content: post('Mine') }], 'x')
  expect(github.files()).toMatchObject({ 'posts/a.md': post('Mine'), 'posts/b.md': post('Theirs') })

  github.push({ 'posts/a.md': post('Theirs') })
  const mine = { path: 'posts/a.md', base: content.shaOf('posts/a.md'), content: post('Again') }
  const conflict = await content.save([mine], 'x').catch((error: unknown) => error)
  expect(conflict).toBeInstanceOf(ContentConflict)
  expect(conflict).toMatchObject({ path: 'posts/a.md', theirs: post('Theirs') })
  expect(github.files()['posts/a.md']).toBe(post('Theirs'))
  // opened again, it is the version that is there
  expect((await content.read('posts/a.md'))!.text).toBe(post('Theirs'))
  await content.save([{ ...mine, base: (conflict as ContentConflict).sha }], 'x')
  expect(github.files()['posts/a.md']).toBe(post('Again'))
})

it('an entry deleted meanwhile, and a new one whose name was taken, are conflicts too', async () => {
  const { github, content } = await site({ 'posts/a.md': post('A') })
  const base = content.shaOf('posts/a.md')
  github.push({ 'posts/a.md': null, 'posts/new.md': post('Theirs') })
  await expect(
    content.save([{ path: 'posts/a.md', base, content: 'x' }], 'x'),
  ).rejects.toMatchObject({ theirs: undefined })
  expect(content.paths()).not.toContain('posts/a.md')
  await expect(content.save([{ path: 'posts/new.md', content: 'x' }], 'x')).rejects.toBeInstanceOf(
    ContentConflict,
  )
})

it('a rename of an entry another person renamed meanwhile is a conflict, and one sent twice is none', async () => {
  const { github, content } = await site({ 'posts/a.md': post('A') })
  const rename = [
    { path: 'posts/a.md', base: content.shaOf('posts/a.md') },
    { path: 'posts/b.md', content: post('A') },
  ]
  github.push({ 'posts/a.md': null, 'posts/c.md': post('A') })
  await expect(content.save(rename, 'Rename')).rejects.toMatchObject({
    path: 'posts/a.md',
    sha: undefined,
  })
  expect(Object.keys(github.files()).sort()).toEqual(['.pages.yml', 'posts/c.md'])
  // the answer of the first try was lost
  github.push({ 'posts/c.md': null, 'posts/b.md': post('A') })
  const commits = github.commits.size
  expect(await content.save(rename, 'Rename')).toBeUndefined()
  expect(github.commits.size).toBe(commits)
})

it('a repository that took the name of the opened one gets nothing', async () => {
  const { github, content } = await site({ 'posts/a.md': post('A') })
  github.state.id = 8
  const commits = github.commits.size
  const change = { path: 'posts/new.md', content: post('New') }
  await expect(content.save([change], 'Add')).rejects.toMatchObject({ reason: 'repository' })
  await expect(content.refresh()).rejects.toMatchObject({ reason: 'repository' })
  expect(github.commits.size).toBe(commits)
  github.state.id = 7
  await content.save([change], 'Add')
  expect(github.files()).toHaveProperty(['posts/new.md'])
})

it('a slow look at the repository during a save hides no change of another person', async () => {
  const { github, content, slowly } = await site({ 'posts/a.md': post('A') })
  const base = content.shaOf('posts/a.md')
  const old = slowly(() => content.refresh())
  await old.asked
  github.push({ 'posts/a.md': post('Theirs') })
  const digest = crypto.subtle.digest.bind(crypto.subtle)
  const spy = vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => {
    await old.end()
    return digest(...args)
  })
  const picture = { path: 'public/p.png', content: new Uint8Array([0, 1]) }
  const saved = content.save([picture, { path: 'posts/a.md', base, content: post('Mine') }], 'x')
  await expect(saved).rejects.toBeInstanceOf(ContentConflict)
  spy.mockRestore()
  expect(github.files()['posts/a.md']).toBe(post('Theirs'))
})

it('a list that is read again during a save does not forget what was saved', async () => {
  const { content, slowly } = await site({ 'posts/a.md': post('A') })
  const reading = slowly(() => content.refresh())
  await reading.asked
  await content.save([{ path: 'posts/b.md', content: post('B') }], 'Add')
  await reading.end()
  expect(content.textAt('posts/b.md')).toBe(post('B'))
})

it('a file that is no text is not taken for a missing one', async () => {
  const { github, content } = await site({ 'posts/a.md': post('A') })
  const { sha: base } = (await content.read('posts/a.md'))!
  github.push({ 'posts/a.md': 'a\0b' })
  await expect(
    content.save([{ path: 'posts/a.md', base, content: 'x' }], 'x'),
  ).rejects.toMatchObject({ theirs: undefined, sha: expect.stringMatching(/^\w{40}$/) })
  await content.refresh()
  await expect(content.read('posts/a.md')).rejects.toThrow('posts/a.md')
  expect(await content.read('posts/none.md')).toBeUndefined()
})

it('GitHub’s limit in an answer without texts is said', async () => {
  const { content, answers } = await site({ 'posts/a.md': post('A') })
  answers.spent = true
  await expect(content.load(['posts/a.md'])).rejects.toMatchObject({ reason: 'busy' })
})
