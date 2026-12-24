// SPDX-License-Identifier: Apache-2.0
// Spelling in the documents editor (docs/spec/desktop-electron.md, Spelling in the documents
// editor), on Linux, whose dictionaries come from our own font site: these tests download the
// published ones, as an installed app does. A red line is painted by the browser and is in no
// DOM, so it is looked for in screenshots.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Locator } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { editor } from '../web/helpers'
import { launchApp, type Launched } from './electron'
import { homeReady, invoke } from './desktop-helpers'

const ENGLISH = 'https://font0.gladoffice.com/dict/en-us-10-2.bdic'
const GERMAN = 'https://font0.gladoffice.com/dict/de-de-3-0.bdic'
// the app language picks the first dictionary
const LANG = '--lang=en-US'

let folder: string
let letter: string

test.beforeEach(async () => {
  const system = test.info().title.startsWith('on Windows') ? 'win32' : 'linux'
  test.skip(process.platform !== system, 'Windows and macOS check with the system dictionaries')
  folder = await mkdtemp(join(tmpdir(), 'gladoffice-spell-'))
  letter = join(folder, 'letter.docx')
  const lines = ['We recieve the parcel.', 'The gladwerk letter.', 'Straßenbahn and Straßenbanh.']
  const bodyXml = lines.map((line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`).join('')
  await writeFile(letter, await buildDocx({ bodyXml }))
})

test.afterEach(async () => {
  if (folder) await rm(folder, { recursive: true, force: true })
})

/**
 * Nothing looks for an update, and the first start's question does not cover the letter. It opens
 * only while Home is shown, so with the letter in front it is open already or does not come.
 */
async function noUpdates({ page }: Launched) {
  expect(await invoke(page, 'updates_set_mode', { mode: 'off' })).toHaveProperty('ok')
  const question = page.locator('#update-setting-prompt[open]')
  if (await question.count()) await question.locator('[data-close]').click()
  await expect(question).toHaveCount(0)
}

async function letterIn({ page }: Launched) {
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('parcel')
  return { content, menu: frame.locator('.ctx-menu') }
}

/** where the app window shows `word` and the line under it; the editor has a frame of its own */
async function boxOf(content: Locator, word: string) {
  const inWindow = (await content.boundingBox())!
  return content.evaluate(
    (root, { word, inWindow }) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = (node as Text).data.indexOf(word)
        if (at < 0) continue
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + word.length)
        const { x, y, width, height: text } = range.getBoundingClientRect()
        const height = text + 3
        const inFrame = root.getBoundingClientRect()
        return { x: x + inWindow.x - inFrame.x, y: y + inWindow.y - inFrame.y, width, height }
      }
      throw new Error(`no ${word} in the page`)
    },
    { word, inWindow },
  )
}

/** how much of the word's width has red under it, on the screen (0 to 1) */
async function redUnder({ app, page }: Launched, content: Locator, word: string) {
  const shot = await page.screenshot({ clip: await boxOf(content, word) })
  return app.evaluate(({ nativeImage }, png) => {
    const image = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))
    const { width, height } = image.getSize()
    const bgra = image.toBitmap()
    const columns = new Set<number>()
    for (let y = Math.floor(height * 0.6); y < height; y++)
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4
        if (bgra[at + 2]! - Math.max(bgra[at]!, bgra[at + 1]!) > 60) columns.add(x)
      }
    return columns.size / width
  }, shot.toString('base64'))
}

async function expectLine(launched: Launched, content: Locator, word: string, line: boolean) {
  const red = expect.poll(() => redUnder(launched, content, word), word)
  // letters smoothed for an LCD have red edges, but only here and there
  if (line) await red.toBeGreaterThan(0.5)
  else await red.toBeLessThan(0.3)
}

/** the word at the caret has no line, and a right-click leaves the caret in the word */
async function caretToFirstLine({ page }: Launched, content: Locator) {
  await content.locator('p', { hasText: 'parcel' }).click()
  await page.keyboard.press('End')
}

async function rightClick({ page }: Launched, content: Locator, word: string) {
  const { x, y, width, height } = await boxOf(content, word)
  await page.mouse.click(x + width / 2, y + height / 2, { button: 'right' })
}

/** as the user quits, the profile kept */
async function quit({ app }: Launched) {
  const exited = new Promise((done) => app.process().once('exit', done))
  await app.evaluate(({ app }) => void setTimeout(() => app.quit(), 0))
  await exited
}

/** the addresses in Chromium's net log, its own and refused requests included */
async function asked(log: string): Promise<string[]> {
  const net = await readFile(log, 'utf8')
  const urls = [...net.matchAll(/"url":"((?:https?|wss?):\/\/[^"]+)"/g)].map(([, url]) => url!)
  return [...new Set(urls)]
}

const thirdParties = (urls: string[]) =>
  urls.filter((url) => !/^(https?|wss?):\/\/([a-z0-9-]+\.)*gladoffice\.com(:\d+)?\//.test(url))

test('spelling on Linux: the commands offer the hosted languages and set one', async () => {
  const launched = await launchApp()
  try {
    const { page } = launched
    await homeReady(page)
    const languages = (await invoke(page, 'spell_languages')) as {
      ok: { active: string[]; available: string[] }
    }
    expect(languages.ok.available).toContain('de-DE')
    expect(await invoke(page, 'spell_set_languages', { languages: ['de-DE'] })).toMatchObject({
      ok: { active: ['de-DE'] },
    })
  } finally {
    await launched.close()
  }
})

test('a misspelled word gets a red line and a suggestion, with a dictionary from our own site only', async () => {
  const log = join(folder, 'net.json')
  const launched = await launchApp([LANG, `--log-net-log=${log}`], [letter])
  try {
    const { page } = launched
    const { content, menu } = await letterIn(launched)
    await noUpdates(launched)
    await expectLine(launched, content, 'recieve', true)
    await expectLine(launched, content, 'gladwerk', true)
    await expectLine(launched, content, 'parcel', false)

    // typing just before the correction stays when the correction is undone
    await caretToFirstLine(launched, content)
    await page.keyboard.type(' Today.')
    await rightClick(launched, content, 'recieve')
    await menu.getByRole('menuitem', { name: 'receive', exact: true }).click()
    await expect(content).toContainText('We receive the parcel. Today.')
    await expectLine(launched, content, 'receive', false)
    await page.keyboard.press('ControlOrMeta+z')
    await expect(content).toContainText('We recieve the parcel. Today.')

    // the same word, without its line once it is in the dictionary
    await rightClick(launched, content, 'gladwerk')
    await menu.getByRole('menuitem', { name: 'Add to Dictionary', exact: true }).click()
    await caretToFirstLine(launched, content)
    await expectLine(launched, content, 'gladwerk', false)
    await expectLine(launched, content, 'recieve', true)
  } finally {
    await launched.close()
  }
  const urls = await asked(log)
  expect(urls).toContain(ENGLISH)
  expect(thirdParties(urls)).toEqual([])
})

test('a language whose dictionary cannot arrive leaves the others checking', async () => {
  const launched = await launchApp([LANG], [letter])
  try {
    const { page, userData } = launched
    const { content } = await letterIn(launched)
    await noUpdates(launched)
    await expectLine(launched, content, 'recieve', true)
    expect(await invoke(page, 'offline_set_no_network', { on: true })).toHaveProperty('ok')
    await invoke(page, 'spell_set_languages', { languages: ['en-US', 'de-DE'] })
    await expect
      .poll(() => invoke(page, 'spell_languages'))
      .toMatchObject({ ok: { active: ['en-US'] } })
    await expectLine(launched, content, 'recieve', true)
    await expectLine(launched, content, 'parcel', false)
    // chosen still, for a start with a network
    const chosen = await readFile(join(userData, 'spelling.json'), 'utf8')
    expect(JSON.parse(chosen)).toEqual(['en-US', 'de-DE'])
  } finally {
    await launched.close()
  }
})

test('Clear all data forgets the added words and the chosen languages', async () => {
  const launched = await launchApp([LANG])
  try {
    const { page, userData } = launched
    await homeReady(page)
    await invoke(page, 'spell_add_word', { word: 'gladwerk' })
    await invoke(page, 'spell_set_languages', { languages: ['en-US', 'de-DE'] })
    expect(await invoke(page, 'spell_languages')).toMatchObject({
      ok: { active: ['en-US', 'de-DE'], words: ['gladwerk'] },
    })
    expect(await invoke(page, 'clear_app_data')).toHaveProperty('ok')
    expect(await invoke(page, 'spell_languages')).toMatchObject({
      ok: { active: ['en-US'], words: [] },
    })
    await expect(readFile(join(userData, 'spelling.json'))).rejects.toThrow('ENOENT')
  } finally {
    await launched.close()
  }
})

test('a restart marks words though no language was ever chosen', async () => {
  test.setTimeout(360_000)
  const launched = await launchApp([LANG], [letter])
  try {
    await letterIn(launched)
    await noUpdates(launched)
    await quit(launched)
    // what the sessions without spelling leave in the profile, whenever Chromium saves it
    const preferences = join(launched.userData, 'Preferences')
    const saved = JSON.parse(await readFile(preferences, 'utf8'))
    saved.browser = { ...saved.browser, enable_spellchecking: false }
    saved.spellcheck = { ...saved.spellcheck, dictionaries: [] }
    await writeFile(preferences, JSON.stringify(saved))

    const next = await launchApp([LANG], [letter], launched.userData)
    try {
      const { content } = await letterIn(next)
      await expectLine(next, content, 'recieve', true)
      await expectLine(next, content, 'parcel', false)
    } finally {
      await next.close()
    }
  } finally {
    await launched.close()
  }
})

test('a second spelling language checks too, and both work offline once downloaded', async () => {
  // three starts of the app, each up to half a minute on a busy machine
  test.setTimeout(360_000)
  const log = join(folder, 'net.json')
  const launched = await launchApp([LANG, `--log-net-log=${log}`], [letter])
  try {
    const first = await letterIn(launched)
    await noUpdates(launched)
    await expectLine(launched, first.content, 'Straßenbahn', true)
    await rightClick(launched, first.content, 'gladwerk')
    await first.menu.getByRole('menuitem', { name: 'Add to Dictionary', exact: true }).click()
    await rightClick(launched, first.content, 'Straßenbanh')
    const more = first.menu.getByRole('menuitem', { name: 'Spelling Language', exact: true })
    await more.focus()
    await more.press('ArrowRight')
    await first.menu
      .getByRole('menuitemcheckbox', { name: 'German (Germany)', exact: true })
      .click()
    await caretToFirstLine(launched, first.content)
    await expectLine(launched, first.content, 'Straßenbahn', false)
    await expectLine(launched, first.content, 'Straßenbanh', true)
    await expectLine(launched, first.content, 'recieve', true)

    await quit(launched)
    const urls = await asked(log)
    expect(urls).toEqual(expect.arrayContaining([ENGLISH, GERMAN]))
    expect(thirdParties(urls)).toEqual([])

    // no name resolves: as without a network
    const offline = ['--host-resolver-rules=MAP * ~NOTFOUND', LANG]
    // a start that ends at once keeps the choice for the next one
    const short = await launchApp(offline, [letter], launched.userData)
    await letterIn(short)
    await quit(short)

    const next = await launchApp(offline, [letter], launched.userData)
    try {
      const { content, menu } = await letterIn(next)
      await expectLine(next, content, 'recieve', true)
      await expectLine(next, content, 'Straßenbahn', false)
      await expectLine(next, content, 'gladwerk', false)
      await rightClick(next, content, 'Straßenbanh')
      await menu.getByRole('menuitem', { name: 'Straßenbahn', exact: true }).click()
      await expect(content).toContainText('Straßenbahn and Straßenbahn.')
    } finally {
      await next.close()
    }
  } finally {
    await launched.close()
  }
})

test('on Windows the languages can be changed on a right word', async () => {
  const launched = await launchApp([LANG], [letter])
  try {
    const { page } = launched
    const { content, menu } = await letterIn(launched)
    await noUpdates(launched)
    await rightClick(launched, content, 'parcel')
    const more = menu.getByRole('menuitem', { name: 'Spelling Language', exact: true })
    await more.focus()
    await more.press('ArrowRight')
    await menu.getByRole('menuitemcheckbox', { name: 'German (Germany)', exact: true }).click()
    await expect
      .poll(() => invoke(page, 'spell_languages'))
      .toMatchObject({ ok: { active: ['en-US', 'de-DE'] } })

    // no assertion: what the page is told with a language Windows checks and one Hunspell checks
    // decides whether the menu's corrections can be trusted there (desktop-electron.md, Checker)
    const told = (word: string) =>
      page.evaluate(
        (word) =>
          (
            window as unknown as { gladofficeDesktop: { spelling(w: string): string[] | null } }
          ).gladofficeDesktop.spelling(word),
        word,
      )
    await expect
      .poll(() => told('Straßenbanh'), { timeout: 60_000 })
      .not.toBeNull()
      .catch(() => console.log('Windows, en-US and de-DE: the German dictionary did not answer'))
    for (const word of ['parcel', 'recieve', 'Straßenbahn', 'Straßenbanh'])
      console.log(`Windows, en-US and de-DE: ${word} -> ${JSON.stringify(await told(word))}`)
  } finally {
    await launched.close()
  }
})
