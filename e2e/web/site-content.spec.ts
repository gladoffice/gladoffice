// SPDX-License-Identifier: Apache-2.0
// The content manager for a published website (docs/spec/site-content.md, 1), with GitHub's API
// answered by the test.
import { expect, test, type Page } from '@playwright/test'
import { join } from 'node:path'
import { fakeContent, GITHUB_TOKEN } from '../../packages/site-content/tests/fake-content'
import { chooseFileCommand, editor, fallbackFileApis, openFile, repoRoot } from './helpers'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'Authorization, Content-Type, X-GitHub-Api-Version',
  'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE',
}
const ONE = 'posts/2026-01-01-one.md'
const FILES = {
  '.pages.yml': `media: { input: public/assets, output: /assets }
content:
  - name: posts
    label: Posts
    type: collection
    path: posts
    fields:
      - { name: title, label: Title, type: string, required: true }
      - { name: image, label: Picture, type: image }
      - { name: body, label: Text, type: rich-text }
`,
  [ONE]: '---\ntitle: One\n---\nFirst text.\n',
  'src/styles/article.css': '.article { color: rgb(1, 2, 3) }',
}

async function signIn(page: Page) {
  await page.locator('[data-publish-token]').fill(GITHUB_TOKEN)
  await page.locator('[data-content-connect]').click()
}
async function open(page: Page, files: Record<string, string> = FILES, shows = 'list') {
  const github = await play(page, files)
  await page.goto('/#/content?repository=ada/bakery')
  await signIn(page)
  await expect(page.locator(`[data-content-${shows}]`)).toBeVisible()
  return github
}
/** GitHub, answered by the test */
async function play(page: Page, files: Record<string, string>) {
  const github = fakeContent(files)
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const { authorization } = await request.allHeaders()
    const answer = await github.fetch(request.url(), {
      method: request.method(),
      headers: { authorization: authorization! },
      body: request.postData(),
    })
    return route.fulfill({
      status: answer.status,
      headers: { ...CORS, 'content-type': 'application/json' },
      body: Buffer.from(await answer.arrayBuffer()),
    })
  })
  return github.github
}
// in WebKit a request of a page with a service worker passes the route and reaches GitHub
test.use({ serviceWorkers: 'block' })

const state = (page: Page) => page.locator('[data-content-state]')

test('an article is written with a picture and saved as one commit', async ({ page }) => {
  const github = await open(page)
  await page.locator('[data-content-new]').click()
  await page.locator('[data-at="title"] textarea').fill('Fresh bread')
  await page.locator('[data-content-cover]').click()
  const chooser = page.waitForEvent('filechooser')
  await page.locator('dialog [data-content-upload]').click()
  const buffer = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  )
  await (await chooser).setFiles({ name: 'loaf.png', mimeType: 'image/png', buffer })
  await expect(page.locator('[data-at="image"] img')).toBeVisible()
  const text = page.locator('[data-at="body"] .ProseMirror')
  await text.click()
  await expect(text).toBeFocused()
  await page.keyboard.type('Warm and ')
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.type('good')
  await expect(text.locator('strong')).toHaveText('good')

  await page.locator('[data-content-preview-switch]').click()
  const shown = page.frameLocator('[data-content-preview]')
  await expect(shown.getByText('Warm and good')).toBeVisible()

  const commits = github.commits.size
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page).toHaveURL(/fresh-bread/)
  await expect(state(page)).toHaveText('Published')
  expect(github.commits.size).toBe(commits + 1)
  const files = github.files()
  const path = Object.keys(files).find((each) => each.includes('fresh-bread'))!
  expect(files[path]).toContain('Warm and **good**')
  expect(files[path]).toContain('image: /assets/loaf.png')
  expect(files[ONE]).toBe(FILES[ONE])
})

const DRAFTS = {
  ...FILES,
  '.pages.yml': FILES['.pages.yml'].replace(
    '      - { name: image',
    '      - { name: date, label: Date, type: date }\n      - { name: draft, label: Draft, type: boolean }\n      - { name: image',
  ),
}
const fixture = (name: string) => join(repoRoot, 'fixtures/docs', name)
const added = (page: Page) => page.locator('[data-content-added="ready"]')

