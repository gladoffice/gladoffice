// SPDX-License-Identifier: Apache-2.0
// The content of a website: one entry (docs/spec/site-content.md, 1, C).
import type { Editor } from '@tiptap/core'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { MemoryStorage } from '../../../../packages/platform/tests/memory-storage'
import { contentOf } from '@gladoffice/ui/content-frame'
import { dialogs } from '../../src/lib/dialogs.svelte'
import { notices } from '../../src/lib/notices.svelte'
import { find, harness, POSTS, signIn, type } from './content-harness.svelte'

// jsdom has no layout; the editor scrolls to its caret when it gets the focus
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect ??= () => new DOMRect()

const storage = vi.hoisted(() => ({ value: undefined as unknown }))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform')>()),
  IndexedDbStorage: function () {
    return storage.value
  },
}))
// on a busy computer the editor's first load takes longer than the first test waits
beforeAll(async () => {
  await import('../../src/content/RichText.svelte')
  await (await import('@gladoffice/markdown-docx/editor')).modules(false)
}, 60_000)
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

const LIST = '#/content?repository=ada/bakery&at=posts'
const editorOf = async (field = 'body') =>
  ((await find(`[data-at^="${field}"] .ProseMirror`)) as unknown as { editor: Editor }).editor
/** past the pause after which the visual editor hands its text over */
const settled = () => new Promise((resolve) => setTimeout(resolve, 500))
const drafts = async () =>
  (await (storage.value as MemoryStorage).all<{ entry: string }>('settings', '')).map(
    ({ entry }) => entry,
  )
/** the entry is saved, but GitHub's answer waits for what is returned */
async function saveSlowly() {
  const { fetch } = globalThis
  let end = () => {}
  const open = new Promise<void>((resolve) => (end = resolve))
  const asked = new Promise<void>((resolve) =>
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        resolve()
        await open
      }
      return fetch(url, init)
    }),
  )
  await press('[data-content-save]')
  await asked
  return end
}
/** a command of the menu in the bar */
async function fromMenu(command: string) {
  await press('header [aria-haspopup="menu"]')
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>(command)?.disabled).toBe(false),
  )
  await press(command)
}
/** the person uploads a picture for the cover */
async function pickLoaf() {
  await press('[data-content-cover]')
  const button = await find<HTMLButtonElement>('dialog [data-content-upload]')
  const picture = new File([new Uint8Array([137, 80])], 'loaf.png', { type: 'image/png' })
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementationOnce(function (
    this: HTMLInputElement,
  ) {
    Object.defineProperty(this, 'files', { value: [picture] })
    this.dispatchEvent(new Event('change'))
  })
  button.click()
  await find('[data-at="image"] img')
}

async function asMarkdown() {
  await press('[data-content-markdown] [role="switch"]')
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
  expect(state()).toBe('Published')
  type(source, '<aside>Yours</aside>')
  await vi.waitFor(() => expect(state()).toBe('Changes not published'))
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()[ONE]).toBe(text.replace('Mine', 'Yours')))
  expect((await asMarkdown()).value).toContain('One *kept*  text.')
})

it('a changed title is one commit that touches its own line', async () => {
  const { github } = await open(ONE)
  expect(state()).toBe('Published')
  type(await input('title'), 'One: more')
  expect(state()).toBe('Changes not published')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('Published'))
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
  await pickLoaf()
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
  const marks = () => [...dialog.querySelectorAll('mark')].map((each) => each.textContent)
  expect(marks()).toEqual(['Mine', 'Theirs'])
  await press('[data-content-source]')
  await vi.waitFor(() => expect(marks()).toEqual(['title: Mine', 'title: Theirs']))
  await press('[data-content-theirs]')
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Theirs'))
  const undo = notices.at(-1)!.actions[0] as { run(): void }
  undo.run()
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Mine'))

  github.push({ [ONE]: theirs.replace('First', 'Their') })
  await conflict()
  // the texts as they look, with the words that differ
  await vi.waitFor(() =>
    expect(
      [...document.querySelectorAll('[data-content-conflict] .ProseMirror [data-differs]')].map(
        (each) => each.textContent,
      ),
    ).toEqual(['First', 'Their']),
  )
  await press('[data-content-mine]')
  await vi.waitFor(() => expect(github.files()[ONE]).toContain('title: Mine'))
  expect(state()).toBe('Published')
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
    expect(document.querySelector('[data-content-row-state="changed"]')).not.toBeNull()
    go(at(ONE))
    await find('[data-content-aside]')
  }
  const asides = () => document.querySelectorAll('[data-content-aside]').length
  await take('Mine', 'Theirs')
  notices.splice(0)
  type(await input('title'), 'Another')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('Published'))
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

it.each([
  ['an Astro', 'src/styles'],
  ['a Hugo', 'static/css'],
])('the preview shows the entry in the design of the site, %s project', async (_, folder) => {
  await open(ONE, undefined, { ...POSTS, [`${folder}/article.css`]: '.article{color:red}' })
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
  list.querySelector('button')!.click()
  const used = await find('[data-content-chosen] .used a')
  expect(used.textContent).toBe('About')
  await press('[data-content-chosen] [aria-haspopup]')
  await press('[data-content-delete]')
  await vi.waitFor(() => expect(dialogs.confirm?.message).toContain('1 entry uses this file.'))
  dialogs.confirm!.answer(true)
  await vi.waitFor(() => expect(site!.github.files()).not.toHaveProperty(['public/assets/a.png']))
})

