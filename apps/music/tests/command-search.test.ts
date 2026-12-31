// SPDX-License-Identifier: Apache-2.0
// Music's command search (docs/spec/command-search.md, The index and the adapters): every
// command the adapter lists can be shown where it lives, and acting on one runs nothing.
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { CommandSearchSource } from '@gladoffice/ui/command-search'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { commandSelector } from '@gladoffice/ui/command-search'
import {
  commandlessControls,
  expectRanksFirst,
  type GuardException,
} from '../../../packages/ui/tests/command-guard'
import { open, setup } from './harness'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
// the adapter the Search commands button gets, caught as the search opens
let adapter: CommandSearchSource | undefined
vi.mock('../src/command-search', async (original) => {
  const module = await original<typeof import('../src/command-search')>()
  return {
    ...module,
    source: (ctx: Parameters<typeof module.source>[0]) => (adapter = module.source(ctx)),
  }
})
setup()

/** opens the search with the quick-access button and waits for its field */
async function openSearch(host: HTMLElement) {
  const button = host.querySelector<HTMLButtonElement>('[data-command="quick.search"]')!
  flushSync(() => button.click())
  await vi.waitFor(
    () =>
      expect(
        document.querySelector(
          '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
        ),
      ).toBeTruthy(),
    { timeout: 20_000 },
  )
  return document.querySelector<HTMLInputElement>(
    '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
  )!
}
/** the commands Run offers in the test's editor (with the music library, no AI provider) */
const DIRECT = [
  'music.addBar',
  'music.addEditChord',
  'music.addTrack',
  // the bar menu's rows that act when clicked (not Delete bar): opened by showing one
  'music.barMenu.addBarAfter',
  'music.barMenu.addBarBefore',
  'music.barMenu.clefFromHere',
  'music.barMenu.duplicateBar',
  'music.barMenu.editChord',
  'music.barMenu.pasteAsNewBars',
  'music.barMenu.respellNotes',
  'music.dot',
  'music.drumGrid',
  'music.duplicateBar',
  'music.dur16th',
  'music.dur32nd',
  'music.dur64th',
  'music.durEighth',
  'music.durHalf',
  'music.durQuarter',
  'music.durWhole',
  'music.exportAbc',
  'music.exportAccompaniment',
  'music.exportMidi',
  'music.exportMusicXml',
  'music.exportPdf',
  'music.exportPng',
  'music.exportStems',
  'music.exportSvg',
  'music.exportWav16Item',
  'music.exportWav24Item',
  'music.flatten',
  'music.libraryTooltip',
  'music.loop',
  'music.makeRest',
  'music.marks',
  'music.metronome',
  'music.panelSheet',
  'music.pianoKeyboard',
  'music.pianoRoll',
  'music.play',
  'music.playOnEntry',
  'music.sharpen',
  'music.showAccompaniment',
  'music.stop',
  'music.suggestChords',
  'music.tab.marks',
  'music.tab.master',
  'music.tab.song',
  'music.tab.tracks',
  'music.tie',
  'music.transpose',
  'music.triplet',
  'music.voiceN.1',
  'music.voiceN.2',
  'music.voiceN.3',
  'music.voiceN.4',
  'shortcuts.list',
  'zoom.fit-width',
  'zoom.in',
  'zoom.out',
]
const escape = (target: Element) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

/** buttons that are deliberately no command, each with its reason */
const GUARD_ALLOW: GuardException[] = [
  {
    selector: '.music-chord, .music-bar-number',
    reason:
      'a chord symbol or a bar number of the score: content, drawn from the song (clicking edits or selects it)',
  },
  {
    selector: '.music-track-name',
    reason: 'a track’s name: the label of its row, renamed by a double-click or F2 (content)',
  },
]

