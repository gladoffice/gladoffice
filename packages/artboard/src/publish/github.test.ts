// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/publish-site.md, 7: GitHub in the Publish dialog. The repository is the core's own fake.
import { knownSites } from '@gladoffice/platform/known-sites'
import { removeLocalPref } from '@gladoffice/platform/local-pref'
import { fireEvent } from '@testing-library/svelte'
import { unzipSync } from 'fflate'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { fakeGithub, GITHUB_TOKEN } from '../../../cloud-storage/tests/fake-github'
import { fakeElectron, removeFakeElectron } from '../../../platform/tests/fake-electron'
import { closeEditor, openEditor, stubBrowser } from '../components/test-editor'
import { ui } from '../components/uiState.svelte'
import { setLang } from '../i18n'
import { editor } from '../store/editorStore.svelte'
import { createText } from '../utils/factory'
import { forEachElement } from '../utils/pages'
import { githubOnTheWeb } from './github-web'

const KEY = 'gladoffice.publish.githubToken'
const LONG = { timeout: 20_000 }
let github: ReturnType<typeof fakeGithub>

beforeAll(stubBrowser)
beforeEach(() => {
  github = fakeGithub('ada/bakery', { 'README.md': 'Mine' })
  const real = globalThis.fetch
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
    String(input).startsWith('https://api.github.com/')
      ? github.fetch(input, init)
      : real(input, init),
  )
})
afterEach(async () => {
  closeEditor()
  removeFakeElectron()
  vi.unstubAllGlobals()
  await githubOnTheWeb.forget()
})

const part = <T extends HTMLElement>(name: string) =>
  document.querySelector<T>(`dialog[open] [data-publish-${name}]`)
const shown = (name: string) => vi.waitFor(() => expect(part(name)).toBeTruthy(), LONG)
const type = (name: string, value: string) =>
  fireEvent.input(part<HTMLInputElement>(name)!, { target: { value } })
const publishAs = (form: string) => {
  press('form')
  const row = `dialog[open] [role="option"][data-value="${form}"]`
  flushSync(() => document.querySelector<HTMLElement>(row)!.click())
}
const press = (name: string) => flushSync(() => part<HTMLElement>(name)!.click())

async function openPublish() {
  await openEditor([createText({ id: 'h', text: 'Bakery' })], { kind: 'site' })
  ui.dialog = 'export'
  const row = '[data-command="export.publish"]'
  await vi.waitFor(() => expect(document.querySelector(row)).toBeTruthy(), LONG)
  document.querySelector<HTMLButtonElement>(row)!.click()
}
async function reopen() {
  ui.dialog = null
  flushSync()
  ui.dialog = 'publish-site'
}

it('the web app commits a website, and the document keeps its place', async () => {
  await openPublish()
  await shown('repository')
  await shown('token')
  expect(part('desktop')).toBeTruthy()
  expect(part<HTMLButtonElement>('go')!.disabled).toBe(true)
  expect(part<HTMLInputElement>('token')!.type).toBe('password')
  await type('repository', 'https://github.com/ada/bakery.git')
  await type('token', ` ${GITHUB_TOKEN} `)
  expect(github.log).toEqual([])
  const steps = editor.past.length
  press('go')
  await shown('address')
  expect(part('address')!.textContent).toBe('https://github.com/ada/bakery')
  expect(part('next')!.textContent).toContain('bakery')
  expect(github.files()['public/index.html']).toContain('Bakery')
  const place = { repository: 'ada/bakery', branch: 'main' }
  expect(editor.doc.site).toEqual({ publish: { github: place } })
  expect(editor.past.length).toBe(steps)
  expect(JSON.stringify(editor.doc)).not.toContain(GITHUB_TOKEN)

  // again: the place is known, and nothing is sent when nothing changed
  await reopen()
  await shown('forget')
  expect(part('token')).toBeNull()
  expect(part<HTMLInputElement>('repository')!.value).toBe('ada/bakery')
  press('go')
  await shown('address')
  expect(github.commits.size).toBe(2)

  // a repository GitHub does not show may be a slip in its name: the kept token stays
  await reopen()
  await type('repository', 'ada/bakrey')
  press('go')
  await shown('failure')
  expect(part('token')).toBeNull()
  await type('repository', 'ada/bakery')
  press('go')
  await shown('address')
}, 60_000)

