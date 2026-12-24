// SPDX-License-Identifier: Apache-2.0
// The Windows installer over an open GladOffice (docs/spec/desktop-electron.md, Updates, An
// installer over the open app), with the real installer the desktop suite built. Playwright cannot
// drive the installed app, which quits on its debugging switches: the development build leaves an
// unsaved tab in a profile, and the installed app opens that profile. What the installed app does
// is read from its exit code (a process ended hard has another than 0) and its window's title.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { recoveryBytes } from '../web/helpers'
import { launchApp } from './electron'
import { editText, homeReady, stubDialogs } from './desktop-helpers'

const setup = process.env.GLADOFFICE_SETUP && resolve(process.env.GLADOFFICE_SETUP)
// it installs and removes GladOffice for this account
test.skip(process.platform !== 'win32' || !setup, "needs the Windows build's installer")
test.describe.configure({ mode: 'serial', retries: 0 })

const installed = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'gladoffice')
const exe = join(installed, 'gladoffice.exe')

let folder: string
const started: ChildProcess[] = []

const run = (file: string, args: string[], userData: string) => {
  const env = { ...process.env, GLADOFFICE_USER_DATA: userData }
  mkdirSync(userData, { recursive: true })
  const child = spawn(file, args, { env, stdio: 'ignore' })
  started.push(child)
  return child
}
const ended = (child: ChildProcess) =>
  child.exitCode !== null
    ? Promise.resolve(child.exitCode)
    : new Promise<number | null>((done) => child.once('exit', done))

// encoded, as quotes and line ends in an argument are read twice on their way
const powershell = (script: string) =>
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64'),
    ],
    { encoding: 'utf8' },
  ).trim()

// none left, or one that ends by itself meanwhile, is no error
const endApps = () =>
  powershell(
    'Get-Process gladoffice -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; exit 0',
  )

/** the window's title after its first character's code, which survives the console's code page */
const title = (app: ChildProcess) =>
  powershell(
    `$t = (Get-Process -Id ${app.pid} -ErrorAction SilentlyContinue).MainWindowTitle; if ($t) { "$([int]$t[0]) $t" }`,
  )

// a system box's buttons by their ids; NSIS's own window has OK and Cancel too, and its inner
// page's place (1018)
const OK = 1
const CANCEL = 2
const RETRY = 4
const PAGE = 1018

/** `press` in the installer's box that has the button `having`; false while there is none */
const pressBox = (installer: ChildProcess, having: number, press: number) =>
  powershell(`
    Add-Type -Namespace Box -Name Win -MemberDefinition @'
      [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title);
      [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
      [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id);
      [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
'@
    $box = [IntPtr]::Zero
    while (($box = [Box.Win]::FindWindowEx([IntPtr]::Zero, $box, '#32770', [NullString]::Value)) -ne [IntPtr]::Zero) {
      $owner = 0
      [void][Box.Win]::GetWindowThreadProcessId($box, [ref]$owner)
      $command = 0x111
      if ($owner -eq ${installer.pid} -and [Box.Win]::GetDlgItem($box, ${having}) -ne [IntPtr]::Zero -and [Box.Win]::GetDlgItem($box, ${PAGE}) -eq [IntPtr]::Zero) {
        [void][Box.Win]::PostMessage($box, $command, [IntPtr]${press}, [IntPtr]::Zero)
        'pressed'
      }
    }`) === 'pressed'

test.beforeAll(async () => {
  test.setTimeout(600_000)
  folder = await mkdtemp(join(tmpdir(), 'gladoffice-installer-'))
  expect(await ended(run(setup!, ['/S'], join(folder, 'first'))), 'the first install').toBe(0)
  expect(existsSync(exe)).toBe(true)
})

test.afterAll(async () => {
  // the installer's own start of the app is no child of this test
  endApps()
  for (const child of started) child.kill()
  await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 })
})