describe('music command search', () => {
  it('music: every visible button has a command id', async () => {
    // the guard (docs/spec/command-search.md, Acceptance): a button added without an id fails
    const { host } = await open()
    await vi.waitFor(() => expect(host.querySelector('[data-command="zoom.in"]')).toBeTruthy(), {
      timeout: 15_000,
    })
    expect(commandlessControls(host, GUARD_ALLOW)).toEqual([])
  })

  it('music: every searchable command can be located in the UI', async () => {
    const { host } = await open()
    // the status bar's zoom group loads after the first open
    await vi.waitFor(() => expect(host.querySelector('[data-command="zoom.in"]')).toBeTruthy(), {
      timeout: 15_000,
    })
    escape(await openSearch(host))
    expect(adapter).toBeDefined()
    const commands = await adapter!.commands()
    // docs/spec/command-search.md, Ranking: a well-known command ranks first for its exact name
    expectRanksFirst(commands, 'Metronome', 'music.metronome')
    expectRanksFirst(commands, 'Piano roll', 'music.pianoRoll')
    expect(commands.length).toBeGreaterThan(50)
    const ids = commands.map((command) => command.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const command of commands) {
      expect(command.id, JSON.stringify(command)).toBeTruthy()
      expect(command.name, command.id).toBeTruthy()
      if (command.place !== 'shortcut' && command.place !== 'context')
        expect(command.path.length, command.id).toBeGreaterThan(0)
    }
    // every File row, toolbar, palette and panel control with a command id is listed
    for (const element of host.querySelectorAll<HTMLElement>(
      '.music-toolbar [data-command^="music."], .music-palette [data-command], .music-panel [data-command]',
    ))
      if (!element.closest('.gladoffice-file-menu'))
        expect(ids, element.dataset.command).toContain(element.dataset.command)
    for (const command of commands) {
      if (command.place === 'shortcut' || command.place === 'context') continue
      const element = await adapter!.reveal(command.id)
      expect(element, command.id).toBeTruthy()
      expect(element!.isConnected, command.id).toBe(true)
      expect(element!.matches(commandSelector(command.id)), command.id).toBe(true)
      // what was opened closes again: the File menu (and its Export submenu), More values
      for (const opener of host.querySelectorAll<HTMLButtonElement>(
        '[data-command="file-menu.trigger"][aria-expanded="true"], [data-command="music.moreValues"][aria-expanded="true"]',
      ))
        flushSync(() => opener.click())
    }
    // the alias file's keys, read as text (no import into another workspace)
    const aliases = readFileSync(
      resolve(process.cwd(), '../../packages/ui/src/command-search/aliases/music/en.ts'),
      'utf8',
    )
    const keys = [...aliases.matchAll(/^\s*'([^']+)':/gm)].map((match) => match[1]!)
    expect(keys.length).toBeGreaterThan(50)
    for (const id of keys) expect(ids, id).toContain(id)
  })

  it('music: the commands Run can activate', async () => {
    const { host } = await open()
    await vi.waitFor(() => expect(host.querySelector('[data-command="zoom.in"]')).toBeTruthy(), {
      timeout: 15_000,
    })
    escape(await openSearch(host))
    const commands = await adapter!.commands()
    const direct = commands.filter((command) => command.direct)
    // the owner's review list: Run clicks exactly these controls (docs/spec/command-search.md, Run)
    expect(direct.map((command) => command.id).sort()).toEqual(DIRECT)
    for (const command of direct) {
      const element = await adapter!.reveal(command.id)
      expect(
        element?.matches(
          'button, a[href], [role^="menuitem"], [role="tab"], input[type="checkbox"]',
        ),
        command.id,
      ).toBe(true)
      for (const opener of host.querySelectorAll<HTMLButtonElement>(
        '[data-command="file-menu.trigger"][aria-expanded="true"], [data-command="music.moreValues"][aria-expanded="true"]',
      ))
        flushSync(() => opener.click())
    }
  })

  it('music: Enter on a result shows the control and runs nothing', async () => {
    const { host, saved } = await open()
    const before = JSON.stringify(await saved())
    const loop = host.querySelector<HTMLButtonElement>('[data-command="music.loop"]')!
    const pressed = loop.getAttribute('aria-pressed')
    const field = await openSearch(host)
    field.value = 'loop'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() =>
      expect(document.querySelector('.gladoffice-command-search-name')?.textContent).toBe('Loop'),
    )
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.waitFor(() => expect(document.activeElement).toBe(loop))
    expect(loop.getAttribute('aria-pressed')).toBe(pressed)
    expect(JSON.stringify(await saved())).toBe(before)
  })
})