test('files become drafts with their pictures, all in one commit', async ({ page }) => {
  // Docs converts two files
  test.slow()
  const github = await open(page, DRAFTS)
  const chooser = page.waitForEvent('filechooser')
  await page.locator('[data-content-add-files]').click()
  await (
    await chooser
  ).setFiles([fixture('06-images-inline.docx'), fixture('12-footnotes-endnotes.docx')])
  await expect(added(page)).toHaveCount(2, { timeout: 120_000 })
  await added(page).first().locator('[data-at="title"] input').fill('With pictures')
  const commits = github.commits.size
  await page.locator('[data-content-save-drafts]').click()
  await expect(page.locator('[data-content-row]')).toHaveCount(3)
  expect(github.commits.size).toBe(commits + 1)
  const files = github.files()
  const pictures = files[Object.keys(files).find((path) => path.includes('with-pictures'))!]!
  expect(pictures).toContain('title: With pictures')
  expect(pictures).toContain('draft: true')
  const shown = [...pictures.matchAll(/\]\(\/assets\/([^)]+)\)/g)].map(([, name]) => name)
  expect(shown.length).toBeGreaterThan(0)
  for (const name of shown) expect(files).toHaveProperty([`public/assets/${name}`])
  expect(Object.values(files).some((text) => /\[\^1\][^]*\n\[\^1\]: /.test(text))).toBe(true)
})

test('a document open in Docs is published as an article', async ({ page }) => {
  // the document is opened, and then converted
  test.slow()
  await fallbackFileApis(page)
  const github = await play(page, DRAFTS)
  await page.goto('/')
  await openFile(page, fixture('12-footnotes-endnotes.docx'))
  const start = page.locator('[data-content-handed]')
  await chooseFileCommand(await editor(page, 'docs'), 'file.publish-article', start)
  await expect(start).toContainText('12-footnotes-endnotes.docx')
  await signIn(page)
  await page.locator('[data-content-repositories] a').first().click()
  await expect(added(page)).toHaveCount(1, { timeout: 120_000 })
  await page.locator('[data-content-publish-all]').click()
  await expect(page.locator('[data-content-row]')).toHaveCount(2)
  const texts = Object.values(github.files())
  expect(texts.some((text) => /\[\^1\][^]*\n\[\^1\]: /.test(text))).toBe(true)
})

test('a website without .pages.yml opens with what was found', async ({ page }) => {
  const toml = '+++\ntitle = "Rye"\ndate = 2026-01-02\n+++\n\nWarm.\n'
  const files = { 'content/blog/rye.md': toml, 'content/blog/oat.md': toml.replace('Rye', 'Oat') }
  const github = await open(page, files, 'found')
  const found = page.locator('[data-content-found]')
  await expect(found.locator('[data-content-found-item="content/blog"]')).toContainText(
    '2 articles',
  )
  await found.locator('summary').click()
  await expect(found.locator('details')).toContainText('date: date')
  await found.locator('[type="text"]').fill('Journal')
  expect(github.files()['.pages.yml']).toBeUndefined()
  await found.locator('[data-content-use]').click()
  await expect(page.locator('[data-content] h1')).toHaveText('Journal')
  expect(github.files()['.pages.yml']).toContain('format: toml-frontmatter')

  await page.locator('[data-content-row]', { hasText: 'Rye' }).click()
  await page.locator('[data-at="title"] textarea').fill('Dark rye')
  await page.locator('[data-content-save]').click()
  await expect(state(page)).toHaveText('Published')
  expect(github.files()['content/blog/rye.md']).toBe(toml.replace('Rye', 'Dark rye'))
})

/** what a finger hits badly: lower than 44 px */
const tooSmall = (page: Page) =>
  page
    .locator(
      '[data-content] :is(.button, .leave a, input:not([type="checkbox"]), [role="combobox"]):visible',
    )
    .evaluateAll((all) =>
      all.filter((each) => each.getBoundingClientRect().height < 44).map((each) => each.outerHTML),
    )