it('from an article to the pictures and on to all websites nothing fails', async () => {
  const errors: unknown[] = []
  const failed = (event: ErrorEvent) => errors.push(event.error?.stack ?? event.message)
  addEventListener('error', failed)
  const { go } = await open(ONE)
  type(await input('title'), 'Mine')
  go('#/content?repository=ada/bakery&at=media:0')
  await find('[data-content-media]')
  go('#/content')
  await find('[data-content-known]')
  removeEventListener('error', failed)
  expect(errors).toEqual([])
  expect(await drafts()).toHaveLength(1)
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
  await vi.waitFor(() =>
    expect(document.querySelector('[data-content-row-state="changed"]')).not.toBeNull(),
  )
  go(at(ONE))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Typed'))
  await vi.waitFor(() =>
    expect(document.querySelector('.ProseMirror')?.textContent).toBe('Late First text.'),
  )
  await fromMenu('[data-content-discard]')
  await vi.waitFor(async () => expect((await input('title')).value).toBe('One'))
  await vi.waitFor(() => expect(state()).toBe('Published'))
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

it('a save without a connection is said once, offers no report, and is unsaid by the next one', async () => {
  await open(ONE)
  type(await input('title'), 'Uno')
  const { fetch } = globalThis
  let tried = 0
  vi.stubGlobal('fetch', () => (tried++, Promise.reject(new TypeError('Failed to fetch'))))
  for (const times of [1, 2]) {
    await press('[data-content-save]')
    await vi.waitFor(() => expect(tried).toBe(times))
    await vi.waitFor(() => expect(state()).toBe('Changes not published'))
    expect(notices).toHaveLength(1)
    expect(notices[0]!.report).toBe(false)
  }
  vi.stubGlobal('fetch', fetch)
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('Published'))
  expect(notices).toHaveLength(0)
})

it('“Create it” says that GitHub could not be reached', async () => {
  const languages = `i18n: { locales: [{ code: en, label: English }, { code: fr, label: French }], default: en }
content:
  - { name: posts, type: collection, path: posts, i18n: { scheme: files, path: { type: filename, position: suffix, separator: ., default: omit } }, fields: [{ name: title, type: string }] }
`
  site = harness({ '.pages.yml': languages, 'posts/a.md': '---\ntitle: Bread\n---\n' })
  site.go(at('posts/a.fr.md'))
  await signIn()
  const button = await find<HTMLButtonElement>('[data-content-create]')
  site.github.fail(/blobs/, 'cut', 9)
  button.click()
  await vi.waitFor(() => expect(notices).toHaveLength(1))
  expect(document.querySelector('[data-content-create]')).not.toBeNull()
})

it('what is typed or added while a save runs stays, and is what the next one saves', async () => {
  const text = '---\r\ntitle: A\r\n---\r\nOne.\r\n\r\nTwo.\r\n'
  const { github } = await open(ONE, undefined, { ...POSTS, [ONE]: text })
  const editor = await editorOf()
  editor.commands.insertContentAt(1, 'First ')
  await settled()
  const end = await saveSlowly()
  type(await input('title'), 'B')
  editor.commands.insertContentAt(1, 'Late ')
  await pickLoaf()
  end()
  await vi.waitFor(() => expect(github.files()[ONE]).toBe(text.replace('One.', 'First One.')))
  await settled()
  expect(state()).toBe('Changes not published')
  expect((await input('title')).value).toBe('B')
  expect(await editorOf()).toBe(editor)
  expect(editor.getText()).toContain('Late First One.')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('Published'))
  expect(github.files()[ONE]).toBe(
    text
      .replace('title: A\r\n', 'title: B\r\nimage: /assets/loaf.png\r\n')
      .replace('One.', 'Late First One.'),
  )
  expect(github.files()).toHaveProperty(['public/assets/loaf.png'])
  expect(await editorOf()).toBe(editor)
})

it('a save ends the same when the entry was left, or opened again, meanwhile', async () => {
  const { go, github } = await open(ONE)
  type(await input('title'), 'Mine')
  const end = await saveSlowly()
  go(LIST)
  await vi.waitFor(async () => expect(await drafts()).toEqual([ONE]))
  go(at(ONE))
  end()
  await vi.waitFor(() => expect(github.files()[ONE]).toContain('title: Mine'))
  expect((await input('title')).value).toBe('Mine')
  await settled()
  expect(state()).toBe('Published')
  expect(document.querySelector('[data-content-conflict]')).toBeNull()
  expect(await drafts()).toEqual([])
})

it('a new entry stays open after its first save, and one that was left does not come back', async () => {
  const { go, github } = await open('')
  type(await input('title'), 'Fresh')
  const editor = await editorOf()
  const end = await saveSlowly()
  editor.commands.insertContentAt(1, 'Late ')
  end()
  await vi.waitFor(() => expect(location.hash).toContain('fresh.md'))
  await settled()
  expect(await editorOf()).toBe(editor)
  expect(state()).toBe('Changes not published')
  const [path] = Object.keys(github.files()).filter((each) => each.includes('fresh'))
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()[path!]).toContain('Late'))

  go(LIST)
  await find('[data-content-list]')
  go(at(''))
  await vi.waitFor(async () => expect((await input('title')).value).toBe(''))
  type(await input('title'), 'Second')
  const later = await saveSlowly()
  go(at(ONE))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('One'))
  later()
  await vi.waitFor(() => expect(Object.keys(github.files()).join()).toContain('second'))
  await settled()
  expect(location.hash).toBe(at(ONE))
  expect(await drafts()).toEqual([])
})

