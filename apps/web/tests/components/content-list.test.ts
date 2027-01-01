// SPDX-License-Identifier: Apache-2.0
// The content of a website: opening it and its list (docs/spec/site-content.md, 1, A and B).
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fakeElectron, removeFakeElectron } from '../../../../packages/platform/tests/fake-electron'
import { MemoryStorage } from '../../../../packages/platform/tests/memory-storage'
import { dialogs } from '../../src/lib/dialogs.svelte'
import { notices } from '../../src/lib/notices.svelte'
import { addressOf, mentions, viewIn } from '../../src/content/site.svelte'
import { find, GITHUB_TOKEN, harness, POSTS, signIn, type } from './content-harness.svelte'

const storage = vi.hoisted(() => ({ value: undefined as unknown }))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform')>()),
  IndexedDbStorage: function () {
    return storage.value
  },
}))
beforeEach(() => {
  storage.value = new MemoryStorage()
})
let site: ReturnType<typeof harness> | undefined
afterEach(async () => {
  await site?.stop()
  site = undefined
})
const LIST = '#/content?repository=ada/bakery&at=posts'
const rows = () => [...document.querySelectorAll<HTMLAnchorElement>('[data-content-row]')]
const titles = () => rows().map((each) => each.textContent)
const states = () =>
  [...document.querySelectorAll('[data-content-row-state]')].map((each) => each.textContent)
