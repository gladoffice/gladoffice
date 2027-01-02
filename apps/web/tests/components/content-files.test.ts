// SPDX-License-Identifier: Apache-2.0
// Files and a document of Docs become articles (docs/spec/site-content.md, 12).
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryStorage } from '../../../../packages/platform/tests/memory-storage'
import { handed } from '../../src/lib/handed-article.svelte'
import { find, harness, POSTS, signIn, type } from './content-harness.svelte'

const storage = vi.hoisted(() => ({ value: undefined as unknown }))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform')>()),
  IndexedDbStorage: function () {
    return storage.value
  },
}))
/** the editors: what each file is in Markdown, or why it does not open */
const markdown = vi.hoisted(() => ({ value: {} as Record<string, string | undefined> }))
vi.mock('../../src/convert/runner', () => ({
  convertFiles: async ([{ file, choice }]: {
    file: File
    choice: { target: { ext: string } }
  }[]) => {
    const text = markdown.value[file.name]
    return text === undefined
      ? { files: [], skipped: [{ name: file.name, reason: 'This file does not open.' }] }
      : {
          files: [{ name: `x.${choice.target.ext}`, bytes: new TextEncoder().encode(text) }],
          skipped: [],
        }
  },
}))

beforeEach(() => {
  storage.value = new MemoryStorage()
  markdown.value = {}
})
let site: ReturnType<typeof harness> | undefined
afterEach(async () => {
  await site?.stop()
  site = undefined
  handed.file = undefined
})
const LIST = '#/content?repository=ada/bakery&at=posts'