it('a text the visual editor cannot write is not saved, and Markdown is offered', async () => {
  const { github } = await open(ONE)
  const editor = await editorOf()
  const { getJSON } = editor
  const inside = { type: 'markdownSource', attrs: { text: '<b>x</b>' } }
  const quote = { type: 'blockquote', content: [inside] }
  editor.getJSON = () => ({ type: 'doc', attrs: {}, content: [quote] }) as never
  editor.commands.insertContentAt(1, 'Late ')
  await vi.waitFor(() => expect(state()).toBe('Changes not published'))
  const commits = github.commits.size
  await press('[data-content-save]')
  await vi.waitFor(() => expect(notices).toHaveLength(1))
  expect(github.commits.size).toBe(commits)
  // what can be written again is saved
  editor.getJSON = getJSON
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()[ONE]).toContain('Late First **text**.'))
  expect(state()).toBe('Published')
})

it('a link goes to the website or the mailbox that was typed, and without marked words its address is the text', async () => {
  const { github } = await open(ONE)
  const editor = await editorOf()
  const body = async (act: () => unknown, address: string) => {
    act()
    await press('button[aria-label="Link"]')
    await vi.waitFor(() => expect(dialogs.confirm?.field).toBeTruthy())
    dialogs.confirm!.field!.value = address
    dialogs.confirm!.answer(true)
    await settled()
    await vi.waitFor(() => expect(state()).toBe('Changes not published'))
    await press('[data-content-save]')
    await vi.waitFor(() => expect(state()).toBe('Published'))
    return github.files()[ONE]!.split('---\n')[2]
  }
  const first = () => editor.commands.setTextSelection({ from: 1, to: 6 })
  expect(await body(first, 'bakery.example')).toBe('[First](https://bakery.example) **text**.\n')
  expect(await body(first, 'ada@bakery.example')).toContain('[First](mailto:ada@bakery.example)')
  // a place on the own website stays as it is
  for (const own of ['/about', '#top', 'two.md', '../prices.html'])
    expect(await body(first, own)).toContain(`[First](${own})`)
  const end = () => editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  expect(await body(end, 'shop.example')).toContain('**text**.[shop.example](https://shop.example)')
})

it('a block kept as source is not wrapped into a quote or a list', async () => {
  const text = '---\ntitle: A\n---\nOne.\n\n<aside>Mine</aside>\n\nLast.\n'
  const { github } = await open(ONE, undefined, { ...POSTS, [ONE]: text })
  const editor = await editorOf()
  for (const wrap of ['toggleBlockquote', 'toggleBulletList'] as const)
    editor.chain().selectAll()[wrap]().run()
  editor.commands.insertContentAt(1, 'Late ')
  await vi.waitFor(() => expect(state()).toBe('Changes not published'))
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()[ONE]).toBe(text.replace('One.', 'Late One.')))
})

it('text typed right before a language is chosen stays in its own', async () => {
  const languages = `i18n: { locales: [{ code: en, label: English }, { code: fr, label: French }], default: en }
content:
  - { name: posts, type: collection, path: posts, i18n: { scheme: fields }, fields: [{ name: title, type: string }, { name: text, type: rich-text, localized: true }] }
`
  const text =
    '---\ntitle: Bread\ntext:\n  en: |\n    English text.\n  fr: |\n    Texte français.\n---\n'
  const { github } = await open('posts/a.md', undefined, {
    '.pages.yml': languages,
    'posts/a.md': text,
  })
  const editor = await editorOf('text')
  editor.commands.insertContentAt(1, 'Late ')
  const [, french] = document.querySelectorAll<HTMLButtonElement>('nav[aria-label] button')
  french!.click()
  await vi.waitFor(() =>
    expect(document.querySelector('.ProseMirror')?.textContent).toBe('Texte français.'),
  )
  await press('[data-content-save]')
  await vi.waitFor(() =>
    expect(github.files()['posts/a.md']).toBe(text.replace('English', 'Late English')),
  )
})

/** where the drafts of the fake repository's main branch lie: its number, which a rename leaves */
const PLACE = '7\nmain\n'