const action = async (row: number, label: string) => {
  document.querySelectorAll<HTMLButtonElement>('[aria-haspopup="menu"]')[row]!.click()
  await find('[role="menu"]')
  ;[...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    .find((each) => each.textContent === label)!
    .click()
}

it('the address says the website, the collection, the entry and its draft', () => {
  const view = { repository: 'ada/bakery', branch: 'a&b', at: 'posts', entry: '', draft: '1-2' }
  expect(viewIn(addressOf(view).split('?')[1]!)).toMatchObject(view)
  expect(viewIn('repository=https://github.com/ada/bakery')).toMatchObject({
    repository: 'ada/bakery',
  })
})

it('a website is chosen after a token was given, or written, and lists its entries', async () => {
  site = harness()
  await signIn()
  const choice = await find('[data-content-repositories] a')
  expect(choice.getAttribute('href')).toBe('#/content?repository=ada%2Fbakery')
  await vi.waitFor(() => expect(document.activeElement).toBe(choice))
  type(await find('[data-content-repository]'), 'nonsense')
  const written = document.querySelector('[data-content-repository]')!.closest('form')!
  written.requestSubmit()
  expect((await find('[data-content-failure]')).textContent).toContain('owner/name')
  type(await find('[data-content-repository]'), 'https://github.com/ada/bakery')
  written.requestSubmit()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  expect(location.hash).toContain('repository=ada%2Fbakery')
  expect(location.href).not.toContain(GITHUB_TOKEN)
  expect(JSON.stringify({ ...localStorage })).not.toContain(GITHUB_TOKEN)
  expect(states()).toEqual(['Draft', 'Published'])
  expect([...document.querySelectorAll('nav a')].map((a) => a.textContent!.trim())).toEqual([
    'Posts',
    'About',
    'media',
    'All websites',
    'Back to Home',
  ])
  // no name of a file is to be seen
  expect(document.body.textContent).not.toContain('.md')
})

it('in the desktop app a person signs in and chooses a website, or gives a token instead', async () => {
  let status: object = { token: false, session: false, signIn: true }
  const answers: Record<string, unknown> = {
    sign_in_start: { address: 'https://github.com/login/device', code: 'WDJB-MJHT' },
    sign_in_end: { as: 'ada' },
    sign_in_choices: [{ id: 'ada/bakery', name: 'ada/bakery' }],
    content_open: { failed: 'repository' },
  }
  const asked: string[] = []
  fakeElectron((command) => {
    asked.push(command)
    if (command === 'publish_github_status') return status
    if (command === 'sign_in_end') status = { token: true, session: false, signIn: true, as: 'ada' }
    return answers[command]
  })
  try {
    site = harness()
    // the test before leaves its address
    site.go('#/content')
    await find('[data-sign-in="offered"]')
    expect(document.querySelector('[data-publish-token]')).toBeNull()
    ;(await find('[data-sign-in-token]')).click()
    await find('[data-publish-token]')
    ;(await find('[data-sign-in="offered"]')).click()
    expect((await find('[data-sign-in-name]')).textContent).toContain('ada')
    expect(document.querySelector('[data-publish-token]')).toBeNull()

    // the only one is chosen at once
    const open = await find<HTMLButtonElement>('[data-content-open-chosen]')
    await vi.waitFor(() => expect(open.disabled).toBe(false))
    open.click()
    await vi.waitFor(() => expect(location.hash).toContain('ada%2Fbakery'))
    expect((await find('[data-content-failure]')).textContent).toContain('may not write')
    expect(document.querySelector('[data-repository-choice]')).not.toBeNull()
    // allowed at GitHub meanwhile: the same one is tried again
    ;(await find('[data-content-open-chosen]')).click()
    await vi.waitFor(() =>
      expect(asked.filter((command) => command === 'content_open')).toHaveLength(2),
    )
  } finally {
    await site?.stop()
    site = undefined
    removeFakeElectron()
  }
})

it('the table sorts by its heads, stays chosen, and the search finds words', async () => {
  site = harness()
  site.go(LIST)
  await signIn()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  ;(await find('[data-content-as-table]')).click()
  const title = await find('thead button')
  title.click()
  await vi.waitFor(() => expect(titles()).toEqual(['One', 'Two']))
  expect(title.closest('th')!.getAttribute('aria-sort')).toBe('ascending')
  type(await find('input[type="search"]'), 'tw')
  expect(titles()).toEqual(['Two'])
  type(await find('input[type="search"]'), 'none')
  expect(document.body.textContent).toContain('Nothing found.')
  site.go('#/content?repository=ada/bakery&at=media:0')
  await find('[data-content-media]')
  site.go(LIST)
  await find('table[data-content-list]')
})

it('a website that was opened is the first thing next time', async () => {
  site = harness()
  site.go(LIST)
  await signIn()
  await vi.waitFor(() => expect(titles()).toHaveLength(2))
  site.go('#/content')
  const known = await find('[data-content-known] a')
  expect(known.textContent).toContain('bakery')
  expect(known.getAttribute('href')).toBe('#/content?repository=ada%2Fbakery&branch=main')
  expect(document.querySelector('[data-publish-token]')).toBeNull()
  // the token that is kept skips to the choice
  ;(await find('[data-content-add]')).click()
  await find('[data-content-repositories]')
})

it('new articles that no file has yet stand first, each with its own draft', async () => {
  site = harness()
  site.go(LIST)
  await signIn()
  for (const title of ['Rye', 'Oat']) {
    await vi.waitFor(() => expect(titles()).toContain('One'))
    site.go((await find('[data-content-new]')).getAttribute('href')!)
    type(await find<HTMLTextAreaElement>('textarea.title'), title)
    site.go(LIST)
    await vi.waitFor(() => expect(titles()[0]).toBe(title))
  }
  await vi.waitFor(() => expect(titles()).toEqual(['Oat', 'Rye', 'Two', 'One']))
  expect(states().slice(0, 2)).toEqual(['Only on this device', 'Only on this device'])
  const list = titles()
  site.go(rows()[1]!.getAttribute('href')!)
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLTextAreaElement>('textarea.title')?.value).toBe('Rye'),
  )
  site.go(LIST)
  await vi.waitFor(() => expect(titles()).toEqual(list))
  await action(1, 'Discard draft')
  await vi.waitFor(() => expect(titles()).toEqual(['Oat', 'Two', 'One']))
})

it('a draft whose file was deleted on GitHub stands in the list and opens', async () => {
  const ONE = 'posts/2026-01-01-one.md'
  site = harness()
  site.go(`${LIST}&entry=${ONE}`)
  await signIn()
  type(await find<HTMLTextAreaElement>('textarea.title'), 'Mine')
  site.github.push({ [ONE]: null })
  site.go(LIST)
  await vi.waitFor(() => expect(titles()).toEqual(['Mine', 'Two']))
  expect(states()[0]).toBe('Only on this device')
  site.go(rows()[0]!.getAttribute('href')!)
  expect((await find<HTMLTextAreaElement>('textarea.title')).value).toBe('Mine')
  site.go(LIST)
  await vi.waitFor(() => expect(titles()).toEqual(['Mine', 'Two']))
  await action(0, 'Discard draft')
  await vi.waitFor(() => expect(titles()).toEqual(['Two']))
})