it('the token is remembered only when asked, and forgotten', async () => {
  await openPublish()
  await shown('token')
  await type('repository', 'ada/bakery')
  await type('token', GITHUB_TOKEN)
  press('go')
  await shown('address')
  expect(localStorage.getItem(KEY)).toBeNull()
  press('forget')
  await reopen()
  await shown('token')
  await type('token', GITHUB_TOKEN)
  press('remember')
  press('go')
  await shown('address')
  expect(localStorage.getItem(KEY)).toBe(GITHUB_TOKEN)
  press('forget')
  await vi.waitFor(() => expect(localStorage.getItem(KEY)).toBeNull())
}, 60_000)

it('a failure opens the option it asks for', async () => {
  github.push({ 'package.json': '{}' })
  await openPublish()
  await shown('token')
  expect(part<HTMLDetailsElement>('options')!.open).toBe(false)
  await type('token', 'wrong')
  await type('repository', 'bakery')
  press('go')
  await shown('failure')
  expect(github.log).toEqual([])
  await type('repository', 'ada/bakery')
  press('go')
  await vi.waitFor(() => expect(part('failure')?.textContent).toContain('did not accept'), LONG)
  await type('token', GITHUB_TOKEN)
  press('go')
  await vi.waitFor(() => expect(part('failure')?.textContent).toContain('package.json'), LONG)
  expect(part<HTMLDetailsElement>('options')!.open).toBe(true)
  expect(editor.doc.site?.publish).toBeUndefined()

  await type('folder', '/web/')
  publishAs('astro')
  expect(part('project')).toBeNull()
  press('actions')
  // where the secrets are there already, the push itself writes over that Worker
  expect(part('project')!.textContent).toBe('Project name: bakery-web')
  press('go')
  await shown('address')
  expect(part('next')!.querySelector('a')!.href).toBe(
    'https://github.com/ada/bakery/settings/secrets/actions',
  )
  expect(part('next')!.querySelector('dl')!.textContent).toMatch(
    /^\s*Project name\s*bakery-web\s*$/,
  )
  expect(Object.keys(github.files())).toContain('web/src/pages/index.astro')
  // the window's own page, for the repository and the branch it went to
  const articles = part<HTMLAnchorElement>('articles')!
  expect(articles.hash).toBe('#/content?repository=ada%2Fbakery&branch=main')
  expect(articles.target).toBe('_top')
  expect(editor.doc.site?.publish?.github).toEqual({
    repository: 'ada/bakery',
    branch: 'main',
    folder: 'web',
    astro: true,
    actions: true,
  })

  // the other project in its place, and nothing of the first
  await reopen()
  await shown('forget')
  expect(part('form')!.textContent).toContain('Astro project')
  publishAs('hugo')
  press('actions')
  press('go')
  await shown('address')
  expect(part('next')!.querySelector('dl')!.textContent).toMatch(/Build command\s*hugo\s/)
  expect(part<HTMLAnchorElement>('articles')!.hash).toContain('#/content?')
  const paths = Object.keys(github.files())
  expect(paths).toContain('web/hugo.toml')
  expect(paths.filter((path) => /\.astro$|web\/package\.json$/.test(path))).toEqual([])
  expect(editor.doc.site?.publish?.github).toEqual({
    repository: 'ada/bakery',
    branch: 'main',
    folder: 'web',
    hugo: true,
  })
}, 90_000)

it('the dialog follows the interface language, its strings loaded with it', async () => {
  try {
    await openPublish()
    await shown('go')
    expect(part('go')!.textContent).toBe('Publish')
    await setLang('de')
    await vi.waitFor(() => expect(part('go')!.textContent).toBe('Veröffentlichen'), LONG)
  } finally {
    await setLang('en')
  }
}, 60_000)

it('the dialog says how many articles stayed as they are in the repository', async () => {
  await openPublish()
  await shown('token')
  await type('repository', 'ada/bakery')
  await type('token', GITHUB_TOKEN)
  const { withPost } = await import('../site/standard-make')
  const post = (text: string) => {
    const title = createText({ id: 'title', role: 'title', text })
    const page = {
      ...editor.doc.pages[0]!,
      id: 'post',
      name: 'Bread',
      role: 'article' as const,
      elements: [title],
    }
    editor.outside(
      (doc) => void (doc.pages = [doc.pages[0]!, withPost(page, { date: '2026-12-31' })]),
    )
  }
  post('Bread')
  part<HTMLDetailsElement>('options')!.open = true
  publishAs('astro')
  press('go')
  await shown('address')
  expect(part('kept')).toBeNull()
  // the content manager offers it from now on
  expect(knownSites()).toMatchObject([{ repository: 'ada/bakery', branch: 'main' }])

  const path = 'src/content/posts/bread.md'
  expect(github.files()).toHaveProperty([path])
  github.push({ [path]: 'Mine' })
  post('Rye bread')
  await reopen()
  await shown('forget')
  press('go')
  await shown('address')
  expect(part('kept')!.textContent).toContain('left as they are: 1')
  expect(github.files()[path]).toBe('Mine')
}, 60_000)