/** the entry with a draft is renamed in the list */
async function renameToUno(github: ReturnType<typeof harness>['github'], name = 'uno') {
  await vi.waitFor(() =>
    expect(document.querySelector('[data-content-list]')?.textContent).toContain('Two'),
  )
  ;(await find('li:has([data-content-row-state="changed"])'))
    .querySelector<HTMLButtonElement>('[aria-haspopup]')!
    .click()
  await find('[role="menu"]')
  ;[...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    .find((each) => each.textContent === 'Rename…')!
    .click()
  await vi.waitFor(() => expect(dialogs.confirm?.field).toBeTruthy())
  dialogs.confirm!.field!.value = name
  dialogs.confirm!.answer(true)
  await vi.waitFor(() => expect(github.files()).toHaveProperty([`posts/${name.toLowerCase()}.md`]))
}

it('typing that goes on while a save jumps to a problem in another language stays in its own', async () => {
  const languages = `i18n: { locales: [{ code: en, label: English }, { code: fr, label: French }], default: en }
content:
  - { name: posts, type: collection, path: posts, i18n: { scheme: fields }, fields: [{ name: title, type: string, localized: true, required: true }, { name: text, type: rich-text, localized: true }] }
`
  await open('posts/a.md', undefined, {
    '.pages.yml': languages,
    'posts/a.md':
      '---\ntitle:\n  en: Bread\n  fr: Pain\ntext:\n  en: |\n    English text.\n  fr: |\n    Texte français.\n---\n',
  })
  const tab = (n: number) =>
    document.querySelectorAll<HTMLButtonElement>('nav[aria-label="Languages"] button')[n]!.click()
  tab(1)
  await vi.waitFor(async () => expect((await input('title.fr')).value).toBe('Pain'))
  type(await input('title.fr'), '')
  tab(0)
  await vi.waitFor(async () => expect((await input('title.en')).value).toBe('Bread'))
  const editor = await editorOf('text.en')
  await settled()
  // a disk that needs 60 ms for a draft, and ten letters a second
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  const memory = storage.value as MemoryStorage
  const write = memory.write.bind(memory)
  memory.write = async (...change: Parameters<typeof write>) => {
    await wait(60)
    return write(...change)
  }
  const letters = (async () => {
    while (!editor.isDestroyed) {
      editor.commands.insertContentAt(1, 'x')
      await wait(100)
    }
  })()
  await wait(250)
  await press('[data-content-save]')
  await find('[data-at="title.fr"]')
  await letters
  await settled()
  const french = document.querySelector('[data-at="text.fr"] .ProseMirror')
  expect(french?.textContent).toBe('Texte français.')
})

it('a draft goes along when its entry is renamed', async () => {
  const { go, github } = await open(ONE)
  type(await input('title'), 'Typed')
  go(LIST)
  await vi.waitFor(() =>
    expect(document.querySelector('[data-content-row-state="changed"]')).not.toBeNull(),
  )
  await renameToUno(github)
  await vi.waitFor(async () => expect(await drafts()).toEqual(['posts/uno.md']))
  go(at('posts/uno.md'))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Typed'))
  expect(document.querySelector('[data-content-conflict]')).toBeNull()
})

it('a rename in letter case alone takes no number, and the same name again is no rename', async () => {
  const { go, github } = await open('posts/Uno.md', undefined, {
    ...POSTS,
    'posts/Uno.md': POSTS[ONE]!,
  })
  type(await input('title'), 'Typed')
  go(LIST)
  await renameToUno(github)
  await vi.waitFor(async () => expect(await drafts()).toEqual(['posts/uno.md']))
  const names = Object.keys(github.files()).filter((path) => /uno/i.test(path))
  expect(names).toEqual(['posts/uno.md'])
  const commits = github.commits.size
  await renameToUno(github, 'UNO')
  await settled()
  expect(github.commits.size).toBe(commits)
  expect(await drafts()).toEqual(['posts/uno.md'])
})

it('the drafts are there again after the repository was renamed on GitHub', async () => {
  const { go, github } = await open(ONE)
  type(await input('title'), 'Typed')
  go(LIST)
  await vi.waitFor(async () => expect(await drafts()).toEqual([ONE]))
  github.state.full_name = 'ada/bread'
  go(at(ONE).replace('bakery', 'bread'))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Typed'))
  // another repository that takes the old name has none of them
  Object.assign(github.state, { full_name: 'ada/bakery', id: 8 })
  go(at(ONE))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('One'))
})

it('an entry whose draft another tab removed opens after it was renamed', async () => {
  const { go, github } = await open(ONE)
  type(await input('title'), 'Typed')
  go(LIST)
  await vi.waitFor(() =>
    expect(document.querySelector('[data-content-row-state="changed"]')).not.toBeNull(),
  )
  await vi.waitFor(async () => expect(await drafts()).toEqual([ONE]))
  const memory = storage.value as MemoryStorage
  await memory.write([{ store: 'settings', key: PLACE + ONE, delete: true }] as never)
  expect(await drafts()).toEqual([])
  await renameToUno(github)
  go(at('posts/uno.md'))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('One'))
  expect(await drafts()).toEqual([])
})

it('Discard of a draft whose file changed shows the file of now', async () => {
  const { go, github } = await open(ONE)
  /** the draft of an entry that `change` changed on GitHub is discarded */
  const discard = async (change: string | null) => {
    type(await input('title'), 'Mine')
    github.push({ [ONE]: change })
    // the list reads the files again
    go(LIST)
    await vi.waitFor(() =>
      expect(document.querySelector('[data-content-list]')?.textContent).toMatch(
        change ? /Theirs/ : /^(?!.*Theirs)/,
      ),
    )
    await settled()
    go(at(ONE))
    await press('[data-content-conflict] [data-autofocus]')
    expect((await input('title')).value).toBe('Mine')
    await fromMenu('[data-content-discard]')
  }
  await discard(POSTS[ONE]!.replace('One', 'Theirs'))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Theirs'))
  expect(state()).toBe('Published')
  await vi.waitFor(async () => expect(await drafts()).toEqual([]))
  await discard(null)
  await vi.waitFor(() => expect(document.body.textContent).toContain('not in the repository'))
  await vi.waitFor(async () => expect(await drafts()).toEqual([]))
})