it('an article that could not be read says so', async () => {
  site = harness({ ...POSTS, 'posts/x.md': '---\ntitle: [\ndraft: true\n---\n' })
  site.go(LIST)
  await signIn()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One', 'x.md']))
  expect(states()).toEqual(['Draft', 'Published', 'Could not be read'])
})

it('Back from an article far down goes to its row', async () => {
  const files: Record<string, string> = { '.pages.yml': POSTS['.pages.yml']! }
  for (let i = 0; i < 210; i++) files[`posts/${i}.md`] = `---\ntitle: P${i}\n---\n`
  site = harness(files)
  site.go(`${LIST}&entry=posts/209.md`)
  await signIn()
  await find('textarea.title')
  site.go(LIST)
  await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('P209'))
})

it('Back from an article finds the search, the filter and the order as they were', async () => {
  site = harness()
  site.go(LIST)
  await signIn()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  const box = () => document.querySelector<HTMLInputElement>('input[type="search"]')!
  ;(await find('[data-content-as-table]')).click()
  ;(await find('thead button')).click()
  type(box(), 'o')
  await vi.waitFor(() => expect(titles()).toEqual(['One', 'Two']))
  site.go(`${LIST}&entry=posts/2026-02-02-two.md`)
  await find('textarea.title')
  site.go(LIST)
  await vi.waitFor(() => expect(titles()).toEqual(['One', 'Two']))
  expect(box().value).toBe('o')
  await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('Two'))
  // another way to the list begins anew
  site.go('#/content?repository=ada/bakery&at=about&entry=about.json')
  await find('[data-at="motto"]')
  site.go(LIST)
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  expect(box().value).toBe('')
})

it('covers are read four at a time and once', async () => {
  const files: Record<string, string> = { '.pages.yml': POSTS['.pages.yml']! }
  for (let i = 0; i < 9; i++) {
    files[`posts/${i}.md`] = `---\ntitle: P${i}\nimage: /assets/${i}.png\n---\nText.\n`
    files[`public/assets/${i}.png`] = `PNG ${i}`
  }
  site = harness(files)
  const { fetch } = globalThis
  let [now, most, all] = [0, 0, 0]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!/git\/blobs\/\w+$/.test(url) || init?.method === 'POST') return fetch(url, init)
    all++
    most = Math.max(most, ++now)
    await new Promise((resolve) => setTimeout(resolve, 10))
    now--
    return fetch(url, init)
  })
  site.go(LIST)
  await signIn()
  await vi.waitFor(() =>
    expect(document.querySelectorAll('[data-content-list] img')).toHaveLength(9),
  )
  expect(most).toBe(4)
  const read = all
  site.go('#/content?repository=ada/bakery&at=about&entry=about.json')
  await find('[data-at="motto"]')
  site.go(LIST)
  await vi.waitFor(() =>
    expect(document.querySelectorAll('[data-content-list] img')).toHaveLength(9),
  )
  expect(all).toBe(read)
})

