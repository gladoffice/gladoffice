// SPDX-License-Identifier: Apache-2.0
// The content of a website: one entry (docs/spec/site-content.md, 1, C).
import type { Editor } from '@tiptap/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryStorage } from '../../../../packages/platform/tests/memory-storage'
import { contentOf } from '@gladoffice/ui/content-frame'
import { dialogs } from '../../src/lib/dialogs.svelte'
import { notices } from '../../src/lib/notices.svelte'
import { find, harness, POSTS, signIn, type } from './content-harness.svelte'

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

const ONE = 'posts/2026-01-01-one.md'
const at = (entry: string, more = '&at=posts') =>
  `#/content?repository=ada/bakery${more}&entry=${encodeURIComponent(entry)}`
async function open(entry: string, more?: string, files?: Record<string, string>) {
  site = harness(files)
  site.go(at(entry, more))
  await signIn()
  await find('[data-content-entry]')
  return site
}
const input = <E extends HTMLElement = HTMLInputElement>(field: string) =>
  find<E>(`[data-at="${field}"] :is(input, textarea)`)
const press = async (selector: string) => (await find<HTMLButtonElement>(selector)).click()
const state = () => document.querySelector('[data-content-state]')?.textContent?.trim()

async function asMarkdown() {
  await press('[data-at="body"] [role="switch"]')
  return find<HTMLTextAreaElement>('[data-at="body"] textarea[aria-label]')
}

it('a rich text is edited as it looks, and what did not change keeps its source', async () => {
  const text = '---\ntitle: A\n---\nOne *kept*  text.\n\n<aside>Mine</aside>\n\nLast one.\n'
  const { github } = await open(ONE, undefined, { ...POSTS, [ONE]: text })
  const box = await find('[data-at="body"] .ProseMirror')
  expect(box.querySelector('em')!.textContent).toBe('kept')
  const source = box.querySelector('textarea')!
  expect(source.value).toBe('<aside>Mine</aside>')
  // an unchanged text is no change
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect(state()).toBe('Saved')
  type(source, '<aside>Yours</aside>')
  await vi.waitFor(() => expect(state()).toBe('Unsaved changes'))
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()[ONE]).toBe(text.replace('Mine', 'Yours')))
  expect((await asMarkdown()).value).toContain('One *kept*  text.')
})

it('a changed title is one commit that touches its own line', async () => {
  const { github } = await open(ONE)
  expect(state()).toBe('Saved')
  type(await input('title'), 'One: more')
  expect(state()).toBe('Unsaved changes')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('Saved'))
  expect(github.files()[ONE]).toBe(POSTS[ONE]!.replace('One', '"One: more"'))
})

it('a save with a problem goes to its field and sends nothing', async () => {
  const { github } = await open(ONE)
  const commits = github.commits.size
  type(await input('title'), '')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('1 field needs attention.'))
  const title = await input('title')
  await vi.waitFor(() => expect(document.activeElement).toBe(title))
  expect(document.getElementById(title.getAttribute('aria-describedby')!)!.textContent).toBe(
    'Fill in this field.',
  )
  expect(github.commits.size).toBe(commits)
})

it('a new article is written with a picture and saved as one commit', async () => {
  const { github } = await open('')
  type(await input('title'), 'Fresh Bread')
  await press('[data-at="image"] .button')
  const upload = await find<HTMLButtonElement>('dialog [data-content-upload]')
  const picture = new File([new Uint8Array([137, 80])], 'loaf.png', { type: 'image/png' })
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementationOnce(function (
    this: HTMLInputElement,
  ) {
    Object.defineProperty(this, 'files', { value: [picture] })
    this.dispatchEvent(new Event('change'))
  })
  upload.click()
  await vi.waitFor(() =>
    expect(document.querySelector('[data-at="image"] output')?.textContent).toBe(
      '/assets/loaf.png',
    ),
  )
  await press('[data-at="links"] > .button')
  type(await input('links[0].url'), 'https://a.example')
  type(await asMarkdown(), 'Warm.\n')
  const commits = github.commits.size
  await press('[data-content-save]')
  await vi.waitFor(() => expect(location.hash).toContain('fresh-bread.md'))
  expect(github.commits.size).toBe(commits + 1)
  const [, text] = Object.entries(github.files()).find(([path]) => path.includes('fresh-bread'))!
  expect(text).toContain('image: /assets/loaf.png')
  expect(text).toContain('url: https://a.example')
  expect(text).toMatch(/\n\nWarm\.\n$/)
  expect(github.files()).toHaveProperty(['public/assets/loaf.png'])
})

it('a conflict shows both versions, and neither is lost', async () => {
  const { github } = await open(ONE)
  const theirs = POSTS[ONE]!.replace('One', 'Theirs')
  const conflict = async () => {
    type(await input('title'), 'Mine')
    await press('[data-content-save]')
    return find('[data-content-conflict]')
  }
  github.push({ [ONE]: theirs })
  const dialog = await conflict()
  expect([...dialog.querySelectorAll('mark')].map((each) => each.textContent)).toEqual([
    'title: Mine',
    'title: Theirs',
  ])
  await press('[data-content-theirs]')
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Theirs'))
  const undo = notices.at(-1)!.actions[0] as { run(): void }
  undo.run()
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Mine'))

  github.push({ [ONE]: theirs.replace('First', 'Their') })
  await conflict()
  await press('[data-content-mine]')
  await vi.waitFor(() => expect(github.files()[ONE]).toContain('title: Mine'))
  expect(state()).toBe('Saved')
})

