// SPDX-License-Identifier: Apache-2.0
// The tab's playback control (docs/spec/shell.md, Playback control on the tab): the speaker
// button, the progress line and the popover.
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import type { OfficeFile, PlaybackCommand } from '@gladoffice/platform'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: { get: async (_key: string, fallback: unknown) => fallback, set: async () => {} },
    autosave: {
      put: async () => {},
      remove: async () => {},
      get: async () => {},
      list: async () => [],
    },
    files: { recent: async () => [], get: async () => undefined },
  },
}))
vi.mock('../../src/lib/theme.svelte', () => ({
  theme: { choice: 'light', effective: 'light' },
  toggleTheme: vi.fn(),
}))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: Record<string, string>) =>
    params ? `${key}(${Object.values(params).join(', ')})` : key,
  currentLang: () => 'en',
}))
vi.mock('../../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

const { default: Header } = await import('../../src/components/Header.svelte')
const workspace = await import('../../src/lib/workspace.svelte')
/**
 * The popover is a lazy module. The first import from the speaker's module asks vitest's main
 * process to resolve it, and on GitHub's runner, busy with the other workers, that took more
 * than the default second (ci.yml burn-ins, 2026-12-20), even with the module loaded already.
 */
const LAZY_OPEN = { timeout: 10_000 }

const file: OfficeFile = {
  id: 'song',
  name: 'Song.gladmusic',
  bytes: new Uint8Array([123]),
  mimeType: 'application/vnd.gladoffice.music+json',
  lastModified: 1,
}

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  vi.useRealTimers()
  if (component) await unmount(component)
  component = undefined
  for (const tab of [...workspace.workspace.tabs]) await workspace.closeTab(tab)
  document.body.replaceChildren()
})

/** A music tab beside Home, playing, with its editor's commands recorded. */
async function playingTab() {
  const tab = workspace.createTab('music', file)
  workspace.workspace.active = 'home'
  const commands: PlaybackCommand[] = []
  tab.channel = {
    postMessage: (message: { type: string; command?: PlaybackCommand }) => {
      if (message.type === 'playback') commands.push(message.command!)
    },
  } as unknown as MessagePort
  tab.playing = true
  tab.playback = { paused: false, position: 3, length: 12, seekable: true }
  component = mount(Header, { target: document.body })
  flushSync()
  const speaker = () => document.querySelector<HTMLButtonElement>('.tab-playback')!
  await vi.waitFor(() => expect(speaker()).not.toBeNull(), LAZY_OPEN)
  return { tab, commands, speaker }
}

it('the speaker button pauses and resumes without switching the tab', async () => {
  const { tab, commands, speaker } = await playingTab()
  const tabButton = document.getElementById(`tab-${tab.id}`)!
  // a sibling of the tab, never a control inside it
  expect(tabButton.querySelector('button, [tabindex]')).toBeNull()
  expect(speaker().previousElementSibling).toBe(tabButton)
  expect(speaker().getAttribute('aria-label')).toBe('pausePlaybackIn(Song.gladmusic)')
  expect(speaker().dataset.playback).toBe('playing')
  fireEvent.click(speaker())
  expect(commands).toEqual([{ action: 'pause' }])
  expect(workspace.workspace.active).toBe('home')

  // the editor reports the pause: a paused speaker, whose click plays on
  tab.playing = false
  tab.playback = { paused: true, position: 3, length: 12, seekable: true }
  flushSync()
  expect(speaker().dataset.playback).toBe('paused')
  expect(speaker().querySelector('[data-icon="paused"]')).not.toBeNull()
  expect(speaker().getAttribute('aria-label')).toBe('resumePlaybackIn(Song.gladmusic)')
  fireEvent.click(speaker())
  expect(commands.at(-1)).toEqual({ action: 'play' })
  expect(workspace.workspace.active).toBe('home')

  // silent: the button goes; a plain report keeps the old speaker icon
  tab.playback = undefined
  flushSync()
  expect(document.querySelector('.tab-playback')).toBeNull()
  expect(tabButton.querySelector('.tab-playing')).toBeNull()
  tab.playing = true
  flushSync()
  expect(tabButton.querySelector('.tab-playing')?.getAttribute('role')).toBe('img')
  expect(document.querySelector('.tab-playback')).toBeNull()
})

it("the tab's progress line follows the position", async () => {
  const { tab } = await playingTab()
  const line = () =>
    document.getElementById(`tab-${tab.id}`)!.querySelector<HTMLElement>('.tab-progress')
  // a scale, which the compositor animates without laying the page out again
  expect(line()?.style.transform).toBe('scaleX(0.25)')
  expect(line()?.style.inlineSize).toBe('')
  expect(line()?.getAttribute('aria-hidden')).toBe('true')
  tab.playback = { paused: false, position: 12, length: 12 }
  flushSync()
  expect(line()?.style.transform).toBe('scaleX(1)')
  // no length, no line
  tab.playback = { paused: false, position: 4 }
  flushSync()
  expect(line()).toBeNull()
})

