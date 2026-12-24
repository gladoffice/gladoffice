// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { CloseGuard } from './close-guard'
import { PageRestarts } from './page-restarts'
import { DEFAULT_STATE, placeOn, readWindowState, writeWindowState } from './window-state'
import { asksToClose, debuggingSwitch, launchArgv } from './launch'

const folder = mkdtempSync(join(tmpdir(), 'gladoffice-window-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

it("every close request waits for the page's pending version", () => {
  const guard = new CloseGuard()
  expect(guard.request(), 'a page that did not arm the guard closes at once').toBe('pass')
  guard.arm()
  expect(guard.request(), 'the first request waits for the page').toBe('first')
  expect(guard.request(), 'a second one (Alt+F4 twice) waits too').toBe('held')
  guard.answered()
  expect(guard.request(), 'after the page asked the user, a new request goes to it').toBe('first')
  guard.pageLoading()
  expect(guard.request(), 'a reloaded page arms it again').toBe('pass')
})

it("an installer's ask never closes a page that does not answer, the user's own close still does", () => {
  const guard = new CloseGuard()
  expect(guard.request(true), 'no page holds the window').toBe('pass')
  guard.arm()
  expect(guard.request(true), 'the page is told, without the fallback').toBe('ask')
  expect(guard.request(true), 'Retry tells it again').toBe('ask')
  expect(guard.request(), 'only the user starts the fallback').toBe('first')
  expect(guard.request(true), 'the page was told already').toBe('held')
})

it('a page whose process dies opens again twice in ten minutes, then the user is asked', () => {
  const restarts = new PageRestarts()
  const minute = 60_000
  expect(restarts.unasked(0)).toBe(true)
  expect(restarts.unasked(minute)).toBe(true)
  expect(restarts.unasked(2 * minute)).toBe(false)
  // Try again starts the count anew
  expect(restarts.unasked(3 * minute)).toBe(true)
  // once in a while is not again and again
  for (const time of [14, 25, 36, 47]) expect(restarts.unasked(time * minute)).toBe(true)
})

describe('window state', () => {
  const file = join(folder, 'window-state.json')
  const screen = [{ x: 0, y: 0, width: 1920, height: 1040 }]

  it('is kept and read back', () => {
    const state = { x: 40, y: 30, width: 1000, height: 700, maximized: true, fullScreen: false }
    writeWindowState(file, state)
    expect(readWindowState(file)).toEqual(state)
  })

  it('a missing or broken file starts at the default size', () => {
    expect(readWindowState(join(folder, 'none.json'))).toEqual(DEFAULT_STATE)
    for (const text of [
      '{',
      'null',
      '[]',
      '{"width":"1000","height":700}',
      '{"width":10,"height":10}',
    ]) {
      writeFileSync(file, text)
      expect(readWindowState(file), text).toEqual(DEFAULT_STATE)
    }
    writeFileSync(file, '{"width":1000,"height":700,"x":1e300,"y":5,"maximized":"yes"}')
    expect(readWindowState(file)).toEqual({
      width: 1000,
      height: 700,
      maximized: false,
      fullScreen: false,
    })
  })

  it('a remembered position is used only on a visible display', () => {
    const at = (x: number, y: number) => ({ ...DEFAULT_STATE, x, y, width: 800, height: 600 })
    expect(placeOn(at(100, 100), screen)).toEqual({ x: 100, y: 100, width: 800, height: 600 })
    // a display unplugged since: off every work area
    expect(placeOn(at(2500, 100), screen)).toEqual({ width: 800, height: 600 })
    // only its bottom on screen: the bar to drag it by is out of reach
    expect(placeOn(at(100, -500), screen)).toEqual({ width: 800, height: 600 })
    // less than 100 px of the bar on screen
    expect(placeOn(at(1850, 100), screen)).toEqual({ width: 800, height: 600 })
    // on a second display to the right
    const two = [...screen, { x: 1920, y: 0, width: 1280, height: 1000 }]
    expect(placeOn(at(2500, 100), two)).toEqual({ x: 2500, y: 100, width: 800, height: 600 })
    expect(placeOn({ ...DEFAULT_STATE }, screen)).toEqual({ width: 1280, height: 820 })
  })
})

describe('launches', () => {
  it("a launch's arguments only name files", () => {
    const packaged = ['/opt/GladOffice/gladoffice', '--no-sandbox', '/home/a/x.docx', 'y.md']
    expect(launchArgv(packaged, false)).toEqual(packaged)
    // a development run: the script after Electron's path is no document
    expect(
      launchArgv(['/e/electron', '--ozone-platform=headless', '/r/out/main.cjs', 'x.docx'], true),
    ).toEqual(['/e/electron', '--ozone-platform=headless', 'x.docx'])
    expect(launchArgv(['/e/electron'], true)).toEqual(['/e/electron'])
  })

  it("a launch's file URIs become paths", () => {
    // the AppImage's desktop file: Exec=AppRun %U
    const notes = resolve('/home/a/My notes.docx')
    const uri = pathToFileURL(notes).href
    expect(uri).toContain('My%20notes.docx')
    expect(launchArgv(['/tmp/.mount_x/gladoffice', uri, '/home/a/y.md'], false)).toEqual([
      '/tmp/.mount_x/gladoffice',
      notes,
      '/home/a/y.md',
    ])
    expect(launchArgv(['/e/electron', '/r/out/main.cjs', uri], true)).toEqual([
      '/e/electron',
      notes,
    ])
    // a URI that names no local file is left to open nothing
    const remote = ['smb://h/x.docx', ...(process.platform === 'win32' ? [] : ['file://h/x.docx'])]
    expect(launchArgv(['/a/gladoffice', ...remote], false)).toEqual(['/a/gladoffice', ...remote])
    // a relative file name typed after the command
    expect(launchArgv(['/a/gladoffice', 'file:notes.docx'], false)).toEqual([
      '/a/gladoffice',
      'file:notes.docx',
    ])
  })

  it("only the installer's own switch asks the app to close", () => {
    expect(asksToClose(['C:\\g\\gladoffice.exe', '--close-for-installer'])).toBe(true)
    expect(asksToClose(['C:\\g\\gladoffice.exe', '--quickbar', 'C:\\a.docx'])).toBe(false)
  })

  it('a packaged app refuses debugging switches', () => {
    for (const arg of [
      '--remote-debugging-port=9222',
      '--remote-debugging-pipe',
      '--inspect',
      '--inspect-brk=0',
      '--js-flags=--allow-natives-syntax',
    ])
      expect(debuggingSwitch(['/opt/g', arg]), arg).toBe(arg)
    expect(debuggingSwitch(['/opt/g', '--no-sandbox', '/home/a/--inspect.docx'])).toBeUndefined()
  })
})