it('the own version stays a draft after the one on GitHub was taken, past the notice, a save and another conflict', async () => {
  const { github, go } = await open(ONE)
  const take = async (mine: string, theirs: string) => {
    github.push({ [ONE]: POSTS[ONE]!.replace('One', theirs) })
    type(await input('title'), mine)
    await press('[data-content-save]')
    await find('[data-content-conflict]')
    await press('[data-content-theirs]')
    await vi.waitFor(async () => expect((await input('title')).value).toBe(theirs))
  }
  const reopen = async () => {
    go('#/content?repository=ada/bakery&at=posts')
    await find('[data-content-list]')
    expect(document.body.textContent).toContain('Draft on this device')
    go(at(ONE))
    await find('[data-content-aside]')
  }
  const asides = () => document.querySelectorAll('[data-content-aside]').length
  await take('Mine', 'Theirs')
  notices.splice(0)
  type(await input('title'), 'Another')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('Saved'))
  await take('Second', 'Again')
  await reopen()
  expect(asides()).toBe(2)

  // what is typed now is set aside too when an older version comes back
  type(await input('title'), 'Typed')
  await press('[data-content-aside] button')
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Mine'))
  expect(asides()).toBe(2)
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()[ONE]).toContain('title: Mine'))
  await reopen()
  await press('[data-content-aside] button:last-child')
  await vi.waitFor(() => expect(asides()).toBe(1))
  await press('[data-content-aside] button')
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Typed'))
})

it('the preview shows the entry in the design of the site', async () => {
  const styles = { 'src/styles/article.css': '.article{color:red}' }
  await open(ONE, undefined, { ...POSTS, ...styles })
  await press('[data-content-preview-switch]')
  const frame = await find<HTMLIFrameElement>('[data-content-preview]')
  expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin')
  expect(String(contentOf(frame)!.html)).toContain('<strong>text</strong>')
})

it('the media library lists, takes and deletes files', async () => {
  site = harness({ ...POSTS, 'about.json': '{ "motto": "/assets/a.png" }' })
  site.go('#/content?repository=ada/bakery&at=media:0')
  await signIn()
  const list = await find('[data-content-media]')
  expect(list.querySelector('.name')!.textContent).toBe('a.png')
  list.querySelector<HTMLButtonElement>('[aria-haspopup]')!.click()
  await find('[role="menu"]')
  document.querySelector<HTMLButtonElement>('[role="menuitem"]:last-child')!.click()
  await vi.waitFor(() => expect(dialogs.confirm?.message).toContain('1 entry uses this file.'))
  dialogs.confirm!.answer(true)
  await vi.waitFor(() => expect(site!.github.files()).not.toHaveProperty(['public/assets/a.png']))
})

it('a draft opens again, and Discard brings the file back', async () => {
  const { go } = await open(ONE)
  type(await input('title'), 'Typed')
  // typed right before the page goes
  const box = await find('[data-at="body"] .ProseMirror')
  const { editor } = box as unknown as { editor: Editor }
  editor.commands.insertContentAt(1, 'Late ')
  go('#/content?repository=ada/bakery&at=posts')
  await find('[data-content-list]')
  await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('One'))
  await vi.waitFor(() => expect(document.body.textContent).toContain('Draft on this device'))
  go(at(ONE))
  await find('[data-content-draft]')
  expect((await input('title')).value).toBe('Typed')
  await vi.waitFor(() =>
    expect(document.querySelector('.ProseMirror')?.textContent).toBe('Late First text.'),
  )
  await press('[data-content-draft] button')
  await vi.waitFor(async () => expect((await input('title')).value).toBe('One'))
  expect(document.querySelector('[data-content-draft]')).toBeNull()
})

it('a single file opens at once, and one with a mistake is mended as text', async () => {
  const { github } = await open('about.json', '&at=about', {
    ...POSTS,
    'about.json': '{ "motto": ',
  })
  expect(document.body.textContent).toContain('This file has a mistake')
  const text = await find<HTMLTextAreaElement>('[data-content-entry] textarea')
  type(text, '{ "motto": "Mended" }\n')
  await press('[data-content-save]')
  await vi.waitFor(async () => expect((await input('motto')).value).toBe('Mended'))
  expect(github.files()['about.json']).toBe('{ "motto": "Mended" }\n')
})

it('each language has its tab, and a new version starts from the default one', async () => {
  const languages = `i18n: { locales: [{ code: en, label: English }, { code: fr, label: French }], default: en }
content:
  - { name: posts, type: collection, path: posts, i18n: { scheme: files, path: { type: filename, position: suffix, separator: ., default: omit } }, fields: [{ name: title, type: string }] }
`
  const files = { '.pages.yml': languages, 'posts/a.md': '---\ntitle: Bread\n---\n' }
  const { github, go } = await open('posts/a.md', undefined, files)
  const [, french] = document.querySelectorAll<HTMLAnchorElement>('nav a')
  expect(french!.textContent).toBe('French')
  go(french!.getAttribute('href')!)
  await press('[data-content-create]')
  type(await input('title'), 'Pain')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()['posts/a.fr.md']).toBe('---\ntitle: Pain\n---\n'))
})