const REL = 'http://schemas.openxmlformats.org'
function word(name: string, body = '') {
  const parts = {
    '[Content_Types].xml': `<Types xmlns="${REL}/package/2006/content-types"/>`,
    '_rels/.rels': `<Relationships xmlns="${REL}/package/2006/relationships"><Relationship Id="a" Type="${REL}/officeDocument/2006/relationships/officeDocument" Target="document.xml"/></Relationships>`,
    'document.xml': `<w:document xmlns:w="${REL}/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  }
  const bytes = zipSync(
    Object.fromEntries(Object.entries(parts).map(([part, text]) => [part, strToU8(text)])),
  )
  return new File([bytes as BlobPart], name)
}
function drop(files: File[], on: string) {
  const event = new Event('drop', { bubbles: true, cancelable: true })
  Object.assign(event, { dataTransfer: { files, types: ['Files'] } })
  document.querySelector(on)!.dispatchEvent(event)
  return event
}
const rows = (state: string) => [
  ...document.querySelectorAll<HTMLElement>(`[data-content-added="${state}"]`),
]
const settled = (ready: number, failed = 0) =>
  vi.waitFor(() => expect([rows('ready').length, rows('failed').length]).toEqual([ready, failed]))
const titles = () =>
  rows('ready').map((row) => row.querySelector<HTMLInputElement>('[data-at="title"] input')!.value)
const press = async (selector: string) => {
  const button = await find<HTMLButtonElement>(selector)
  await vi.waitFor(() => expect(button.disabled).toBe(false))
  button.click()
}

async function open(files: Record<string, string> = POSTS) {
  site = harness(files)
  site.go(LIST)
  await signIn()
  await find('[data-content-add-files]')
  return site
}

it('files dropped on the list become drafts, all saved with their pictures as one commit', async () => {
  const { github } = await open()
  const commits = github.commits.size
  markdown.value = { 'rye.docx': '# Rye\n\n![A loaf](data:image/png;base64,iVBORw0KGgo=)\n' }
  const red = '<w:p><w:r><w:rPr><w:color w:val="FF0000"/></w:rPr></w:r></w:p>'
  const files = [
    word('rye.docx', red),
    word('broken.docx'),
    new File(['---\ntitle: Salt\nlayout: x\n---\nFine.\n'], 'salt.md'),
    new File([''], 'notes.pdf'),
  ]
  expect(drop(files, '[data-content-list]').defaultPrevented).toBe(true)
  await settled(2, 2)
  expect(titles()).toEqual(['Rye', 'Salt'])
  expect(rows('ready')[0]!.textContent).toContain('Left out: text colors.')
  expect(rows('ready')[1]!.textContent).toContain('details without a field here (layout)')
  expect(rows('failed')[0]!.textContent).toContain('This file does not open.')
  expect(github.commits.size).toBe(commits)

  await press('[data-content-save-drafts]')
  await vi.waitFor(() => expect(github.commits.size).toBe(commits + 1))
  const all = github.files()
  const rye = Object.keys(all).find((path) => path.endsWith('rye.md'))!
  expect(all[rye]).toMatch(
    /^---\ntitle: Rye\ndate: [\d-]+\ndraft: true\n---\n\n!\[A loaf\]\(\/assets\/rye-1\.png\)\n$/,
  )
  expect(all).toHaveProperty(['public/assets/rye-1.png'])
  // those that failed stay until they are taken away
  await settled(0, 2)
})

it('a name that is taken is asked about, and replacing keeps the date and the state', async () => {
  const { github } = await open({
    ...POSTS,
    '.pages.yml': POSTS['.pages.yml']!.replace(
      '    view:',
      "    filename: '{primary}.md'\n    view:",
    ),
    'posts/one.md': '---\ntitle: One\ndate: 2020-01-01\nfeatured: true\n---\nOld.\n',
  })
  drop([new File(['# One\n\nNew.\n'], 'one.md')], '[data-content-list]')
  await settled(1)
  expect((await find('[data-content-added-path]')).textContent).toBe('posts/one-2.md')
  ;(await find('[data-content-replace]')).click()
  await vi.waitFor(() =>
    expect(document.querySelector('[data-content-added-path]')!.textContent).toBe('posts/one.md'),
  )
  await press('[data-content-save-drafts]')
  await vi.waitFor(() =>
    expect(github.files()['posts/one.md']).toBe(
      '---\ntitle: One\ndate: 2020-01-01\nfeatured: true\n---\nNew.\n',
    ),
  )
})

it('leave to replace holds for one article as it was, and is asked for again after any change', async () => {
  const theirs = '---\ntitle: One\n---\nTheirs.\n'
  const { github } = await open({
    ...POSTS,
    '.pages.yml': POSTS['.pages.yml']!.replace(
      '    view:',
      "    filename: '{primary}.md'\n    view:",
    ),
    'posts/one.md': '---\ntitle: One\n---\nOld.\n',
    'posts/two.md': '---\ntitle: Two\n---\nOld.\n',
  })
  drop([new File(['# One\n\nNew.\n'], 'one.md')], '[data-content-list]')
  await settled(1)
  const path = () => document.querySelector('[data-content-added-path]')!.textContent
  const replace = () => document.querySelector<HTMLInputElement>('[data-content-replace]')!
  const title = () => rows('ready')[0]!.querySelector<HTMLInputElement>('[data-at="title"] input')!
  await find('[data-content-replace]')
  replace().click()
  await vi.waitFor(() => expect(path()).toBe('posts/one.md'))
  // another title is another article
  type(title(), 'Two')
  await vi.waitFor(() => expect(path()).toBe('posts/two-2.md'))
  expect(replace().checked).toBe(false)
  type(title(), 'One')
  await vi.waitFor(() => expect(path()).toBe('posts/one-2.md'))
  expect(replace().checked).toBe(false)
  replace().click()
  await vi.waitFor(() => expect(path()).toBe('posts/one.md'))

  github.push({ 'posts/one.md': theirs })
  await press('[data-content-publish-all]')
  await vi.waitFor(() => expect(path()).toBe('posts/one-2.md'))
  expect(replace().checked).toBe(false)
  expect(github.files()['posts/one.md']).toBe(theirs)
  replace().click()
  await vi.waitFor(() => expect(path()).toBe('posts/one.md'))
  await press('[data-content-publish-all]')
  await vi.waitFor(() => expect(github.files()['posts/one.md']).toContain('New.'))
})

it('an article that is replaced is asked for the required field it lacks itself', async () => {
  const { github } = await open({
    ...POSTS,
    '.pages.yml': POSTS['.pages.yml']!.replace(
      '      - { name: featured',
      '      - { name: place, label: Place, type: string, required: true }\n      - { name: featured',
    ).replace('    view:', "    filename: '{primary}.md'\n    view:"),
    'posts/one.md': '---\ntitle: One\n---\nOld.\n',
  })
  drop([new File(['# One\n\nNew.\n'], 'one.md')], '[data-content-list]')
  await settled(1)
  ;(await find('[data-content-replace]')).click()
  await press('[data-content-publish-all]')
  type((await find('[data-at="place"] input')) as HTMLInputElement, 'Bern')
  await press('[data-content-publish-all]')
  await vi.waitFor(() => expect(github.files()['posts/one.md']).toContain('place: Bern'))
})

it('a required field that is empty is asked for, and the others are saved without it', async () => {
  const { github } = await open({
    ...POSTS,
    '.pages.yml': POSTS['.pages.yml']!.replace(
      '      - { name: featured',
      '      - { name: place, label: Place, type: string, required: true }\n      - { name: featured',
    ),
  })
  const commits = github.commits.size
  const text = (place: string) => `---\ntitle: T${place}\n${place && `place: ${place}\n`}---\nx\n`
  drop([new File([text('')], 'a.md'), new File([text('Rome')], 'b.md')], '[data-content-list]')
  await settled(2)
  expect(document.body.textContent).toContain('1 article lacks something')
  await press('[data-content-publish-all]')
  await settled(1)
  expect(github.commits.size).toBe(commits + 1)
  type(rows('ready')[0]!.querySelector<HTMLInputElement>('[data-at="place"] input')!, 'Bern')
  await press('[data-content-publish-all]')
  await vi.waitFor(() => expect(github.commits.size).toBe(commits + 2))
  expect(Object.values(github.files()).join()).toContain('place: Bern')
  await vi.waitFor(() => expect(location.hash).not.toContain('add='))
})

it('an article of the list opens as any other, and what was changed there is saved', async () => {
  const { github } = await open()
  drop([new File(['# Rye\n\nDark.\n'], 'rye.md')], '[data-content-list]')
  await settled(1)
  location.hash = (await find('[data-content-added-open]')).getAttribute('href')!
  const title = await find<HTMLTextAreaElement>('textarea.title')
  await vi.waitFor(() => expect(title.value).toBe('Rye'))
  type(title, 'Dark rye')
  location.hash = (await find('[data-content-back]')).getAttribute('href')!
  await settled(1)
  await vi.waitFor(() => expect(titles()).toEqual(['Dark rye']))
  await press('[data-content-publish-all]')
  await vi.waitFor(() => expect(Object.values(github.files()).join()).toContain('title: Dark rye'))
})

it('a document of Docs waits for the website, and goes where articles are', async () => {
  markdown.value = { 'Rye.docx': '# Rye\n\nDark.\n' }
  handed.file = word('Rye.docx')
  site = harness()
  expect((await find('[data-content-handed]')).textContent).toContain('“Rye.docx”')
  await signIn()
  location.hash = (await find('[data-content-repositories] a')).getAttribute('href')!
  await settled(1)
  expect(titles()).toEqual(['Rye'])
  expect(location.hash).toContain('at=posts')
  expect(handed.file).toBeUndefined()
})