it('a new entry in another tab has a draft of its own, and is found again once that tab is closed', async () => {
  const memory = storage.value as MemoryStorage
  const OTHER = 'new:posts\n'
  const kept = { entry: OTHER, values: { title: 'Of the other tab' }, files: [], at: 1 }
  await memory.write([{ store: 'settings', key: PLACE + OTHER, value: kept }] as never)
  let taken = true
  const locks = {
    request: async (name: string, _: unknown, run: (lock: object | null) => unknown) =>
      run(taken && name.endsWith(OTHER) ? null : { name }),
  }
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  try {
    const { go } = await open('')
    expect((await input('title')).value).toBe('')
    type(await input('title'), 'Of this tab')
    go(LIST)
    await vi.waitFor(async () => expect(await drafts()).toHaveLength(2))
    expect(await memory.all('settings')).toContainEqual(kept)
    go(at(''))
    await vi.waitFor(async () => expect((await input('title')).value).toBe('Of this tab'))
    await press('[data-content-save]')
    await vi.waitFor(() => expect(state()).toBe('Published'))
    taken = false
    go(LIST)
    await find('[data-content-list]')
    go(at(''))
    await vi.waitFor(async () => expect((await input('title')).value).toBe('Of the other tab'))
  } finally {
    Reflect.deleteProperty(navigator, 'locks')
  }
})

it('a new entry that was saved is still open after another token was given', async () => {
  const { github } = await open('')
  type(await input('title'), 'Fresh')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(location.hash).toContain('fresh.md'))
  type(await input('title'), 'Fresher')
  github.fail(/./, { status: 401 })
  await press('[data-content-save]')
  await signIn()
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Fresher'))
})

it('the drafts of a language without a file and of a duplicate go along with a rename', async () => {
  const languages = `i18n: { locales: [{ code: en, label: English }, { code: fr, label: French }], default: en }
content:
  - { name: posts, type: collection, path: posts, i18n: { scheme: files, path: { type: filename, position: suffix, separator: ., default: omit } }, fields: [{ name: title, type: string }] }
`
  const files = {
    '.pages.yml': languages,
    'posts/a.md': '---\ntitle: Bread\n---\n',
    'posts/b.md': '---\ntitle: Two\n---\n',
  }
  const { go, github } = await open('', '&at=posts&from=posts/a.md', files)
  type(await input('title'), 'A copy')
  go(at('posts/a.fr.md'))
  await press('[data-content-create]')
  type(await input('title'), 'Pain')
  go(LIST)
  await vi.waitFor(async () => expect(await drafts()).toHaveLength(2))
  await renameToUno(github)
  await vi.waitFor(async () =>
    expect((await drafts()).sort()).toEqual([
      expect.stringMatching(/^new:posts\nposts\/uno\.md\n/),
      'posts/uno.fr.md',
    ]),
  )
  go(at('posts/uno.fr.md'))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Pain'))
  go(at('', '&at=posts&from=posts/uno.md'))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('A copy'))
})

it('a number box with something else in it is not saved as empty', async () => {
  const { github } = await open('posts/a.md', undefined, {
    '.pages.yml':
      'content: [{ name: posts, type: collection, path: posts, fields: [{ name: title, type: string }, { name: price, type: number }] }]\n',
    'posts/a.md': '---\ntitle: Bread\nprice: 4\n---\n',
  })
  const price = await input('price')
  // what a browser has for "4-", which jsdom does not know
  Object.defineProperty(price, 'validity', { value: { badInput: true } })
  type(price, '')
  await vi.waitFor(() => expect(state()).toBe('Changes not published'))
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('1 field needs attention.'))
  expect(document.querySelector('[data-at="price"]')!.textContent).toContain('not a number')
  expect(github.files()['posts/a.md']).toContain('price: 4')
})

it('a problem is tied to its date and to its rich text', async () => {
  await open('posts/a.md', undefined, {
    '.pages.yml':
      'content: [{ name: posts, type: collection, path: posts, fields: [{ name: day, type: date, required: true }, { name: body, type: rich-text, required: true }] }]\n',
    'posts/a.md': '---\nday: 2026-01-01\n---\nText.\n',
  })
  const day = await input('day')
  expect(document.querySelector<HTMLLabelElement>('[data-at="day"] label')!.control).toBe(day)
  type(day, '')
  day.dispatchEvent(new Event('change', { bubbles: true }))
  ;(await editorOf()).commands.clearContent(true)
  await vi.waitFor(() => expect(state()).toBe('Changes not published'))
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('2 fields need attention.'))
  for (const box of [day, await find('[data-at="body"] .ProseMirror')])
    await vi.waitFor(() =>
      expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent).toBe(
        'Fill in this field.',
      ),
    )
  expect(day.getAttribute('aria-invalid')).toBe('true')
})

it('a duplicate opened by its address has the text of its entry', async () => {
  await open('', `&at=posts&from=${encodeURIComponent(ONE)}`)
  expect((await input('title')).value).toBe('One')
})

it('a duplicate and a new entry have drafts of their own', async () => {
  const { go } = await open('')
  type(await input('title'), 'Half written')
  const copy = `${at('')}&from=${encodeURIComponent(ONE)}`
  go(LIST)
  await vi.waitFor(() =>
    expect(document.querySelector('[data-content-list]')?.textContent).toContain('Two'),
  )
  go(copy)
  await vi.waitFor(async () => expect((await input('title')).value).toBe('One'))
  type(await input('title'), 'A copy')
  go(at(''))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Half written'))
  go(copy)
  await vi.waitFor(async () => expect((await input('title')).value).toBe('A copy'))
})

