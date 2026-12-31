// SPDX-License-Identifier: Apache-2.0
// The content manager for a published website (docs/spec/site-content.md, 1), with GitHub's API
// answered by the test.
import { expect, test, type Page } from '@playwright/test'
import { fakeContent, GITHUB_TOKEN } from '../../packages/site-content/tests/fake-content'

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

async function open(page: Page, files: Record<string, string> = FILES, shows = 'list') {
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
  await page.goto('/#/content?repository=ada/bakery')
  await page.locator('[data-publish-token]').fill(GITHUB_TOKEN)
  await page.locator('[data-content-open] button').click()
  await expect(page.locator(`[data-content-${shows}]`)).toBeVisible()
  return github.github
}
// in WebKit a request of a page with a service worker passes the route and reaches GitHub
test.use({ serviceWorkers: 'block' })

const state = (page: Page) => page.locator('[data-content-state]')

test('an article is written with a picture and saved as one commit', async ({ page }) => {
  const github = await open(page)
  await page.locator('[data-content-new]').click()
  await page.locator('[data-at="title"] input').fill('Fresh bread')
  await page.locator('[data-at="image"] button').first().click()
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
  await expect(state(page)).toHaveText('Saved')
  expect(github.commits.size).toBe(commits + 1)
  const files = github.files()
  const path = Object.keys(files).find((each) => each.includes('fresh-bread'))!
  expect(files[path]).toContain('Warm and **good**')
  expect(files[path]).toContain('image: /assets/loaf.png')
  expect(files[ONE]).toBe(FILES[ONE])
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
  await expect(page.locator('[data-content-list] h1')).toHaveText('Journal')
  expect(github.files()['.pages.yml']).toContain('format: toml-frontmatter')

  await page.locator('[data-content-list] th a', { hasText: 'Rye' }).click()
  await page.locator('[data-at="title"] input').fill('Dark rye')
  await page.locator('[data-content-save]').click()
  await expect(state(page)).toHaveText('Saved')
  expect(github.files()['content/blog/rye.md']).toBe(toml.replace('Rye', 'Dark rye'))
})

test('the content manager works with the keyboard and at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  const github = await open(page)
  const entry = page.locator('[data-content-list] th a')
  await entry.focus()
  await page.keyboard.press('Enter')
  const title = page.locator('[data-at="title"] input')
  await expect(title).toHaveValue('One')
  await title.focus()
  await page.keyboard.press('End')
  await page.keyboard.type(' more')
  await expect(state(page)).toHaveText('Unsaved changes')
  await expect(page.locator('[data-at="body"] .ProseMirror')).toBeVisible()
  const small = await page
    .locator('[data-content] :is(.button, input:not([type="checkbox"]), [role="combobox"]):visible')
    .evaluateAll((all) =>
      all.filter((each) => each.getBoundingClientRect().height < 44).map((each) => each.outerHTML),
    )
  expect(small).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

  // Home stays reachable, and what was typed stays
  await page.evaluate(() => (location.hash = '#/home'))
  await expect(page.locator('[data-content]')).toBeHidden()
  await page.goBack()
  await expect(page.locator('[data-content-draft]')).toBeVisible()
  await expect(title).toHaveValue('One more')
  await page.locator('[data-content-save]').focus()
  await page.keyboard.press('Enter')
  await expect(state(page)).toHaveText('Saved')
  expect(github.files()[ONE]).toContain('title: One more')
})