it('a new website with a project proposes it, and the dialog says where a repository is made', async () => {
  await openEditor([createText({ id: 'h', text: 'Bakery' })], { kind: 'site' })
  editor.outside(
    (doc) => void (doc.site = { publish: { github: { repository: '', astro: true } } }),
  )
  ui.dialog = 'publish-site'
  await shown('token')
  expect(part('form')!.textContent).toContain('Astro project')
  expect(part('articles')).toBeNull()
  expect(part<HTMLAnchorElement>('new-repository')!.href).toContain('https://github.com/new?')
  await type('repository', 'ada/bakery')
  flushSync()
  expect(part('new-repository')).toBeNull()
}, 60_000)

it('a website published as a Hugo project is known to the content manager', async () => {
  removeLocalPref('gladoffice.content.sites')
  await openPublish()
  await shown('token')
  await type('repository', 'ada/bakery')
  await type('token', GITHUB_TOKEN)
  part<HTMLDetailsElement>('options')!.open = true
  publishAs('hugo')
  press('go')
  await shown('address')
  expect(knownSites()).toMatchObject([{ repository: 'ada/bakery', branch: 'main' }])
}, 60_000)

it('a translated copy does not take the place of the first website', async () => {
  await openPublish()
  await shown('token')
  await type('repository', 'ada/bakery')
  await type('token', GITHUB_TOKEN)
  press('go')
  await shown('address')
  // as Translate document makes it: the site's settings come along, the id does not
  editor.outside((doc) => void (doc.id = 'translated'))
  await reopen()
  await shown('forget')
  expect(part<HTMLInputElement>('repository')!.value).toBe('ada/bakery')
  const commits = github.commits.size
  press('go')
  await vi.waitFor(() => expect(part('failure')?.textContent).toContain('another document'), LONG)
  expect(github.commits.size).toBe(commits)
}, 60_000)

it('publishing gives an article its address, and undoing an edit leaves it', async () => {
  await openPublish()
  await editor.standard.addArticle()
  expect(editor.doc.pages[1]!.post!.slug).toBe('')
  editor.mapDocument((doc) =>
    forEachElement(doc.pages[1]!, (el) => {
      if (el.type === 'text' && el.role === 'title') el.text = '面包'
    }),
  )
  await shown('token')
  await type('repository', 'ada/bakery')
  await type('token', GITHUB_TOKEN)
  const steps = editor.past.length
  press('go')
  await shown('address')
  expect(github.files()['public/blog/面包/index.html']).toContain('面包')
  expect(editor.doc.pages[1]!.post!.slug).toBe('面包')
  expect(editor.past.length).toBe(steps)
  flushSync(() => editor.undo())
  expect(editor.doc.pages[1]!.post!.slug).toBe('面包')
}, 60_000)

it('Cancel while the files are prepared sends nothing', async () => {
  await openPublish()
  await shown('token')
  await type('repository', 'ada/bakery')
  await type('token', GITHUB_TOKEN)
  press('go')
  press('cancel')
  await vi.waitFor(() => expect(part('go') || part('address')).toBeTruthy(), LONG)
  expect(github.log).toEqual([])
  press('go')
  await shown('address')
}, 60_000)

it('the desktop app sends through its main process', async () => {
  const site = { repository: 'ada/bakery', branch: 'main' }
  const asked: { args: Record<string, unknown>; files: string[] }[] = []
  fakeElectron((command, args = {}, body) => {
    if (command.endsWith('_status')) return { token: asked.length > 0, session: false }
    if (command !== 'publish_github') return undefined
    asked.push({ args, files: Object.keys(unzipSync(body!)) })
    return { site, address: 'https://github.com/ada/bakery', commit: 'c', worker: 'w', files: 1 }
  })
  await openPublish()
  await shown('name')
  const choice = [...document.querySelectorAll<HTMLElement>('dialog[open] button')].find(
    (button) => button.textContent?.trim() === 'GitHub',
  )
  flushSync(() => choice!.click())
  await shown('token')
  expect(part('remember')).toBeNull()
  await type('repository', 'ada/bakery')
  await type('token', GITHUB_TOKEN)
  press('go')
  await shown('address')
  expect(asked[0]!.args).toMatchObject({
    site: { repository: 'ada/bakery' },
    document: editor.doc.id,
    token: GITHUB_TOKEN,
  })
  expect(asked[0]!.files).toContain('index.html')
  expect(github.log).toEqual([])
  expect(localStorage.getItem(KEY)).toBeNull()
}, 60_000)