it('a new entry takes the next name when another person has its own', async () => {
  const { github } = await open('')
  type(await input('title'), 'Fresh')
  const today = new Date().toLocaleDateString('sv')
  const path = `posts/${today}-fresh.md`
  github.push({ [path]: 'Theirs' })
  await press('[data-content-save]')
  await vi.waitFor(() => expect(location.hash).toContain('fresh-2.md'))
  expect(github.files()[path]).toBe('Theirs')
  expect(github.files()[`posts/${today}-fresh-2.md`]).toContain('title: Fresh')
  expect(document.querySelector('[data-content-conflict]')).toBeNull()
})

it('the next name gets what was published, not what was typed since', async () => {
  const { github } = await open('')
  type(await input('title'), 'Fresh')
  const today = new Date().toLocaleDateString('sv')
  const end = await saveSlowly()
  type(await input('title'), 'Private notes')
  github.push({ [`posts/${today}-fresh.md`]: 'Theirs' })
  end()
  const own = `posts/${today}-fresh-2.md`
  await vi.waitFor(() => expect(github.files()).toHaveProperty([own]))
  expect(github.files()[own]).toContain('title: Fresh\n')
  expect(JSON.stringify(github.files())).not.toContain('Private')
  await vi.waitFor(() => expect(state()).toBe('Changes not published'))
  expect((await input('title')).value).toBe('Private notes')
})

it('a picture that was replaced by one with a longer name is not saved', async () => {
  const { github } = await open(ONE)
  const editor = await editorOf()
  // jsdom has no places
  editor.view.posAtCoords = () => ({ pos: 0, inside: -1 })
  editor.view.coordsAtPos = () => ({ left: 0, right: 0, top: 0, bottom: 0 })
  for (const name of ['photo.jpg', 'photo.jpg.webp']) {
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    const files = [new File([name], name, { type: 'image/png' })]
    Object.assign(drop, { dataTransfer: { files, getData: () => '', types: ['Files'] } })
    editor.view.dom.dispatchEvent(drop)
    await vi.waitFor(() => expect(editor.getHTML()).toContain(name))
  }
  await settled()
  type(await asMarkdown(), '![](/assets/photo.jpg.webp)\n')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('Published'))
  expect(github.files()).toHaveProperty(['public/assets/photo.jpg.webp'])
  expect(github.files()).not.toHaveProperty(['public/assets/photo.jpg'])
})

it('a text that should be in several languages in one file is shown and not changed', async () => {
  const { github } = await open(ONE, undefined, {
    ...POSTS,
    '.pages.yml': `i18n: { locales: [en, fr], default: en }
content:
  - name: posts
    type: collection
    path: posts
    i18n: { scheme: fields }
    fields: [{ name: title, type: string }, { name: body, type: rich-text, localized: true }]
`,
  })
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain('This field cannot be changed here.'),
  )
  expect(document.querySelector('[data-at^="body"] output')!.textContent).toContain('First')
  expect(document.querySelector('.ProseMirror')).toBeNull()
  type(await input('title'), 'Uno')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()[ONE]).toBe(POSTS[ONE]!.replace('One', 'Uno')))
})

it('a text file keeps its Windows line ends', async () => {
  const text = 'one\r\ntwo\r\nthree\r\n'
  const { github } = await open('robots.txt', '&at=robots', {
    '.pages.yml': 'content: [{ name: robots, type: file, path: robots.txt }]\n',
    'robots.txt': text,
  })
  const area = await find<HTMLTextAreaElement>('[data-content-entry] textarea')
  type(area, area.value.replace('two', 'TWO'))
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()['robots.txt']).toBe(text.replace('two', 'TWO')))
  await vi.waitFor(() => expect(state()).toBe('Published'))
})

it('Save draft, Publish, Update and Take off set the draft field, and nothing changed is nothing to do', async () => {
  const { github } = await open('')
  expect(state()).toBe('Only on this device')
  await vi.waitFor(async () => expect(document.activeElement).toBe(await input('title')))
  expect(document.querySelector('[data-at="draft"]')).toBeNull()
  type(await input('title'), 'Fresh')
  const file = () =>
    Object.entries(github.files()).find(([path]) => path.endsWith('-fresh.md'))?.[1]
  await press('[data-content-save-draft]')
  await vi.waitFor(() => expect(state()).toBe('Draft saved'))
  expect(file()).toContain('draft: true')
  expect(document.querySelector('[data-content-steps]')).toBeNull()

  const publish = await find<HTMLButtonElement>('[data-content-save]')
  expect(publish.textContent).toBe('Publish')
  // there before its words, or they are not read
  const said = await find('[data-content-step-said]')
  expect(said.textContent!.trim()).toBe('')
  publish.click()
  await vi.waitFor(() => expect(state()).toBe('Published'))
  expect(said.isConnected).toBe(true)
  expect(said.textContent!.trim()).toBe('Saved')
  expect(file()).toContain('draft: false')
  expect((await find('[data-content-steps]')).dataset.contentSteps).toBe('saved')
  expect(publish.textContent).toBe('Update')
  expect(publish.disabled).toBe(true)

  const commits = github.commits.size
  dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }))
  await settled()
  expect(github.commits.size).toBe(commits)
  await fromMenu('[data-content-take-off]')
  await vi.waitFor(() => expect(state()).toBe('Draft saved'))
  expect(file()).toContain('draft: true')
})

