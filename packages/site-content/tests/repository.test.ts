// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { ContentConflict, openContent } from '../src/repository'
import { fakeContent, GITHUB_TOKEN } from './fake-content'

const CONFIG =
  'content: [{ name: posts, type: collection, path: posts, fields: [{ name: title, type: string }] }]\n'
const post = (title: string) => `---\ntitle: ${title}\n---\nText\n`

async function site(files: Record<string, string>) {
  const { github, asked, answers, fetch } = fakeContent({ '.pages.yml': CONFIG, ...files })
  const content = await openContent({
    repository: 'ada/bakery',
    token: GITHUB_TOKEN,
    fetch,
    wait: async () => {},
  })
  return { github, content, asked, answers }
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
  expect(await content.read('posts/a.md')).toBe(post('A'))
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
  await expect(content.save([{ path: 'posts/new.md', content: 'x' }], 'x')).rejects.toBeInstanceOf(
    ContentConflict,
  )
})
