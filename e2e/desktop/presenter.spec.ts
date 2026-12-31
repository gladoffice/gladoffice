// SPDX-License-Identifier: Apache-2.0
// Presenter View in the app (docs/spec/desktop.md, Presenter window): its window is the one
// pop-up the main process allows, and the slides go full screen on the other screen of two.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  expect,
  test,
  type ElectronApplication,
  type FrameLocator,
  type Page,
} from '@playwright/test'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import { gladBytes } from '../web/glad-file'
import { editor, endShowFromPresenter, openPresenterView } from '../web/helpers'
import { launchApp, type Launched } from './electron'
import { closeUpdateQuestion } from './desktop-helpers'

test.skip(
  process.platform === 'linux' && !process.env.GLADOFFICE_E2E_DISPLAY,
  'headless Electron has a screen of one pixel and no full screen (CI runs under Xvfb with Openbox)',
)

/** two slides: notes and a web link on the first */
function deck() {
  const doc = createDocument({ name: 'Talk', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const link = createShape({ id: 'site', x: 200, y: 200, width: 600, height: 400, fill: '#336699' })
  doc.pages = [
    {
      ...createPage(),
      notes: 'Say hello',
      elements: [{ ...link, link: { url: 'https://example.com/' } }],
    },
    createPage('#10b040'),
  ]
  return doc
}

let launched: Launched
let app: ElectronApplication
let page: Page
let frame: FrameLocator

test.beforeEach(async () => {
  const source = test.info().outputPath('Talk.glad')
  await writeFile(source, gladBytes(deck()))
  launched = await launchApp([], [source], undefined, {
    GLADOFFICE_PHONE_ADDRESS: '127.0.0.1',
  })
  ;({ app, page } = launched)
  await closeUpdateQuestion(page)
  frame = await editor(page, 'slides')
})
test.afterEach(() => launched.close())

async function present(): Promise<Page> {
  const opened = app.waitForEvent('window')
  await openPresenterView(frame)
  const popup = await opened
  await expect(popup.locator('[data-presenter]')).toContainText('Say hello')
  return popup
}
const audience = () => frame.locator('[data-audience-slide]')

test('Presenter View opens its window in the app, and either side ends or goes on as on the web', async () => {
  const popup = await present()
  await expect(popup.locator('[data-timer-pause]')).toBeVisible()
  await expect(popup.locator('[data-next-slide]')).toBeVisible()
  await expect.poll(() => popup.title()).toContain('Talk')
  // the page's styles arrived: the browser's own button has a border
  await expect(popup.locator('[data-timer-pause]')).not.toHaveCSS('border-style', 'outset')

  await popup.locator('[data-presenter]').press('ArrowRight')
  await expect(audience()).toHaveAttribute('data-index', '1')
  // closed by the speaker, the show goes on and offers it again
  await popup.close()
  await expect(audience()).toBeVisible()
  const opened = app.waitForEvent('window')
  await frame.locator('[data-open-presenter]').click()
  const again = await opened
  await expect(again.locator('[data-presenter]')).toBeVisible()
  await endShowFromPresenter(again)
  await expect(audience()).toHaveCount(0)
  await expect.poll(() => again.isClosed()).toBe(true)
})

test('the presenter window reaches neither the app nor another page, and its links open in the browser', async () => {
  await app.evaluate(({ shell }) => {
    const store = globalThis as { e2eOpened?: string[] }
    store.e2eOpened = []
    shell.openExternal = async (url) => void store.e2eOpened!.push(url)
  })
  const popup = await present()
  const found = await popup.evaluate(() => {
    const at = window as unknown as Record<string, unknown>
    return ['gladofficeDesktop', 'require', 'process', 'ipcRenderer'].map((name) => typeof at[name])
  })
  expect(found).toEqual(['undefined', 'undefined', 'undefined', 'undefined'])

  const opened = () => app.evaluate(() => (globalThis as { e2eOpened?: string[] }).e2eOpened)
  await popup.locator('[data-presenter-slide] [data-el-id="site"]').click()
  await expect.poll(opened).toEqual(['https://example.com/'])

  // neither away nor to the app's own page
  // (asked and read in the main process: Playwright waits for a refused navigation for ever)
  const after = await app.evaluate(async ({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows().find((one) => one.webContents.opener)!
    const refused = new Promise((done) => {
      webContents.once('will-navigate', (event) => setImmediate(() => done(event.defaultPrevented)))
    })
    await webContents.executeJavaScript("void (location.href = 'app://gladoffice/')")
    return {
      refused: await refused,
      text: (await webContents.executeJavaScript('document.body.innerText')) as string,
    }
  })
  expect(after).toEqual({ refused: true, text: expect.stringContaining('Say hello') })

  const others = await page.evaluate(() =>
    [
      window.open('', 'other', 'popup'),
      window.open('', '_blank', 'popup'),
      window.open('app://gladoffice/', 'gladoffice-presenter-2', 'popup'),
    ].map((window) => window === null),
  )
  expect(others).toEqual([true, true, true])
  expect(app.windows()).toHaveLength(2)
})

test("a phone's requests drive the show, and closing the panel ends the server", async () => {
  const popup = await present()
  await popup.locator('[data-show-phone]').click()
  const address = popup.locator('[data-phone-address]')
  await expect(address).toHaveText(/^http:\/\/127\.0\.0\.1:\d+\/\w{26}$/)
  const url = (await address.textContent())!
  const post = (what: string, cookie = '') =>
    fetch(`${url}/${what}`, {
      method: 'POST',
      headers: { Origin: new URL(url).origin, Cookie: cookie },
    })
  expect((await fetch(url)).status).toBe(200)
  const joined = await post('join')
  const cookie = joined.headers.get('set-cookie')!.split(';')[0]!
  const events = await fetch(`${url}/events`, { headers: { Cookie: cookie } })
  const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader()
  expect((await reader.read()).value).toContain('Say hello')
  await expect(address).toBeHidden()
  expect((await post('next', cookie)).status).toBe(204)
  await expect(audience()).toHaveAttribute('data-index', '1')
  expect((await post('go/0', cookie)).status).toBe(204)
  await expect(audience()).toHaveAttribute('data-index', '0')
  const picture = await fetch(`${url}/picture/1`, { headers: { Cookie: cookie } })
  expect(picture.headers.get('content-type')).toBe('image/jpeg')
  expect((await picture.arrayBuffer()).byteLength).toBeGreaterThan(500)

  await popup.locator('[data-phone-remote]').press('Escape')
  await expect(popup.locator('[data-phone-remote]')).toHaveCount(0)
  await expect(audience(), 'the show goes on').toBeVisible()
  await expect.poll(() => fetch(url).then(String, () => 'closed')).toBe('closed')
  await reader.cancel().catch(() => undefined)
})

test("in Present a phone connects and the panel leaves the audience's screen", async () => {
  await frame.locator('[data-command="toolbar.top.Present"]').click()
  const show = frame.locator('.present-mode')
  await show.hover()
  await show.locator('[data-show-phone]').click()
  const url = (await show.locator('[data-phone-address]').textContent())!
  const headers = { Origin: new URL(url).origin }
  const joined = await fetch(`${url}/join`, { method: 'POST', headers })
  const Cookie = joined.headers.get('set-cookie')!.split(';')[0]!
  const events = await fetch(`${url}/events`, { headers: { Cookie } })
  await expect(show.locator('[data-phone-remote]')).toBeHidden()
  const next = await fetch(`${url}/next`, { method: 'POST', headers: { ...headers, Cookie } })
  expect(next.status).toBe(204)
  await expect(show.locator('.page-count')).toHaveText('2 / 2')
  await events.body!.cancel()
})

test('on two screens the slides go full screen on the other one, and closing the app closes both windows', async () => {
  // the runner has one screen: the main process is told of two, side by side
  await app.evaluate(({ BrowserWindow, screen }) => {
    BrowserWindow.getAllWindows()[0]!.setBounds({ x: 10, y: 10, width: 720, height: 480 })
    BrowserWindow.getAllWindows()[0]!.maximize()
    const real = screen.getPrimaryDisplay()
    const half = Math.round(real.workArea.width / 2)
    const part = (id: number, x: number) => {
      const area = { ...real.workArea, x, width: half }
      return { ...real, id, internal: id === 1, bounds: area, workArea: area }
    }
    const two = [part(1, 0), part(2, half)]
    screen.getAllDisplays = () => two
    screen.getDisplayMatching = ({ x }) => two[x < half ? 0 : 1]!
  })
  const main = () =>
    app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find(({ webContents }) => !webContents.opener)!
      return {
        full: window.isFullScreen(),
        maximized: window.isMaximized(),
        x: window.getNormalBounds().x,
      }
    })
  await expect.poll(async () => (await main()).maximized).toBe(true)
  const popup = await present()
  const x = await app.evaluate(({ BrowserWindow }) => {
    const child = BrowserWindow.getAllWindows().find(({ webContents }) => webContents.opener)!
    return child.getBounds().x
  })
  await audience().click({ position: { x: 5, y: 5 } })
  await expect.poll(async () => (await main()).full).toBe(true)
  expect((await main()).x, 'the slides are on the other screen').toBeGreaterThan(x)
  // the page knows it only after the window
  const pageFull = () => frame.locator('body').evaluate(() => !!document.fullscreenElement)
  await expect.poll(pageFull).toBe(true)
  await page.keyboard.press('Escape')
  await expect(audience()).toHaveCount(0)
  await expect.poll(() => popup.isClosed()).toBe(true)
  await expect.poll(main, 'the window is back').toMatchObject({ full: false, maximized: true })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.unmaximize())
  await expect.poll(main).toEqual({ full: false, maximized: false, x: 10 })

  // closed during the show: the next start opens in the old place
  await present()
  await audience().click({ position: { x: 5, y: 5 } })
  await expect.poll(async () => (await main()).full).toBe(true)
  const exited = new Promise((done) => app.process().once('exit', done))
  await app
    .evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find(({ webContents }) => !webContents.opener)!
        .close(),
    )
    .catch(() => undefined)
  await exited
  const saved = await readFile(join(launched.userData, 'window-state.json'), 'utf8')
  expect(JSON.parse(saved)).toMatchObject({ x: 10, maximized: false, fullScreen: false })
})
