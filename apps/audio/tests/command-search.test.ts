// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
// Search commands in the Audio editor (docs/spec/command-search.md): the adapter lists the
// toolbar, the Edit and Effects menus, the transport and the track's controls, and shows each
// where it lives, through the toolbar's More menu when its group is folded.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { type CommandSearchSource } from '@gladoffice/ui/command-search'
import {
  commandlessControls,
  expectRanksFirst,
  type GuardException,
} from '../../../packages/ui/tests/command-guard'
import { AUDIO_SHORTCUT_ROWS, SHOWN } from '../src/shortcut-rows'
import { open, ramp, setup, soundFile, ui } from './harness'

setup()
// the search waits for frames to draw what it opens; the harness's frames never come
beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
})

// the adapter the editor's quick access loads, kept for the test
let adapter: CommandSearchSource | undefined
vi.mock('../src/command-search', async (original) => {
  const module = await original<typeof import('../src/command-search')>()
  return {
    source: (ctx: Parameters<typeof module.source>[0]) => (adapter = module.source(ctx)),
  }
})

/** the command ids the editor's English alias file names (read as text: it is not package API) */
const aliasIds = [
  ...readFileSync(
    resolve(process.cwd(), '../../packages/ui/src/command-search/aliases/audio/en.ts'),
    'utf8',
  ).matchAll(/^\s*'([^']+)':/gm),
].map((match) => match[1]!)

/** what Run may click (docs/spec/command-search.md, Run), for the owner's review */
const DIRECT: string[] = [
  'edit.transcribe',
  'effect.balance',
  'effect.changeSpeed',
  'effect.compressor',
  'effect.crossfade',
  'effect.declick',
  'effect.echo',
  'effect.envelope',
  'effect.eq',
  'effect.fadeIn',
  'effect.fadeOut',
  'effect.gain',
  'effect.highPass',
  'effect.limiter',
  'effect.loudness',
  'effect.lowPass',
  'effect.noise',
  'effect.normalize',
  'effect.pitch',
  'effect.removeSilence',
  'effect.reverb',
  'effect.reverse',
  'effect.swapChannels',
  'effect.tempo',
  'effect.toMono',
  'insert.speech',
  'shortcuts.list',
  'toolbar.addLabel',
  'toolbar.addTrack',
  'toolbar.copy',
  'toolbar.cut',
  'toolbar.exportLabels',
  'toolbar.importAudio',
  'toolbar.join',
  'toolbar.paste',
  'toolbar.record',
  'toolbar.silence',
  'toolbar.sound-effects',
  'toolbar.split',
  'toolbar.trim',
  'toolbar.zoomFit',
  'toolbar.zoomIn',
  'toolbar.zoomOut',
  'track.curves',
  'track.ducking',
  'track.mute',
  'track.solo',
  'transport.loop',
  'transport.play',
  'transport.stop',
]
const CLICKABLE = 'button, a[href], [role^="menuitem"], input[type="checkbox"]'
/** buttons that are deliberately no command, each with its reason */
const GUARD_ALLOW: GuardException[] = []

async function openSearch() {
  adapter = undefined
  const left = ramp(2)
  await open(soundFile([left, left.slice()]))
  ui.host.querySelector<HTMLButtonElement>('[data-command="quick.search"]')!.click()
  await vi.waitFor(
    () =>
      expect(
        ui.host.querySelector(
          '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
        ),
      ).toBeTruthy(),
    { timeout: 10000 },
  )
  return ui.host.querySelector<HTMLInputElement>(
    '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
  )!
}

const press = (target: Element, key: string) => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}

/** every listed command is revealed as a connected control carrying its id */
async function revealAll() {
  const commands = await adapter!.commands()
  // docs/spec/command-search.md, Ranking: a well-known command ranks first for its exact name
  expectRanksFirst(commands, 'Reverb', 'effect.reverb')
  const ids = commands.map((command) => command.id)
  expect(new Set(ids).size).toBe(ids.length)
  for (const command of commands) {
    expect(command.id && command.name, command.id).toBeTruthy()
    if (command.place === 'shortcut' || command.place === 'context') continue
    // the Sound effects button stands in the File row, in no group that names its place
    if (command.id !== 'toolbar.sound-effects')
      expect(command.path.length, command.id).toBeGreaterThan(0)
    const element = await adapter!.reveal(command.id)
    expect(element?.isConnected, command.id).toBe(true)
    expect(element?.getAttribute('data-command'), command.id).toBe(command.id)
    // close what was opened, as Escape does
    if (element?.closest('[role="menu"]')) press(element, 'Escape')
  }
  return ids
}

