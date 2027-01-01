// SPDX-License-Identifier: Apache-2.0
// Publishing a website to a GitHub repository from the web app (docs/spec/publish-site.md, 7), with
// GitHub's API answered by the test.
import { expect, test } from '@playwright/test'
import { fakeGithub, GITHUB_TOKEN } from '../../packages/cloud-storage/tests/fake-github'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { GLAD_MIME, gladBytes } from './glad-file'
import { dropFile, editor, fallbackFileApis } from './helpers'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'Authorization, Content-Type, X-GitHub-Api-Version',
  'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE',
}

// WebKit routes no request of a page the service worker controls: it would go to GitHub itself
test.use({ serviceWorkers: 'block' })

test('the web app publishes a website to a repository', async ({ page }) => {
  const github = fakeGithub('ada/bakery', { 'README.md': 'Mine' })
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const answer = await github.fetch(request.url(), {
      method: request.method(),
      headers: await request
        .allHeaders()
        .then(({ authorization }) => ({ authorization: authorization! })),
      body: request.postData(),
    })
    return route.fulfill({
      status: answer.status,
      headers: { ...CORS, 'content-type': 'application/json' },
      body: await answer.text(),
    })
  })
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = { ...createDocument({ width: 1440, height: 900, name: 'Bakery' }), kind: 'site' }
  doc.pages[0]!.elements = [createText({ id: 'hello', text: 'Fresh bread', x: 80, y: 120 })]
  await dropFile(page, 'Bakery.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  await expect(frame.locator('[data-el-id="hello"]').first()).toBeVisible()
  const open = async () => {
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Export design/ }).click()
    await frame.locator('[data-command="export.publish"]').click()
  }
  await open()
  const dialog = frame.locator('[data-publish-site]')
  await expect(dialog.locator('[data-publish-token]')).toBeVisible()
  await expect(dialog.locator('[data-publish-go]')).toBeDisabled()
  await dialog.locator('[data-publish-repository]').fill('ada/bakery')
  await dialog.locator('[data-publish-token]').fill(GITHUB_TOKEN)
  expect(github.log).toEqual([])
  await dialog.locator('[data-publish-go]').click()
  await expect(dialog.locator('[data-publish-address]')).toHaveText('https://github.com/ada/bakery')
  await expect(dialog.locator('[data-publish-next]')).toContainText('bakery')
  const files = github.files()
  expect(files['public/index.html']).toContain('Fresh bread')
  expect(files['README.md']).toBe('Mine')
  expect(files['wrangler.jsonc']).toContain('"./public"')

  // opened again it knows the repository and asks for no token
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await open()
  await expect(dialog.locator('[data-publish-repository]')).toHaveValue('ada/bakery')
  await expect(dialog.locator('[data-publish-forget]')).toBeVisible()
  await expect(dialog.locator('[data-publish-token]')).toHaveCount(0)
})