it('a wrong token is said', async () => {
  site = harness()
  site.go('#/content?repository=ada/bakery')
  type(await find('[data-publish-token]'), 'wrong')
  document.querySelector<HTMLButtonElement>('[data-content-connect]')!.click()
  expect((await find('[data-content-failure]')).textContent).toContain('did not accept')
  const token = await find('[data-publish-token]')
  await vi.waitFor(() => expect(document.activeElement).toBe(token))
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

it('a pasted token is tried at once', async () => {
  site = harness()
  site.go(LIST)
  const paste = new Event('paste', { bubbles: true, cancelable: true })
  Object.assign(paste, { clipboardData: { getData: () => ` ${GITHUB_TOKEN}\n` } })
  ;(await find('[data-publish-token]')).dispatchEvent(paste)
  flushSync()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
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
  expect(document.querySelector('nav strong')!.textContent).toBe('bread')
})

it('a list is read again when it opens', async () => {
  site = harness()
  site.go(LIST)
  await signIn()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  site.github.push({ 'posts/2026-03-03-three.md': '---\ntitle: Three\ndate: 2026-03-03\n---\n' })
  site.go('#/content?repository=ada/bakery&at=media:0')
  await find('[data-content-media]')
  site.go(LIST)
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
  // the way to the other contents stays
  expect(document.querySelector('nav a[aria-current]')!.textContent).toContain('about')
})

it('an entry another person changed is not deleted, and its title says so', async () => {
  site = harness()
  site.go(LIST)
  await signIn()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  const two = 'posts/2026-02-02-two.md'
  site.github.push({ [two]: '---\ntitle: Three\n---\n' })
  await action(0, 'Delete…')
  dialogs.confirm!.answer(true)
  await vi.waitFor(() => expect(notices).toHaveLength(1))
  expect(notices[0]).toMatchObject({ message: 'Somebody else changed “Two”', report: false })
  expect(site.github.files()).toHaveProperty([two])
  await vi.waitFor(() => expect(titles()).toContain('Three'))
})

it('what another person changed while a question is open is neither deleted nor renamed', async () => {
  const two = 'posts/2026-02-02-two.md'
  for (const label of ['Delete…', 'Rename…']) {
    site = harness()
    site.go(LIST)
    await signIn()
    await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
    site.go('#/content?repository=ada/bakery&at=about&entry=about.json')
    await find('[data-at="motto"]')
    site.github.push({ [two]: '---\ntitle: Three\ndate: 2026-02-02\n---\n' })
    const look = site.slowly(async () => site!.go(LIST))
    await look.asked
    await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
    await action(0, label)
    await look.end()
    await vi.waitFor(() => expect(titles()).toEqual(['Three', 'One']))
    if (dialogs.confirm!.field) dialogs.confirm!.field.value = 'Other'
    dialogs.confirm!.answer(true)
    await vi.waitFor(() => expect(notices).toHaveLength(1))
    expect(notices[0]!.message).toBe('Somebody else changed “Two”')
    expect(site.github.files()).toHaveProperty([two])
    await site.stop()
  }
  site = undefined
})

it('a picture another person replaced is shown anew, and not deleted unseen', async () => {
  site = harness()
  site.go(LIST)
  await signIn()
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
  site.go('#/content?repository=ada/bakery&at=about&entry=about.json')
  await find('[data-at="motto"]')
  site.github.push({ 'public/assets/a.png': 'NEW' })
  const look = site.slowly(async () => site!.go(LIST))
  await look.asked
  site.go('#/content?repository=ada/bakery&at=media:0')
  ;(await find('[data-content-media] button')).click()
  const shown = () => document.querySelector<HTMLImageElement>('[data-content-chosen] img')?.src
  await vi.waitFor(() => expect(shown()).toContain(btoa('PNG')))
  document.querySelector<HTMLButtonElement>('[data-content-chosen] [aria-haspopup]')!.click()
  ;(await find('[data-content-delete]')).click()
  await vi.waitFor(() => expect(dialogs.confirm).toBeTruthy())
  await look.end()
  await vi.waitFor(() => expect(shown()).toContain(btoa('NEW')))
  dialogs.confirm!.answer(true)
  await vi.waitFor(() => expect(notices[0]?.message).toBe('Somebody else changed “a.png”'))
  expect(site.github.files()).toHaveProperty(['public/assets/a.png'])
})

it('an address without a branch opens the default one, not the one that was open', async () => {
  site = harness()
  site.github.push({ ...POSTS, 'posts/2026-01-01-one.md': '---\ntitle: Staged\n---\n' }, 'staging')
  site.go(`${LIST}&branch=staging`)
  await signIn()
  await vi.waitFor(() => expect(titles()).toContain('Staged'))
  site.go(LIST)
  await vi.waitFor(() => expect(titles()).toEqual(['Two', 'One']))
})

it('a file is used where its whole address stands', () => {
  const uses = (text: string) => mentions(text, '/assets/my photo.jpg')
  for (const text of [
    '![](/assets/my%20photo.jpg)',
    'image: /assets/my photo.jpg',
    '<img src="https://ada.example/assets/my%20photo.jpg?w=2">',
    '../assets/my photo.jpg.',
  ])
    expect(uses(text), text).toBe(true)
  for (const text of [
    '![](/assets/my%20photo.jpg.webp)',
    '/assets/my photo.jpg-old',
    '/old/assets/my photo.jpg',
  ])
    expect(uses(text), text).toBe(false)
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
  await vi.waitFor(() => expect(document.activeElement).toBe(rows()[0]))
  document.querySelector<HTMLElement>('h1')!.focus()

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