describe('Audio command search', () => {
  it('audio: every searchable command can be located in the UI', async () => {
    press(await openSearch(), 'Escape')
    const ids = await revealAll()
    for (const id of [
      'toolbar.sound-effects',
      'toolbar.cut',
      'toolbar.trim',
      'effect.reverb',
      'insert.speech',
      'toolbar.zoomFit',
      'transport.play',
      'track.mute',
    ])
      expect(ids).toContain(id)
    // every toolbar group's command and every menu row carries an id
    for (const control of ui.host.querySelectorAll(
      '.gladoffice-toolbar-group button, .au-transport button, .au-head-row button',
    ))
      expect(control.getAttribute('data-command'), control.outerHTML).toBeTruthy()
    expect(aliasIds.length).toBeGreaterThan(10)
    for (const id of aliasIds) expect(ids, id).toContain(id)
  }, 60000)

  it('audio: every visible button has a command id', async () => {
    // the guard (docs/spec/command-search.md, Acceptance): a button added without an id fails
    press(await openSearch(), 'Escape')
    expect(commandlessControls(ui.host, GUARD_ALLOW)).toEqual([])
  }, 60000)

  it('audio: a command of a folded group is shown in the More menu', async () => {
    // a narrow row: every group folds into More
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(150)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ width: 100, height: 20 }),
    )
    press(await openSearch(), 'Escape')
    expect(
      ui.host
        .querySelector('.gladoffice-toolbar-group[data-toolbar-group="menus"]')!
        .hasAttribute('hidden'),
    ).toBe(true)
    await revealAll()
    const reverb = await adapter!.reveal('effect.reverb')
    expect(reverb?.closest('.gladoffice-toolbar-more-wrap')).toBeTruthy()
  }, 60000)

  it('audio: the search lists Reverb and Enter shows it without running it', async () => {
    const field = await openSearch()
    field.value = 'room'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(ui.host.querySelector('.gladoffice-command-search-list')!.textContent).toContain(
      'Reverb',
    )
    press(field, 'Enter')
    const reverb = () => ui.host.querySelector<HTMLElement>('[data-command="effect.reverb"]')
    await vi.waitFor(() => expect(document.activeElement).toBe(reverb()))
    expect(reverb()!.hasAttribute('data-spotlight')).toBe(true)
    // the Effects menu is open on it; no effect's dialog opened
    expect(
      ui.host.querySelector('[data-command="menu.effects"]')!.getAttribute('aria-expanded'),
    ).toBe('true')
    expect(ui.host.querySelector('[role="dialog"]:not(.gladoffice-command-search)')).toBeNull()
  })

  it('audio: the Keyboard shortcuts list’s keys are commands', async () => {
    press(await openSearch(), 'Escape')
    const commands = await adapter!.commands()
    const byId = new Map(commands.map((command) => [command.id, command]))
    expect(byId.get('shortcuts.list')?.name).toBe('Keyboard shortcuts')
    for (const row of AUDIO_SHORTCUT_ROWS) {
      const command = byId.get(`shortcut.${row.id}`)
      if (SHOWN.has(row.id)) {
        expect(command, row.id).toBeUndefined()
        continue
      }
      expect(command?.place, row.id).toBe('shortcut')
      expect(command?.shortcut, row.id).toBeTruthy()
    }
    // the keys that were shortcut-only (command-search.md, Known gaps)
    expect(byId.get('shortcut.trackEdges')).toMatchObject({ shortcut: 'Home, End' })
    expect(byId.get('shortcut.moveCursor')).toMatchObject({ shortcut: '←, →' })
    expect(byId.get('shortcut.cursorOnly')).toMatchObject({ shortcut: 'Esc' })
  }, 60000)

  it('audio: the commands Run can activate', async () => {
    press(await openSearch(), 'Escape')
    const direct = (await adapter!.commands()).filter((command) => command.direct)
    expect(direct.map((command) => command.id).sort()).toEqual(DIRECT)
    for (const command of direct) {
      const element = await adapter!.reveal(command.id)
      expect(element?.matches(CLICKABLE), command.id).toBe(true)
      if (element?.closest('[role="menu"]')) press(element, 'Escape')
    }
  }, 60000)
})
