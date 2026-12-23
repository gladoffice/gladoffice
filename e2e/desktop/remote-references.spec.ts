// SPDX-License-Identifier: Apache-2.0
// What a document names on other sites leaves nothing on the wire (docs/spec/desktop-electron.md,
// The guard behind them). The files are the web audit's (e2e/web/hostile-fixtures.ts), which
// sees what the page asks for; this sees what leaves the app: each file's hosts resolve to a
// port here that notes every connection, and Chromium's net log has the name lookups, which no
// policy and no request guard sees.
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer, type AddressInfo, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  hostileAzw3,
  hostileDocx,
  hostileEml,
  hostileEpub,
  hostileGlad,
  hostileHtml,
  hostileIpynb,
  hostileMarkdown,
  hostilePdf,
  hostilePptx,
  hostileSvg,
  hostileXlsx,
} from '../web/hostile-fixtures'
import { homeReady, invoke } from './desktop-helpers'
import { launchApp } from './electron'

/** the hosts' cases, `ext-<case>.…`; no file names the last two, the test itself asks for them */
const CASES =
  'docx xlsx pptx html md svg pdf epub azw3 eml ipynb glad-site glad-embed looked-up previewed'.split(
    ' ',
  )

/** `path` converted to PDF by the quick bar, which lays the document out in a window of its own */
async function convert(app: ElectronApplication, name: string, path: string): Promise<void> {
  const isBar = (page: Page) => page.url().endsWith('?quickbar')
  const opened = app.windows().some(isBar) ? null : app.waitForEvent('window')
  await app.evaluate(
    ({ app: main }, file) =>
      void main.emit('second-instance', {}, ['electron', 'main.cjs', '--quickbar', file], '/'),
    path,
  )
  const bar = (await opened) ?? app.windows().find(isBar)!
  await expect(bar.locator('[data-quickbar-files]')).toHaveText(name)
  await bar.locator('[data-quickbar-entry="convert:pdf"]').click()
  await expect(bar.locator('[data-quickbar-results] li').first()).toContainText('.pdf', {
    timeout: 120_000,
  })
  // closed, the bar forgets the file: one given within two seconds of it would join it
  await expect(bar.locator('.quickbar-progress')).toHaveCount(0)
  await bar.keyboard.press('Escape')
  // it hides last, once the files are gone
  await expect
    .poll(() =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some(
          (window) => window.webContents.getURL().endsWith('?quickbar') && window.isVisible(),
        ),
      ),
    )
    .toBe(false)
}

test('a file’s references to other sites make no connection and no name lookup', async () => {
  test.setTimeout(600_000)
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'gladoffice-remote-')))
  const connected = new Set<string>()
  const servers: Server[] = []
  const ports = new Map<string, number>()
  for (const name of CASES) {
    const server = createServer((socket) => {
      connected.add(name)
      socket.on('error', () => undefined).destroy()
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    ports.set(name, (server.address() as AddressInfo).port)
    servers.push(server)
  }
  const rules = CASES.map((name) => `MAP ext-${name}.* 127.0.0.1:${ports.get(name)}`)
  const log = join(folder, 'net.json')
  const launched = await launchApp([
    `--log-net-log=${log}`,
    // our own sites are not asked either: the test needs no network
    `--host-resolver-rules=${['MAP *.gladoffice.com ~NOTFOUND', ...rules].join(', ')}`,
  ])
  const { app, page } = launched
  try {
    await homeReady(page)
    // [file, what it shows once its page is laid out, in the page or a frame of it]
    const files: [string, string | Buffer, string][] = [
      ['a.docx', (await hostileDocx()).bytes, 'Hostile document'],
      ['b.xlsx', (await hostileXlsx()).bytes, ''],
      ['c.pptx', (await hostilePptx()).bytes, ''],
      ['d.html', hostileHtml(), 'Hostile page'],
      ['e.md', hostileMarkdown(), 'Hostile notes'],
      ['f.svg', hostileSvg(), ''],
      ['g.pdf', hostilePdf().bytes, ''],
      ['h.epub', hostileEpub().bytes, 'Hostile chapter'],
      ['i.azw3', hostileAzw3().bytes, 'Hostile Kindle chapter'],
      ['j.eml', hostileEml().bytes, 'Hostile mail'],
      ['k.ipynb', hostileIpynb().bytes, 'Hostile notebook'],
      ['l.glad', hostileGlad('site').bytes, 'Hostile design'],
    ]
    for (const [name, bytes, shown] of files) {
      const path = join(folder, name)
      await writeFile(path, bytes)
      // as the system hands a file over (macOS) once the app runs
      await app.evaluate(
        ({ app: main }, file) =>
          void main.emit('open-file', { preventDefault: () => undefined }, file),
        path,
      )
      await expect(page.locator('.tab[aria-selected="true"]')).toContainText(name.split('.')[0]!)
      const panel = page.locator('.editor-panel:not([hidden])')
      await expect(panel.locator('.editor-loading')).toHaveCount(0, { timeout: 120_000 })
      if (shown)
        await expect
          .poll(async () => {
            const texts = page
              .frames()
              .map((frame) => frame.evaluate(() => document.body?.innerText ?? '').catch(() => ''))
            return (await Promise.all(texts)).join('\n')
          })
          .toContain(shown)
    }
    for (const name of ['a.docx', 'd.html', 'h.epub', 'j.eml'])
      await convert(app, name, join(folder, name))

    // the controls: a lookup is seen, and so is what the guard lets out
    await page.evaluate(() => {
      const hint = document.createElement('link')
      hint.rel = 'dns-prefetch'
      hint.href = 'https://ext-looked-up.example.net/'
      document.head.append(hint)
    })
    await page.bringToFront()
    await page.locator('.tab[aria-selected="true"]').click()
    const frame = 'https://ext-previewed.example.net/'
    expect(await invoke(page, 'embed_previewed', { frame })).toEqual({ ok: expect.any(Number) })
    await page.evaluate((src) => {
      const embed = document.createElement('iframe')
      embed.src = src
      document.body.append(embed)
    }, frame)
    await expect.poll(() => [...connected]).toEqual(['previewed'])
  } finally {
    await launched.close()
    for (const server of servers) server.close()
  }
  // a lookup names its host after the rules: the case's port
  const net = await readFile(log, 'utf8')
  await rm(folder, { recursive: true, force: true })
  const hosts = new Set([...net.matchAll(/"host":"[^"]*127\.0\.0\.1:(\d+)"/g)].map(([, p]) => +p!))
  expect(CASES.filter((name) => hosts.has(ports.get(name)!))).toEqual(['looked-up', 'previewed'])
})
