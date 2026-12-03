// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseRunOptions } from '../options.mjs'
import { HomePageError, openInEditor, pageAt } from '../ours.mjs'

test('the Docs fidelity CLI advertises the durable manifest and honors the temp override', () => {
  const cwd = new URL('../../../', import.meta.url)
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd,
    encoding: 'utf8',
  }).trim()
  const run = (override) =>
    execFileSync(process.execPath, ['tools/docs-fidelity/run.mjs', '--help'], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, FIDELITY_TMP: override, DOCS_FIDELITY_TMP: '' },
    })
  const manifest = join(dirname(common), '../fixtures-local/office-corpus/MANIFEST.tsv')
  assert.ok(run('').includes(`(default ${manifest})`))
  const overrideManifest = fileURLToPath(new URL('custom/office-corpus/MANIFEST.tsv', cwd))
  assert.ok(run('custom').includes(`(default ${overrideManifest})`))

  const { args } = parseRunOptions(['--manifest', 'custom.tsv'])
  assert.equal(args.manifest, 'custom.tsv')
})

test('the harness defaults to full font hinting in Chromium', () => {
  for (const argv of [[], ['--font-hinting', 'full']]) {
    const { fontHinting, launchOptions } = parseRunOptions(argv)
    assert.equal(fontHinting, 'full')
    assert.deepEqual(launchOptions, { headless: true, args: ['--font-render-hinting=full'] })
  }
})

test('the harness passes disabled font hinting to Chromium', () => {
  const { fontHinting, launchOptions, positionals } = parseRunOptions([
    '--font-hinting',
    'none',
    'sample.docx',
  ])
  assert.equal(fontHinting, 'none')
  assert.deepEqual(launchOptions, { headless: true, args: ['--font-render-hinting=none'] })
  assert.deepEqual(positionals, ['sample.docx'])
})

test('the harness rejects unsupported font hinting', () => {
  assert.throws(() => parseRunOptions(['--font-hinting', 'medium']), /--font-hinting.*full.*none/)
  assert.throws(() => parseRunOptions(['--font-hinting']), /--font-hinting/)
})

const later = (ms, make) =>
  new Promise((resolve, reject) => setTimeout(() => make(resolve, reject), ms))
const never = (ms = 15) => later(ms, (_, reject) => reject(new Error('Timeout exceeded')))

/** A stand-in for Playwright's page: the Home page's Open button, the crash panel and the chooser. */
function fakeContext({ open = false, crash = null, clickFails = false, gotoFails = false }) {
  const page = {
    addInitScript: async () => {},
    close: async () => {},
    goto: async () => {
      if (gotoFails)
        throw new Error('net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4179/\nCall log: …')
    },
    getByRole: () => ({
      waitFor: () => (open ? Promise.resolve() : never()),
      click: () => (clickFails ? Promise.reject(new Error('click timed out')) : Promise.resolve()),
    }),
    locator: () => ({
      first: () => ({
        waitFor: () => (crash ? Promise.resolve() : never()),
        locator: () => ({ first: () => ({ innerText: async () => crash ?? '' }) }),
      }),
    }),
    // the real one rejects when the click never opened a chooser
    waitForEvent: () => never(30),
  }
  return { newPage: async () => page }
}

const options = { url: 'http://127.0.0.1:4179/', timeout: 1000 }

test('a Home page that stopped working fails the file with the page’s own message', async () => {
  const context = fakeContext({ crash: 'each_key_duplicate: keyed each block has duplicate key' })
  await assert.rejects(openInEditor(context, '/x/a.docx', options), (error) => {
    assert.ok(error instanceof HomePageError)
    assert.equal(error.home, true)
    assert.match(error.message, /^the Home page stopped working: each_key_duplicate/)
    return true
  })
})

test('a Home page with no Open button fails the file, saying so', async () => {
  await assert.rejects(openInEditor(fakeContext({}), '/x/a.docx', options), (error) => {
    assert.ok(error instanceof HomePageError)
    assert.match(
      error.message,
      /^the Home page shows no "Open or drop a file" button within 1000 ms$/,
    )
    return true
  })
})

test('a server that is not there fails the file as a Home page error', async () => {
  await assert.rejects(
    openInEditor(fakeContext({ gotoFails: true }), '/x/a.docx', options),
    (error) => {
      assert.ok(error instanceof HomePageError)
      assert.match(
        error.message,
        /^http:\/\/127\.0\.0\.1:4179\/ did not load: net::ERR_CONNECTION_REFUSED/,
      )
      assert.ok(!error.message.includes('\n'))
      return true
    },
  )
})

test('a click that fails before the file chooser leaves no unhandled rejection', async () => {
  const unhandled = []
  const listener = (reason) => unhandled.push(reason)
  process.on('unhandledRejection', listener)
  try {
    await assert.rejects(
      openInEditor(fakeContext({ open: true, clickFails: true }), '/x/a.docx', options),
      /click timed out/,
    )
    await later(80, (resolve) => resolve()) // the chooser's own timeout has passed by now
    assert.deepEqual(unhandled, [])
  } finally {
    process.off('unhandledRejection', listener)
  }
})

test('pageAt gives the page a y position lies in, the nearest one in a gap', () => {
  const pages = [
    { top: 0, bottom: 100 },
    { top: 120, bottom: 220 },
  ]
  assert.equal(pageAt(pages, 50), 0)
  assert.equal(pageAt(pages, 105), 0)
  assert.equal(pageAt(pages, 115), 1)
  assert.equal(pageAt(pages, 300), 1)
})