test.describe('on a tablet', () => {
  test.skip(({ browserName }) => browserName === 'firefox', 'no isMobile in Firefox')
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })

  test('every target of the content manager is 44 px high', async ({ page }) => {
    await open(page)
    expect(await tooSmall(page)).toEqual([])
    await page.locator('[data-content-row]').click()
    await expect(page.locator('[data-at="body"] .ProseMirror')).toBeVisible()
    expect(await tooSmall(page)).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(820)
  })
})

test('a wide table and a long line of code move in their own frames on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const cells = (text: string) => `|${` ${text} |`.repeat(12)}`
  const wide = `${cells('a')}\n${cells('---')}\n${cells('b')}\n\n\`\`\`\n${'long '.repeat(40)}\n\`\`\`\n`
  await open(page, { ...FILES, [ONE]: `---\ntitle: One\n---\n${wide}` })
  await page.locator('[data-content-row]').click()
  const text = page.locator('[data-at="body"] .ProseMirror')
  for (const block of ['table', 'pre'])
    expect(
      await text
        .locator(block)
        .evaluate((each) => [
          each.scrollWidth > each.clientWidth,
          each.getBoundingClientRect().right <= innerWidth,
        ]),
    ).toEqual([true, true])
  expect(await text.evaluate((each) => each.scrollWidth - each.clientWidth)).toBeLessThanOrEqual(1)
})

test('the content manager works with the keyboard and at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  const github = await open(page)
  const entry = page.locator('[data-content-row]')
  await entry.focus()
  await page.keyboard.press('Enter')
  const title = page.locator('[data-at="title"] textarea')
  await expect(title).toHaveValue('One')
  await title.focus()
  await page.keyboard.press('End')
  await page.keyboard.type(' more')
  await expect(state(page)).toHaveText('Changes not published')
  await expect(page.locator('[data-at="body"] .ProseMirror')).toBeVisible()
  expect(await tooSmall(page)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

  // Home stays reachable, and what was typed stays
  await page.evaluate(() => (location.hash = '#/home'))
  await expect(page.locator('[data-content]')).toBeHidden()
  await page.goBack()
  await expect(title).toHaveValue('One more')
  await expect(state(page)).toHaveText('Changes not published')
  await page.locator('[data-content-save]').focus()
  await page.keyboard.press('Enter')
  await expect(state(page)).toHaveText('Published')
  // the button is off now, and the focus stays in the article
  await expect(page.locator('[data-content] h1')).toBeFocused()
  expect(github.files()[ONE]).toContain('title: One more')
})

test('what was typed right before the page is loaded anew is kept', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit' && process.platform === 'linux',
    'Linux WebKit drops what a page writes to IndexedDB as it is reloaded',
  )
  await open(page)
  await page.locator('[data-content-row]').click()
  const title = page.locator('[data-at="title"] textarea')
  await title.fill('Typed and gone')
  await expect(state(page)).toHaveText('Changes not published')
  await page.reload()
  await page.locator('[data-publish-token]').fill(GITHUB_TOKEN)
  await page.locator('[data-content-connect]').click()
  await expect(title).toHaveValue('Typed and gone')
})

test('a form keeps its fields in their frames and its heading apart, and says a problem in red', async ({
  page,
}) => {
  const config = `content:
  - name: posts
    type: collection
    path: posts
    fields:
      - { name: title, type: string, required: true }
      - { name: links, type: object, list: true, fields: [{ name: url, type: string }] }
      - { name: body, type: rich-text }
  - name: hours
    type: file
    path: hours.json
    fields: [{ name: week, type: string, required: true }]
`
  const one = '---\ntitle: One\nlinks: [{ url: https://bakery.example }]\n---\nText.\n'
  await open(page, { '.pages.yml': config, [ONE]: one, 'hours.json': '{ "week": "7 to 18" }' })
  await page.locator('[data-content-row]').click()
  const address = page.locator('[data-at="links[0].url"] input')
  await expect(page.locator('[data-at="body"] .ProseMirror')).toBeVisible()
  if (!(await address.isVisible())) await page.locator('aside summary').first().click()
  await expect(address).toBeVisible()
  const over = await address.evaluate(
    (each) =>
      each.getBoundingClientRect().right - each.closest('fieldset')!.getBoundingClientRect().right,
  )
  expect(over).toBeLessThan(-8)

  await page.goto('/#/content?repository=ada/bakery&at=hours')
  const week = page.locator('[data-at="week"] input')
  await expect(week).toBeVisible()
  await expect(page.locator('[data-content] h1')).toHaveCSS('margin-bottom', '28px')
  await week.fill('')
  await page.locator('[data-content-save]').click()
  const problem = page.locator('[data-at="week"] .failure')
  await expect(problem).toBeVisible()
  await expect(state(page)).toHaveCSS(
    'color',
    await problem.evaluate((each) => getComputedStyle(each).color),
  )
})