test('the installer over an app with unsaved work stops, silent or not, and the app and its work stay', async () => {
  test.setTimeout(600_000)
  const userData = join(folder, 'unsaved')
  const notes = join(folder, 'notes.txt')
  const other = join(folder, 'other.txt')
  await writeFile(notes, 'first')
  await writeFile(other, 'other')
  mkdirSync(userData)
  const edited = await launchApp([], [], userData)
  await stubDialogs(edited.app)
  await homeReady(edited.page)
  await editText(edited.app, edited.page, notes, ' second')
  const copy = async () =>
    new TextDecoder().decode((await recoveryBytes(edited.page, 'notes.txt')) ?? undefined)
  await expect.poll(copy, { timeout: 60_000 }).toContain('first second')
  const gone = ended(edited.app.process())
  await edited.app.evaluate(({ app }) => void setTimeout(() => app.exit(0), 0))
  await gone

  // a start opens at Home; the other file shows that the page is there, then its own file, already
  // open, brings the unsaved tab (its title begins with a bullet) to the front
  const app = run(exe, [other], userData)
  const shows = (pattern: RegExp) =>
    expect.poll(() => title(app), { timeout: 120_000 }).toMatch(pattern)
  await shows(/^\d+ other/)
  await ended(run(exe, [notes], userData))
  await shows(/^8226 .*notes/)

  const silent = run(setup!, ['/S'], userData)
  expect(await ended(silent), 'a silent install ends by itself').toBe(1)
  expect(app.exitCode, 'the app runs on').toBeNull()

  const press = (installer: ChildProcess, having: number, button: number) =>
    expect.poll(() => pressBox(installer, having, button), { timeout: 120_000 }).toBe(true)
  // started by hand, it says first that GladOffice is running
  const byHand = run(setup!, [], userData)
  await press(byHand, OK, CANCEL)
  expect(await ended(byHand)).toBe(1)
  expect(app.exitCode, 'the app runs on').toBeNull()

  // as electron-updater starts an update; its box says that GladOffice cannot be closed, again
  // after Retry
  const shown = run(setup!, ['--updated'], userData)
  await press(shown, RETRY, RETRY)
  await press(shown, RETRY, CANCEL)
  expect(await ended(shown)).toBe(1)
  expect(app.exitCode, 'the app runs on').toBeNull()

  // `_?=` keeps the uninstaller from running as a copy of itself, whose exit code nobody gets
  const uninstaller = join(installed, 'Uninstall GladOffice.exe')
  expect(await ended(run(uninstaller, ['/S', `_?=${installed}`], userData))).toBe(1)
  expect(app.exitCode, 'the app runs on').toBeNull()
  expect(existsSync(exe)).toBe(true)
  expect(title(app)).toMatch(/^8226 .*notes/)
  const killed = ended(app)
  app.kill()
  await killed
})

test('the installer closes an app with nothing unsaved the normal way, and opens one it closed for an update again', async () => {
  test.setTimeout(600_000)
  const userData = join(folder, 'saved')
  const open = async () => {
    const app = run(exe, [], userData)
    await expect.poll(() => title(app), { timeout: 120_000 }).toContain('GladOffice')
    return app
  }
  const first = await open()
  expect(await ended(run(setup!, ['/S'], userData)), 'a silent install').toBe(0)
  expect(await ended(first), 'the app quit by itself').toBe(0)

  const second = await open()
  expect(await ended(run(setup!, ['--updated'], userData)), 'an update').toBe(0)
  expect(await ended(second), 'the app quit by itself').toBe(0)
  const running = () => powershell('@(Get-Process gladoffice -ErrorAction SilentlyContinue).Count')
  await expect.poll(running, { timeout: 60_000 }).not.toBe('0')
  endApps()

  // the uninstaller copies itself away and returns before it has finished
  const third = await open()
  await ended(run(join(installed, 'Uninstall GladOffice.exe'), ['/S'], userData))
  expect(await ended(third), 'the app quit by itself').toBe(0)
  await expect.poll(() => existsSync(exe), { timeout: 120_000 }).toBe(false)
})