it('the playback popover opens on hover and focus and closes on Escape', async () => {
  vi.useFakeTimers()
  const { commands, speaker } = await playingTab()
  const panel = () => document.querySelector<HTMLElement>('.tab-playback-panel')
  fireEvent.pointerEnter(speaker())
  vi.advanceTimersByTime(400)
  await vi.waitFor(() => {
    flushSync()
    expect(panel()).not.toBeNull()
  }, LAZY_OPEN)
  expect(speaker().getAttribute('aria-expanded')).toBe('true')
  expect(panel()!.getAttribute('aria-label')).toBe('playbackIn(Song.gladmusic)')
  expect(panel()!.querySelector('.tab-playback-time')?.textContent).toBe('0:03 / 0:12')
  fireEvent.click(panel()!.querySelector('.tab-playback-toggle')!)
  fireEvent.click(panel()!.querySelector('.tab-playback-stop')!)
  const slider = panel()!.querySelector<HTMLInputElement>('.tab-playback-seek')!
  expect(slider.disabled).toBe(false)
  expect(slider.getAttribute('aria-valuetext')).toBe('playbackPositionOf(0:03, 0:12)')
  slider.value = '6'
  fireEvent.input(slider)
  expect(commands).toEqual([
    { action: 'pause' },
    { action: 'stop' },
    { action: 'seek', position: 6 },
  ])
  // a drag's many inputs become a few seeks: the latest one wins
  for (const value of ['6.5', '7', '7.5', '8']) {
    slider.value = value
    fireEvent.input(slider)
  }
  vi.advanceTimersByTime(200)
  expect(commands.slice(3)).toEqual([{ action: 'seek', position: 8 }])
  // letting go within the limit sends nothing more at once: the last value follows in time
  slider.value = '8.5'
  fireEvent.input(slider)
  slider.value = '9'
  fireEvent.input(slider)
  fireEvent.change(slider)
  expect(commands.slice(4)).toEqual([{ action: 'seek', position: 8.5 }])
  vi.advanceTimersByTime(100)
  expect(commands.slice(4)).toEqual([
    { action: 'seek', position: 8.5 },
    { action: 'seek', position: 9 },
  ])
  // a seek still waiting for the limit when the popover closes goes then, not lost
  slider.value = '9.5'
  fireEvent.input(slider)
  expect(commands.at(-1)).toEqual({ action: 'seek', position: 9 })

  // Escape closes a hover-opened popover while the focus is elsewhere, and leaves it there
  const elsewhere = document.body.appendChild(document.createElement('button'))
  elsewhere.focus()
  fireEvent.keyDown(elsewhere, { key: 'Escape' })
  flushSync()
  expect(panel()).toBeNull()
  expect(commands.at(-1)).toEqual({ action: 'seek', position: 9.5 })
  expect(document.activeElement).toBe(elsewhere)
  fireEvent.pointerLeave(speaker())
  fireEvent.pointerEnter(speaker())
  vi.advanceTimersByTime(400)
  flushSync()
  expect(panel()).not.toBeNull()
  // an Escape in an editor frame, which keeps its keys, closes it too
  window.dispatchEvent(new CustomEvent('gladoffice-frame-escape'))
  flushSync()
  expect(panel()).toBeNull()
  fireEvent.pointerLeave(speaker())
  fireEvent.pointerEnter(speaker())
  vi.advanceTimersByTime(400)
  flushSync()
  expect(panel()).not.toBeNull()

  // leaving both closes it, after the grace to cross the gap
  fireEvent.pointerLeave(speaker())
  vi.advanceTimersByTime(100)
  fireEvent.pointerEnter(panel()!)
  vi.advanceTimersByTime(400)
  flushSync()
  expect(panel()).not.toBeNull()
  fireEvent.pointerLeave(panel()!)
  vi.advanceTimersByTime(300)
  flushSync()
  expect(panel()).toBeNull()

  // the keyboard: focus opens it at once, Tab reaches it, Escape closes it onto the speaker
  speaker().focus()
  flushSync()
  expect(panel()).not.toBeNull()
  expect(speaker().nextElementSibling).toBe(panel())
  const toggle = panel()!.querySelector<HTMLButtonElement>('.tab-playback-toggle')!
  toggle.focus()
  flushSync()
  fireEvent.keyDown(toggle, { key: 'Escape' })
  flushSync()
  expect(panel()).toBeNull()
  expect(document.activeElement).toBe(speaker())
  expect(speaker().getAttribute('aria-expanded')).toBe('false')
})

it('the slider is disabled when the editor cannot seek', async () => {
  const { tab, speaker } = await playingTab()
  tab.playback = { paused: false, position: 3, length: 12, seekable: false }
  speaker().focus()
  await vi.waitFor(() => {
    flushSync()
    expect(document.querySelector('.tab-playback-seek')).not.toBeNull()
  }, LAZY_OPEN)
  expect(document.querySelector<HTMLInputElement>('.tab-playback-seek')!.disabled).toBe(true)
})