it('a publishing that failed leaves a draft a draft', async () => {
  const { github } = await open('posts/2026-02-02-two.md')
  expect(state()).toBe('Draft')
  type(await input('title'), '')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('1 field needs attention.'))
  type(await input('title'), 'Two')
  expect(state()).toBe('Draft')
  expect(github.files()['posts/2026-02-02-two.md']).toContain('draft: true')
})

it('words of a list are written in one field, moved with the arrow keys, and saved as they stand', async () => {
  const { github } = await open('posts/a.md', undefined, {
    '.pages.yml':
      'content: [{ name: posts, type: collection, path: posts, fields: [{ name: title, type: string }, { name: tags, label: Tags, type: string, list: true }, { name: body, type: rich-text }] }]\n',
    'posts/a.md': '---\ntitle: Bread\ntags: [rye]\n---\nText.\n',
  })
  const box = await input('tags')
  const words = () =>
    [...document.querySelectorAll('[data-at="tags"] bdi')].map((each) => each.textContent)
  const key = (target: Element, name: string) => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
    )
    flushSync()
  }
  type(box, 'oat')
  key(box, 'Enter')
  type(box, 'gone')
  key(box, ',')
  expect(words()).toEqual(['rye', 'oat', 'gone'])
  key(box, 'Backspace')
  key(document.querySelector('[data-at="tags[1]"] button')!, 'ArrowLeft')
  expect(words()).toEqual(['oat', 'rye'])
  // several that were pasted
  type(box, ' white bread, buns，烘焙、')
  key(box, 'Enter')
  expect(words()).toEqual(['oat', 'rye', 'white bread', 'buns', '烘焙'])
  // still in the box when the entry is saved
  type(box, 'spelt')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('Published'))
  expect(github.files()['posts/a.md']).toMatch(/oat[\s\S]*rye[\s\S]*spelt/)
})

it('a picture that is dropped into the text goes with the next save, and Undo takes it out', async () => {
  const { github } = await open(ONE)
  const editor = await editorOf()
  const file = new File([new Uint8Array([137, 80])], 'oven.png', { type: 'image/png' })
  // jsdom has no places
  editor.view.posAtCoords = () => ({ pos: 0, inside: -1 })
  editor.view.coordsAtPos = () => ({ left: 0, right: 0, top: 0, bottom: 0 })
  const drop = new Event('drop', { bubbles: true, cancelable: true })
  Object.assign(drop, { dataTransfer: { files: [file], getData: () => '', types: ['Files'] } })
  editor.view.dom.dispatchEvent(drop)
  expect(drop.defaultPrevented).toBe(true)
  await vi.waitFor(() => expect(editor.getHTML()).toContain('oven.png'))
  await press('[aria-label="Undo"]')
  expect(editor.getHTML()).not.toContain('oven.png')
  await press('[aria-label="Redo"]')
  await settled()
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()[ONE]).toContain('![](/assets/oven.png)'))
  expect(github.files()).toHaveProperty(['public/assets/oven.png'])
})

it('the fields beside the text stand in groups called by what is in them', async () => {
  await open('posts/a.md', undefined, {
    '.pages.yml':
      'content: [{ name: posts, type: collection, path: posts, fields: [{ name: title, type: string }, { name: about, label: Summary, type: text }, { name: found, label: Search result, type: text }, { name: price, label: Price, type: number, required: true }, { name: body, type: rich-text }] }]\n',
    'posts/a.md': '---\ntitle: Bread\n---\nText.\n',
  })
  const groups = [...document.querySelectorAll<HTMLDetailsElement>('aside details')]
  expect(groups.map((each) => each.querySelector('summary')!.textContent)).toEqual([
    'Summary and Search result',
    'Price',
    'File',
  ])
  // one with an empty field that is required is open
  expect(groups.map((each) => each.open)).toEqual([false, true, false])
})

it('a draft another tab wrote meanwhile stays when this tab only looked', async () => {
  const memory = storage.value as MemoryStorage
  const { go } = await open(ONE)
  type(await input('title'), 'Mine')
  go(LIST)
  await vi.waitFor(async () => expect(await drafts()).toEqual([ONE]))
  go(at(ONE))
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Mine'))
  const key = PLACE + ONE
  const [mine] = await memory.all<{ values: object }>('settings', key)
  const value = { ...mine, values: { ...mine!.values, title: 'Of the other tab' } }
  await memory.write([{ store: 'settings', key, value }] as never)
  go(LIST)
  await find('[data-content-list]')
  await settled()
  expect(await memory.all('settings', key)).toEqual([value])
})

it('a save leaves the newer draft another tab wrote of the same article', async () => {
  const memory = storage.value as MemoryStorage
  const { github, go } = await open(ONE)
  type(await input('title'), 'Mine')
  await vi.waitFor(async () => expect(await drafts()).toEqual([ONE]))
  const key = PLACE + ONE
  const [mine] = await memory.all<{ at: number; values: object }>('settings', key)
  const values = { ...mine!.values, title: 'Of the other tab' }
  const value = { ...mine, at: mine!.at + 1, values }
  await memory.write([{ store: 'settings', key, value }] as never)
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()[ONE]).toContain('title: Mine'))
  go(LIST)
  await vi.waitFor(() =>
    expect(document.querySelector('[data-content-row-state="changed"]')).not.toBeNull(),
  )
  expect(await memory.all('settings', key)).toEqual([value])
})

