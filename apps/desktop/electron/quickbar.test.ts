// SPDX-License-Identifier: Apache-2.0
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { conversions } from '@gladoffice/platform/conversions'
import { afterAll, describe, expect, it } from 'vitest'
import {
  GivenFiles,
  admitted,
  checkQuickBarCall,
  defaultShortcut,
  fromBar,
  quickBarLaunch,
  readShortcut,
  validShortcut,
  writeResult,
  writeShortcut,
} from './quickbar'

const folder = mkdtempSync(join(tmpdir(), 'gladoffice-quickbar-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

it('a quick bar launch names only existing files', () => {
  const file = join(folder, 'report.docx')
  writeFileSync(file, 'x')
  mkdirSync(join(folder, 'a folder'))
  expect(quickBarLaunch(['gladoffice', file], folder), 'no switch: a plain launch').toBeUndefined()
  expect(quickBarLaunch(['gladoffice', '--quickbar'], folder)).toEqual([])
  expect(
    quickBarLaunch(
      [
        'gladoffice',
        '--quickbar',
        'report.docx',
        '--some-chromium-switch',
        'missing.pdf',
        'a folder',
        file,
      ],
      folder,
    ),
    'relative to the launch folder, once each, no switch, no folder, nothing missing',
  ).toEqual([file])
  // what the bar holds: real paths, never a file of the app's own folders, even through a link
  const own = join(folder, 'app data')
  mkdirSync(own)
  writeFileSync(join(own, 'keys.json'), '{}')
  // the system's resolution: Windows' temporary folder is an 8.3 short name on CI (RUNNER~1)
  const real = realpathSync.native(file)
  expect(admitted([file, join(own, 'keys.json'), join(folder, 'a folder')], [own])).toEqual([real])
  // Windows and macOS name files in any letter case; their own resolution gives the case on disk
  if (process.platform !== 'linux')
    expect(admitted([join(own, 'keys.json').toUpperCase()], [own])).toEqual([])
  // Windows makes symbolic links only with a privilege CI runners lack
  if (process.platform === 'win32') return
  symlinkSync(join(own, 'keys.json'), join(folder, 'innocent.docx'))
  symlinkSync(file, join(folder, 'link.docx'))
  expect(admitted([join(folder, 'innocent.docx'), join(folder, 'link.docx'), file], [own])).toEqual(
    [real],
  )
})

it.skipIf(process.platform === 'win32')(
  'a quick bar launch follows a folder link before resolving ..',
  () => {
    const project = join(folder, 'project')
    const drafts = join(project, 'drafts')
    mkdirSync(drafts, { recursive: true })
    symlinkSync(drafts, join(folder, 'shortcut'))
    const wanted = join(project, 'notes.txt')
    writeFileSync(wanted, 'project')
    writeFileSync(join(folder, 'notes.txt'), 'other')
    const paths = quickBarLaunch(['gladoffice', '--quickbar', 'shortcut/../notes.txt'], folder)!
    expect(admitted(paths, [])).toEqual([realpathSync.native(wanted)])
  },
)

it('files given within two seconds are added, later ones replace them', () => {
  const given = new GivenFiles()
  given.give(['/a.pdf'], 1_000)
  given.give(['/b.pdf', '/a.pdf'], 2_500)
  expect(given.paths(), 'one launch per selected file').toEqual(['/a.pdf', '/b.pdf'])
  given.give(['/c.pdf'], 5_000)
  expect(given.paths(), 'a later launch starts a new list').toEqual(['/c.pdf'])
  given.give([], 5_100)
  expect(given.paths(), 'a launch without files keeps the list').toEqual(['/c.pdf'])
  given.clear()
  expect(given.paths()).toEqual([])
})

describe('the shortcut', () => {
  it('the shortcut is on by default with a default that suits each system', () => {
    expect(defaultShortcut('linux')).toBe('Control+Alt+Space')
    expect(defaultShortcut('win32')).toBe('Control+Alt+Space')
    // ⌥⌘Space is the Finder search window, ⌃⌥Space the next input source
    expect(defaultShortcut('darwin')).toBe('Control+Alt+Command+Space')
    expect(readShortcut(join(folder, 'none.json'), 'linux')).toBe('Control+Alt+Space')
    for (const platform of ['linux', 'win32', 'darwin'])
      expect(validShortcut(defaultShortcut(platform), platform), platform).toBe(true)
  })

  it('a broken setting gives the default and an invalid shortcut is never stored', () => {
    const file = join(folder, 'quickbar.json')
    writeShortcut(file, 'Alt+Shift+K')
    expect(readShortcut(file, 'linux')).toBe('Alt+Shift+K')
    writeShortcut(file, null)
    expect(readShortcut(file, 'linux'), 'off').toBeNull()
    for (const text of ['{', 'null', '[]', '{"shortcut":42}', '{"shortcut":"Space"}']) {
      writeFileSync(file, text)
      expect(readShortcut(file, 'linux'), text).toBe('Control+Alt+Space')
    }
    for (const shortcut of [
      'Space',
      'Shift+A',
      'Control+',
      'Control+Alt',
      'Control+Control+A',
      'Control+Tab',
      'Control+A+B',
      'Super+A',
      'control+a',
      'Control+F13',
      'Control+' + 'A'.repeat(100),
    ])
      expect(validShortcut(shortcut, 'linux'), shortcut).toBe(false)
    expect(validShortcut('Command+Shift+9', 'linux'), '⌘ only on macOS').toBe(false)
    expect(validShortcut('Command+Shift+9', 'darwin')).toBe(true)
    expect(validShortcut('Alt+F12', 'win32')).toBe(true)
    expect(() => writeShortcut(file, 'Space')).toThrow(/not a shortcut/)
  })
})

describe('results', () => {
  it('a result never replaces a file and goes to Downloads when its folder refuses it', async () => {
    const source = join(folder, 'source')
    const downloads = join(folder, 'downloads')
    mkdirSync(source)
    mkdirSync(downloads)
    writeFileSync(join(source, 'report.pdf'), 'earlier')
    const bytes = new TextEncoder().encode('new')
    const first = await writeResult([source, downloads], 'report.pdf', bytes)
    expect(first).toBe(join(source, 'report (2).pdf'))
    expect(readFileSync(join(source, 'report.pdf'), 'utf8'), 'the earlier file stays').toBe(
      'earlier',
    )
    expect(await writeResult([source], 'report.pdf', bytes)).toBe(join(source, 'report (3).pdf'))
    expect(await writeResult([source], 'notes', bytes)).toBe(join(source, 'notes'))
    expect(await writeResult([source], 'notes', bytes)).toBe(join(source, 'notes (2)'))
    // root ignores the folder's permissions
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      chmodSync(source, 0o500)
      try {
        expect(await writeResult([source, downloads], 'report.pdf', bytes)).toBe(
          join(downloads, 'report.pdf'),
        )
      } finally {
        chmodSync(source, 0o700)
      }
    }
  })
})

describe("the quick bar's calls", () => {
  it("the quick bar's calls are checked", () => {
    expect(checkQuickBarCall('files', {}, undefined)).toEqual([])
    expect(checkQuickBarCall('read', { index: 2 }, undefined)).toEqual([2])
    expect(checkQuickBarCall('write', { index: null, name: 'a.pdf' }, new Uint8Array())).toEqual([
      null,
      'a.pdf',
      new Uint8Array(),
    ])
    for (const { ext } of conversions.flatMap((kind) => kind.targets))
      expect(() =>
        checkQuickBarCall('write', { index: 0, name: `a.${ext}` }, new Uint8Array()),
      ).not.toThrow()
    expect(checkQuickBarCall('pick', { extensions: ['pdf'] }, undefined)).toEqual([['pdf']])
    expect(checkQuickBarCall('open_recent', { id: 'abc' }, undefined)).toEqual(['abc'])
    const refused: [string, unknown, unknown][] = [
      ['read_file', { path: '/etc/passwd' }, undefined],
      ['read', { index: -1 }, undefined],
      ['read', { index: 1.5 }, undefined],
      ['read', { path: '/etc/passwd' }, undefined],
      ['write', { index: 0, name: '../escape.pdf' }, new Uint8Array()],
      ['write', { index: 0, name: 'a\\b.pdf' }, new Uint8Array()],
      ['write', { index: 0, name: '..' }, new Uint8Array()],
      ['write', { index: 0, name: '' }, new Uint8Array()],
      ['write', { index: 0, name: 'x'.repeat(256) }, new Uint8Array()],
      ['write', { index: 0, name: 'a.pdf' }, undefined],
      // only a conversion's own kind of name: no hidden file, stream, device or program
      ['write', { index: 0, name: '.bashrc' }, new Uint8Array()],
      ['write', { index: 0, name: 'a.pdf:hidden' }, new Uint8Array()],
      ['write', { index: 0, name: 'report.pdf:x.pdf' }, new Uint8Array()],
      ['write', { index: 0, name: 'CON.pdf' }, new Uint8Array()],
      ['write', { index: 0, name: 'setup.exe' }, new Uint8Array()],
      ['write', { index: 0, name: 'run.desktop' }, new Uint8Array()],
      ['write', { index: 0, name: 'open.terminal' }, new Uint8Array()],
      ['write', { index: 0, name: 'site.webloc' }, new Uint8Array()],
      ['write', { index: 0, name: 'help.chm' }, new Uint8Array()],
      ['write', { index: 0, name: 'tool.msc' }, new Uint8Array()],
      ['write', { index: 0, name: 'install.run' }, new Uint8Array()],
      ['write', { index: 0, name: 'setup.tool' }, new Uint8Array()],
      ['write', { index: 0, name: 'budget.xll' }, new Uint8Array()],
      ['write', { index: 0, name: 'search.searchConnector-ms' }, new Uint8Array()],
      ['write', { index: 0, name: 'noextension' }, new Uint8Array()],
      ['write', { index: 0, name: 'a.pdf.' }, new Uint8Array()],
      ['read', { index: 0 }, new Uint8Array()],
      ['pick', { extensions: ['p/d'] }, undefined],
      ['__proto__', {}, undefined],
    ]
    for (const [command, args, body] of refused)
      expect(() => checkQuickBarCall(command, args, body), command).toThrow()
  })
})

describe("the quick bar's channel (desktop-electron.md, The quick bar window)", () => {
  const ORIGIN = 'app://gladoffice'
  const contents = (origin = ORIGIN) => ({ mainFrame: { origin } })

  it("answers only the bar's own web contents, its top frame, at the app's origin", () => {
    const bar = contents()
    const main = contents()
    expect(fromBar({ sender: bar, senderFrame: bar.mainFrame }, bar, ORIGIN)).toBe(true)
    // the main window's page calling on the bar's channel
    expect(fromBar({ sender: main, senderFrame: main.mainFrame }, bar, ORIGIN)).toBe(false)
    // a frame inside the bar's page, even at the app's own origin
    expect(fromBar({ sender: bar, senderFrame: { origin: ORIGIN } }, bar, ORIGIN)).toBe(false)
    expect(fromBar({ sender: bar, senderFrame: { origin: 'null' } }, bar, ORIGIN)).toBe(false)
    // the bar's top frame navigated to another origin
    const moved = contents('https://example.com')
    expect(fromBar({ sender: moved, senderFrame: moved.mainFrame }, moved, ORIGIN)).toBe(false)
    // a frame that is gone, and no bar at all
    expect(fromBar({ sender: bar, senderFrame: null }, bar, ORIGIN)).toBe(false)
    expect(fromBar({ sender: bar, senderFrame: bar.mainFrame }, undefined, ORIGIN)).toBe(false)
  })
})
