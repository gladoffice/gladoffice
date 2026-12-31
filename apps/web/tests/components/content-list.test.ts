// SPDX-License-Identifier: Apache-2.0
// The content of a website: opening it and its list (docs/spec/site-content.md, 1, A and B).
import { afterEach, expect, it, vi } from 'vitest'
import { dialogs } from '../../src/lib/dialogs.svelte'
import { addressOf, viewIn } from '../../src/content/site.svelte'
import { find, GITHUB_TOKEN, harness, POSTS, signIn, type } from './content-harness.svelte'

let site: ReturnType<typeof harness> | undefined
afterEach(async () => {
  await site?.stop()
  site = undefined
})
const titles = () =>
  [...document.querySelectorAll('[data-content-list] tbody th a')].map((each) => each.textContent)
const action = async (row: number, label: string) => {
  document.querySelectorAll<HTMLButtonElement>('[aria-haspopup="menu"]')[row]!.click()
  await find('[role="menu"]')
  ;[...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    .find((each) => each.textContent === label)!
    .click()
}

it('the address says the website, the collection and the entry', () => {
  const view = { repository: 'ada/bakery', branch: 'a&b', at: 'posts', entry: 'posts/ä b.md' }
  expect(viewIn(addressOf(view).split('?')[1]!)).toMatchObject(view)
  expect(viewIn('repository=https://github.com/ada/bakery')).toMatchObject({
    repository: 'ada/bakery',
  })
})

it('a website opens with its repository and a token, and lists its entries', async () => {
  site = harness()
  await find('[data-content-open]')
  type(await find('[data-content-repository]'), 'nonsense')
  await signIn()
  expect((await find('[data-content-failure]')).textContent).toContain('owner/name')
  type(await find('[data-content-repository]'), 'https://github.com/ada/bakery')
  await signIn()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  expect(location.hash).toContain('repository=ada%2Fbakery')
  expect(location.href).not.toContain(GITHUB_TOKEN)
  expect(localStorage.length).toBe(0)
  expect(document.querySelector('tbody')!.textContent).toContain('Draft')
  expect([...document.querySelectorAll('nav a')].map((a) => a.textContent)).toEqual([
    'Posts',
    'About',
    'media',
    'Open another website',
    'Back to Home',
  ])

  const [title] = document.querySelectorAll<HTMLButtonElement>('thead button')
  title!.click()
  await vi.waitFor(() => expect(titles()).toEqual(['One', 'Two']))
  expect(title!.closest('th')!.getAttribute('aria-sort')).toBe('ascending')
  type(await find('input[type="search"]'), 'tw')
  expect(titles()).toEqual(['Two'])
  type(await find('input[type="search"]'), 'none')
  expect(document.body.textContent).toContain('Nothing found.')
})

it('a wrong token is said', async () => {
  site = harness()
  site.go('#/content?repository=ada/bakery')
  type(await find('[data-publish-token]'), 'wrong')
  document.querySelector<HTMLButtonElement>('[data-content-open] button')!.click()
  expect((await find('[data-content-failure]')).textContent).toContain('did not accept')
})

it('a website without .pages.yml shows what was found, and the choice is one commit', async () => {
  const { '.pages.yml': _, 'about.json': about, ...posts } = POSTS
  site = harness({
    ...posts,
    '_data/about.json': about!,
    'notes/a.md': '---\ntitle: A\n---\n',
    'notes/b.md': '---\ntitle: B\n---\n',
  })
  site.go('#/content?repository=ada/bakery')
  await signIn()
  const found = await find('[data-content-found]')
  expect(found.querySelector('h1')!.textContent).toBe('We found these articles')
  const boxes = [...found.querySelectorAll<HTMLInputElement>('[type="checkbox"]')]
  expect(
    boxes.map((box) => [box.ariaLabel ?? box.getAttribute('aria-label'), box.checked]),
  ).toEqual([
    ['Posts', true],
    ['Notes', true],
    ['About', false],
  ])
  expect(found.textContent).toContain('2 articles')
  expect(found.querySelector('details')!.textContent).toContain('title: string')
  const commits = site.github.commits.size
  boxes[1]!.click()
  type(await find('[data-content-found-item="posts"] [type="text"]'), 'Diary')
  ;(await find('[data-content-use]')).click()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  expect(site.github.commits.size).toBe(commits + 1)
  const file = site.github.files()['.pages.yml']!
  expect(file).toContain('label: Diary')
  expect(file).not.toContain('path: notes')
  expect(document.querySelector('nav [aria-current]')!.textContent).toBe('Diary')
})

it('a .pages.yml another person made meanwhile is opened, not written over', async () => {
  const { '.pages.yml': config, ...rest } = POSTS
  site = harness(rest)
  site.go('#/content?repository=ada/bakery')
  await signIn()
  const button = await find('[data-content-use]')
  site.github.push({ '.pages.yml': config! })
  button.click()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  expect(site.github.files()['.pages.yml']).toBe(config)
})

it('a website without articles says what is looked for', async () => {
  site = harness({ 'a.md': 'A' })
  site.go('#/content?repository=ada/bakery')
  await signIn()
  const found = await find('[data-content-found]')
  expect(found.textContent).toContain('No articles were found.')
  expect(found.textContent).toContain('Markdown')
  expect(found.querySelector('button')).toBeNull()
})

it('a repository that was renamed on GitHub opens once', async () => {
  site = harness()
  site.github.state.full_name = 'ada/bread'
  site.go('#/content?repository=ada/bakery')
  await signIn()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  const asked = site.github.log.length
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(site.github.log.length).toBe(asked)
  expect(document.querySelector('nav .place')!.textContent).toBe('ada/bread')
})

it('a list is read again when it opens', async () => {
  site = harness()
  site.go('#/content?repository=ada/bakery&at=posts')
  await signIn()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  site.github.push({ 'posts/2026-03-03-three.md': '---\ntitle: Three\ndate: 2026-03-03\n---\n' })
  site.go('#/content?repository=ada/bakery&at=media:0')
  await find('[data-content-media]')
  site.go('#/content?repository=ada/bakery&at=posts')
  await vi.waitFor(() => expect(titles()).toEqual(['Three', 'Two', 'One']))
})

it('a website whose first content is a single file shows it', async () => {
  site = harness({
    '.pages.yml':
      'content: [{ name: about, type: file, path: about.json, fields: [{ name: motto, type: text }] }]\n',
    'about.json': '{ "motto": "Fresh" }',
  })
  site.go('#/content?repository=ada/bakery')
  await signIn()
  expect((await find<HTMLTextAreaElement>('[data-at="motto"] textarea')).value).toBe('Fresh')
})

it('an entry is deleted after a question, and renamed with its text', async () => {
  site = harness()
  site.go('#/content?repository=ada/bakery')
  await signIn()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  await action(0, 'Delete…')
  expect(dialogs.confirm!.message).toContain('Two')
  dialogs.confirm!.answer(true)
  await vi.waitFor(() => expect(titles()).toEqual(['One']))
  expect(site.github.files()).not.toHaveProperty(['posts/2026-02-02-two.md'])

  await action(0, 'Rename…')
  dialogs.confirm!.field!.value = 'First Post'
  dialogs.confirm!.answer(true)
  await vi.waitFor(() =>
    expect(site!.github.files()).toHaveProperty(
      ['posts/first-post.md'],
      POSTS['posts/2026-01-01-one.md'],
    ),
  )
  expect(site.github.files()).not.toHaveProperty(['posts/2026-01-01-one.md'])
})