it('a save to a repository that took the name of the open one is refused, and nothing typed is lost', async () => {
  const { github } = await open(ONE)
  type(await input('title'), 'Mine')
  github.state.id = 8
  await press('[data-content-save]')
  await vi.waitFor(() => expect(notices).toHaveLength(1))
  expect(github.files()[ONE]).toBe(POSTS[ONE])
  expect((await input('title')).value).toBe('Mine')
  await vi.waitFor(async () => expect(await drafts()).toEqual([ONE]))
})

it('a file that is a list stays one, whatever its fields are called', async () => {
  const { github } = await open('team.json', '&at=team', {
    '.pages.yml':
      'content: [{ name: team, type: file, path: team.json, list: true, fields: [{ name: title, type: string }, { name: draft, type: boolean }, { name: body, type: rich-text }] }]\n',
    'team.json': '[{ "title": "Ada" }]\n',
  })
  expect(document.querySelector('textarea.title')).toBeNull()
  type(await input('[0].title'), 'Bea')
  await press('[data-content-save]')
  await vi.waitFor(() =>
    expect(JSON.parse(github.files()['team.json'] as string)).toEqual([{ title: 'Bea' }]),
  )
})

it('a new entry keeps the file name that was typed, and opens as the saved one while its save runs', async () => {
  const { go, github } = await open('', undefined, {
    ...POSTS,
    '.pages.yml': POSTS['.pages.yml']!.replace(
      'posts\n    view',
      'posts\n    filename: { field: create }\n    view',
    ),
  })
  type(await find<HTMLInputElement>('[data-content-file] input'), 'our-rye')
  type(await input('title'), 'Rye')
  const reopen = async () => {
    go(LIST)
    const [row] = await vi.waitFor(() => {
      const rows = [...document.querySelectorAll<HTMLAnchorElement>('[data-content-row]')]
      expect(rows[0]?.textContent).toBe('Rye')
      return rows
    })
    go(row!.getAttribute('href')!)
  }
  await reopen()
  expect((await find<HTMLInputElement>('[data-content-file] input')).value).toBe('our-rye')
  const end = await saveSlowly()
  await reopen()
  end()
  await vi.waitFor(() => expect(github.files()['posts/our-rye.md']).toContain('title: Rye'))
  expect((await input('title')).value).toBe('Rye')
  expect(state()).toBe('Published')
  expect(location.hash).toContain('our-rye.md')
})

it('a draft mark that is required is said for an article that is published at once', async () => {
  const files = {
    '.pages.yml': POSTS['.pages.yml']!.replace(
      'type: boolean }\n      - { name: image',
      'type: boolean, required: true }\n      - { name: image',
    ),
    [ONE]: POSTS[ONE]!,
  }
  const { github } = await open('', `&at=posts&from=${ONE}`, files)
  type(await input('title'), 'A copy')
  await press('[data-content-save]')
  await vi.waitFor(() => expect(state()).toBe('Published'))
  const copy = Object.entries(github.files()).find(([path]) => path.endsWith('-a-copy.md'))
  expect(copy![1]).toContain('draft: false')
})

it('a conflict names what differs in every language and in fields nobody configured', async () => {
  const file = (en: string, fr: string, more = '') =>
    `---\ntitle: Bread\ntext:\n  en: ${en}\n  fr: ${fr}\n${more}---\n`
  const { github } = await open('posts/a.md', undefined, {
    '.pages.yml': `i18n: { locales: [{ code: en, label: English }, { code: fr, label: French }], default: en }
content:
  - { name: posts, type: collection, path: posts, i18n: { scheme: fields }, fields: [{ name: title, label: Title, type: string }, { name: text, label: Text, type: rich-text, localized: true }] }
`,
    'posts/a.md': file('Bread', 'Pain'),
  })
  github.push({ 'posts/a.md': file('Bread', 'Brioche', 'layout: wide\n') })
  type(await input('title'), 'Mine')
  await press('[data-content-save]')
  const dialog = await find('[data-content-conflict]')
  const said = [...dialog.querySelectorAll('.value')].map((each) => each.textContent!.trim())
  expect(said).toEqual([
    'TitleMine',
    'Text (French)Pain',
    'layout–',
    'TitleBread',
    'Text (French)Brioche',
    'layoutwide',
  ])
})

it('a token that may not write is asked for anew, and what was typed is there again', async () => {
  const { github } = await open(ONE)
  type(await input('title'), 'Mine')
  const { fetch } = globalThis
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
    init?.method && !url.endsWith('/graphql')
      ? Response.json({ message: 'Resource not accessible' }, { status: 403 })
      : fetch(url, init),
  )
  await press('[data-content-save]')
  expect((await find('[data-content-failure]')).textContent).toContain('lacks a permission')
  vi.stubGlobal('fetch', fetch)
  await signIn()
  await vi.waitFor(async () => expect((await input('title')).value).toBe('Mine'))
  await press('[data-content-save]')
  await vi.waitFor(() => expect(github.files()[ONE]).toContain('title: Mine'))
})