test('a source block is cut, copied and dragged whole, however new the selection is', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit' && process.platform === 'linux',
    "Linux WebKit's clipboard keeps the plain text only",
  )
  const one = '---\ntitle: One\n---\nFirst text.\n\n<aside>Mine</aside>\n\nLast.\n'
  const github = await open(page, { ...FILES, [ONE]: one })
  await page.locator('[data-content-row]').click()
  const text = page.locator('[data-at="body"] .ProseMirror')
  const source = text.locator('[data-markdown-source]')
  await text.locator('p').first().click()
  await expect(text).toBeFocused()
  // selects in the same task as the key or the drag, before the browser tells the editor
  const dragged = await text.evaluate((editor) => {
    const [first, last] = editor.querySelectorAll('p')
    const select = () =>
      getSelection()!.setBaseAndExtent(first!.firstChild!, 0, last!.firstChild!, 0)
    addEventListener('keydown', ({ key }) => void (/^[cx]$/i.test(key) && select()), true)
    addEventListener('copy', ({ clipboardData }) => {
      editor.dataset.copied = clipboardData!.getData('text/html')
    })
    select()
    const { x, y } = first!.getBoundingClientRect()
    const dataTransfer = new DataTransfer()
    const at = { clientX: x + 2, clientY: y + 2, bubbles: true, cancelable: true }
    first!.dispatchEvent(new DragEvent('dragstart', { ...at, dataTransfer }))
    first!.dispatchEvent(new DragEvent('dragend', { bubbles: true }))
    getSelection()!.collapse(first!.firstChild!, 1)
    return dataTransfer.getData('text/html')
  })
  const whole = '<pre data-markdown-source="">&lt;aside&gt;Mine&lt;/aside&gt;</pre>'
  expect(dragged).toContain(whole)
  await page.keyboard.press('ControlOrMeta+c')
  await expect.poll(() => text.getAttribute('data-copied')).toContain(whole)
  await text.locator('p').first().click()
  await page.keyboard.press('ControlOrMeta+x')
  await expect(source).toHaveCount(0)
  await expect(text).toHaveText('Last.')

  // the caret stands where the text was
  await page.keyboard.press('ControlOrMeta+v')
  await expect(source.locator('textarea')).toHaveValue('<aside>Mine</aside>')
  await page.locator('[data-at="title"] textarea').fill('Two')
  await page.locator('[data-content-save]').click()
  await expect(state(page)).toHaveText('Published')
  expect(github.files()[ONE]).toBe(one.replace('One', 'Two'))
})

test("the top bar's Connect a website goes first in a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/#/new/site')
  const frame = await editor(page, 'design')
  const button = frame.locator('[data-command="toolbar.top.Connect a website…"]')
  const search = frame.locator('[data-command="quick.search"]')
  await expect(button).toBeVisible()
  await page.setViewportSize({ width: 900, height: 800 })
  await expect(button).toBeHidden()
  await expect(search).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 800 })
  await button.click()
  await expect(page).toHaveURL(/#\/content$/)
  await expect(page.locator('[data-publish-token]')).toBeVisible()
})

test('Home has Website content once a website is known, and it opens its list', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('.create-card.web')).toBeVisible()
  await expect(page.locator('.create-card.content')).toHaveCount(0)
  await open(page)
  await page.goto('/#/home')
  const card = page.locator('.create-card.content')
  await expect(card).toBeVisible()
  await card.click()
  await expect(page).toHaveURL(/#\/content\?repository=ada%2Fbakery/)
  await expect(page.locator('[data-content-list]')).toBeVisible()
})
