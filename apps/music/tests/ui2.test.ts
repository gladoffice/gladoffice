// SPDX-License-Identifier: Apache-2.0
/** The music editor UI, part 2 (docs/spec/music.md): tracks, chords, transpose, piano, song settings. */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { ArrowDown, ArrowUp, Copy, Trash2, User, VolumeOff, type IconNode } from 'lucide'
import { entries, pick } from './select-helpers'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { parseMusicFile, rests, serializeText, type MusicDoc } from '@gladoffice/music-core'
import { mountEditor } from '../src/index'
import { MusicController } from '../src/controller.svelte'
import { layoutScore } from '../src/full-score'
import { starterScore } from '../src/starter'
import { previewChords, suggestOps } from '../src/suggest'
import { en } from '../src/strings'
import { en as lateEn } from '../src/late/locales/en'
import canon from '../../../packages/music-library/library/pieces/classical-pachelbel-canon.gladmusic?raw'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
beforeAll(() => {
  // jsdom has no layout: every observed box is 960 px wide (the popovers observe theirs)
  globalThis.ResizeObserver ??= class {
    constructor(private callback: ResizeObserverCallback) {}
    observe(target: Element) {
      this.callback(
        [{ target, contentRect: { width: 960, height: 600 } } as unknown as ResizeObserverEntry],
        this as unknown as ResizeObserver,
      )
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  HTMLCanvasElement.prototype.getContext = (() => ({
    font: '',
    measureText: (text: string) => ({
      width: text.length * 10,
      actualBoundingBoxAscent: 8,
      actualBoundingBoxDescent: 2,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 10,
      fontBoundingBoxAscent: 10,
      fontBoundingBoxDescent: 3,
    }),
  })) as unknown as HTMLCanvasElement['getContext']
})
afterEach(() => {
  document.body.replaceChildren()
  localStorage.clear()
  vi.unstubAllGlobals()
})

/** The starter with Twinkle, Twinkle's first four bars as its melody. */
function twinkle(): MusicDoc {
  const doc = starterScore('Twinkle')
  const q = (pitch: number) => ({ pitch, dur: { base: 4 as const } })
  const h = (pitch: number) => ({ pitch, dur: { base: 2 as const } })
  const bars = [
    [q(60), q(60), q(67), q(67)],
    [q(69), q(69), h(67)],
    [q(65), q(65), q(64), q(64)],
    [q(62), q(62), h(60)],
  ]
  bars.forEach((notes, i) => (doc.sections[0]!.bars[i]!.notes.melody = notes))
  return doc
}

function context(file?: OfficeFile, extra: Partial<EditorContext> = {}): EditorContext {
  return {
    file,
    lang: 'en',
    platform: { dialogs: { alert: vi.fn(async () => {}) } } as unknown as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    ...extra,
  }
}
const file = (doc: MusicDoc, id = 'f1'): OfficeFile => ({
  id,
  name: 'song.gladmusic',
  bytes: new TextEncoder().encode(serializeText(doc)),
  mimeType: 'application/vnd.gladoffice.music+json',
  lastModified: 1,
})

async function open(doc: MusicDoc, extra: Partial<EditorContext> = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, context(file(doc), extra))
  flushSync()
  const saved = async () => parseMusicFile((await handle.save()).bytes)
  const button = (label: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ??
    [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    )!
  const click = (label: string) => flushSync(() => button(label).click())
  /** a native select's value set, or the shared Select's list opened and its row picked */
  const choose = (select: HTMLSelectElement | HTMLButtonElement, value: string) => {
    if (select instanceof HTMLButtonElement) return pick(select, value)
    flushSync(() => {
      select.value = value
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  /** the bar-number strip, once the systems are drawn */
  const barNumbers = async () => {
    // VexFlow and the notation font load cold on first use
    await vi.waitFor(
      () => expect(host.querySelectorAll('.music-bar-number').length).toBeGreaterThan(2),
      { timeout: 15_000 },
    )
    return [...host.querySelectorAll<HTMLButtonElement>('.music-bar-number')]
  }
  const tab = (label: string) =>
    flushSync(() =>
      [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
        .find((b) => b.textContent === label)!
        .click(),
    )
  return { host, handle, saved, button, click, choose, tab, barNumbers }
}

/** Opens the Transpose dialog, which loads on its first use. */
async function transposeDialog(ui: Awaited<ReturnType<typeof open>>): Promise<HTMLElement> {
  ui.click(en.transpose)
  return vi.waitFor(() => {
    const dialog = ui.host.querySelector<HTMLElement>('.music-transpose')
    // open, and its note values ready (the stretch engine loads with the dialog)
    if (!dialog?.querySelector('[data-stretch]:not([disabled])'))
      throw new Error('the Transpose dialog is not ready yet')
    return dialog
  }, 15_000) // the first open loads (here: transforms) the dialog's module cold
}

/** Opens a track row's Track settings (Tracks in the panel › Mixer rows). */
const settings = (row: Element) =>
  flushSync(() =>
    row.querySelector<HTMLButtonElement>(`button[aria-label="${en.trackSettings}"]`)!.click(),
  )

// docs/spec/music/editor.md, Top row; docs/spec/shell.md, Editor families
describe('music top row', () => {
  it("the top row takes the SVG family's buttons and dividers", async () => {
    const { host, handle } = await open(starterScore('Song'), { request: vi.fn() })
    const row = host.querySelector<HTMLElement>('.music-toolbar')!
    // the shared library button right after quick access, with Music's icon and label
    const library = row.querySelector<HTMLAnchorElement>('[data-music-library]')!
    expect(library.classList.contains('gladoffice-library-button')).toBe(true)
    // (its labelled group, for the command search's path, draws no box: display: contents)
    const item = library.closest('.music-toolbar-item') ?? library
    expect(item.previousElementSibling?.classList.contains('gladoffice-quick-access')).toBe(true)
    expect(library.querySelector('.gladoffice-library-button-label')?.textContent).toBe(
      en.libraryShort,
    )
    expect(library.title).toBe(en.libraryTooltip)
    expect(library.querySelectorAll('svg path')).toHaveLength(2)
    expect(library.querySelector('svg circle')?.namespaceURI).toBe('http://www.w3.org/2000/svg')
    // each group (view, transport, marks, bars) starts with the shared divider
    for (const group of row.querySelectorAll(':scope > .music-group'))
      expect(group.firstElementChild?.classList.contains('gladoffice-tool-separator')).toBe(true)
    expect(row.querySelectorAll(':scope > .music-group')).toHaveLength(4)
    // Keyboard shortcuts left the top row for the status bar (editors.md, Keyboard shortcuts button)
    expect(row.querySelector(`button[aria-label="${en.shortcutsHelp}"]`)).toBeNull()
    handle.dispose()
  })
})

describe('music tracks in the panel', () => {
  it('music tracks: add, duplicate, reorder and delete as undoable steps', async () => {
    const ui = await open(starterScore('Song'))
    const ids = async () => (await ui.saved()).tracks.map((t) => t.id)
    const form = ui.host.querySelector<HTMLFormElement>('.music-add-track')!
    const [kind, preset] = [...form.querySelectorAll<HTMLButtonElement>('[role="combobox"]')]
    ui.choose(kind!, 'bass')
    ui.choose(preset!, 'cello')
    flushSync(() => form.requestSubmit())
    let doc = await ui.saved()
    expect(doc.tracks.at(-1)).toMatchObject({ kind: 'auto', role: 'bass' })
    expect(doc.tracks.at(-1)!.instrument.preset).toBe('cello')
    ui.choose(kind!, 'notes')
    ui.choose(preset!, '')
    flushSync(() => form.requestSubmit())
    expect((await ui.saved()).tracks.at(-1)!.kind).toBe('notes')
    // the melody's copy goes right after it, then up above it
    const melody = () => ui.host.querySelector('[data-track="melody"]')!
    settings(melody())
    flushSync(() =>
      melody().querySelector<HTMLButtonElement>(`[aria-label="${en.duplicateTrack}"]`)!.click(),
    )
    const id = (await ids())[1]!
    expect(id).toMatch(/^melody-/)
    const copy = () => ui.host.querySelector(`[data-track="${id}"]`)!
    settings(copy())
    flushSync(() =>
      copy().querySelector<HTMLButtonElement>(`[aria-label="${en.moveTrackUp}"]`)!.click(),
    )
    expect((await ids()).slice(0, 2)).toEqual([id, 'melody'])
    flushSync(() =>
      copy().querySelector<HTMLButtonElement>(`[aria-label="${en.deleteTrack}"]`)!.click(),
    )
    expect(await ids()).not.toContain(id)
    expect(ui.host.textContent).toContain('was deleted. Undo brings it back.')
    await ui.handle.undo!()
    expect((await ids())[0]).toBe(id)
    // the Convert to notes (freeze) path is untouched: auto tracks still offer it
    doc = await ui.saved()
    expect(doc.tracks.some((t) => t.kind === 'auto')).toBe(true)
    ui.handle.dispose()
  })
})

describe('music add track placement', () => {
  it('Add track sits at the top of the Tracks tab, above the tracks', async () => {
    const ui = await open(starterScore('Song'))
    const form = ui.host.querySelector('.music-add-track')!
    const first = ui.host.querySelector('.music-track')!
    expect(form.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    ui.handle.dispose()
  })
})

describe('music new notes tracks', () => {
  it("a new notes track gets a numbered name, is selected and starts in its instrument's octave", async () => {
    const ui = await open(starterScore('Song'))
    const form = ui.host.querySelector<HTMLFormElement>('.music-add-track')!
    const [kind, preset] = [...form.querySelectorAll<HTMLButtonElement>('[role="combobox"]')]
    ui.choose(kind!, 'notes')
    ui.choose(preset!, '')
    flushSync(() => form.requestSubmit())
    ui.choose(preset!, 'cello')
    flushSync(() => form.requestSubmit())
    const doc = await ui.saved()
    const notes = doc.tracks.filter((t) => t.kind === 'notes')
    expect(notes.map((t) => t.name)).toEqual(['Melody', 'Melody 2', 'Melody 3'])
    // the new track is the edited one, its first event selected
    expect(ui.host.querySelector('.music-status')?.textContent).toContain('Melody 3')
    const score = ui.host.querySelector<HTMLElement>('.music-score')!
    flushSync(() => score.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true })))
    const written = (await ui.saved()).sections[0]!.bars[0]!.notes[notes[2]!.id]![0]!.pitch!
    // the cello's octave: C4 at most, not the treble default C5
    expect(written).toBeLessThanOrEqual(60)
    ui.handle.dispose()
  })
})

/** A button's icon as drawn: no text, only the icon's elements and their attributes, without Svelte's scope class */
function drawn(button: HTMLButtonElement) {
  expect(button.textContent?.trim()).toBe('')
  const svg = button.querySelector('svg[aria-hidden="true"]')!
  return [...svg.children].map((el) => [
    el.tagName,
    Object.fromEntries(
      [...el.attributes].filter((a) => a.name !== 'class').map((a) => [a.name, a.value]),
    ),
  ])
}
const drawing = (icon: IconNode) =>
  icon.map(([tag, attrs]) => [
    tag,
    Object.fromEntries(
      Object.entries(attrs)
        .filter(([, value]) => value !== undefined)
        .map(([name, value]) => [name, String(value)]),
    ),
  ])

describe('music track names and mix', () => {
  it('mute and solo are named in full, a muted staff is dimmed and the lowest note shows its name', async () => {
    const ui = await open(twinkle())
    await ui.barNumbers()
    const melody = ui.host.querySelector('.music-track[data-track="melody"]')!
    const mute = melody.querySelector<HTMLButtonElement>(`button[aria-label="${en.mute}"]`)!
    const solo = melody.querySelector<HTMLButtonElement>(`button[aria-label="${en.solo}"]`)!
    expect(drawn(mute)).toEqual(drawing(VolumeOff))
    expect(drawn(solo)).toEqual(drawing(User))
    flushSync(() => mute.click())
    await vi.waitFor(() =>
      expect(
        [...ui.host.querySelectorAll('.music-staff-name.muted')].map((n) => n.textContent),
      ).toEqual([en.track_melody]),
    )
    for (const row of ui.host.querySelectorAll('.music-track')) settings(row)
    const actions = [...melody.querySelectorAll<HTMLButtonElement>('.music-track-actions button')]
    expect(actions.map((b) => b.getAttribute('aria-label'))).toEqual([
      en.moveTrackUp,
      en.moveTrackDown,
      en.duplicateTrack,
      en.deleteTrack,
    ])
    expect(actions.map(drawn)).toEqual([ArrowUp, ArrowDown, Copy, Trash2].map(drawing))
    const register = [...ui.host.querySelectorAll<HTMLLabelElement>('.music-panel label')].find(
      (l) => l.querySelector('span')?.textContent === en.register,
    )!
    const low = Number(register.querySelector('input')!.value)
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
    expect(register.querySelector('output')?.textContent).toBe(
      `${names[low % 12]}${Math.floor(low / 12) - 1}`,
    )
    ui.handle.dispose()
  })
})

describe('music mixer rows', () => {
  it('keys of an input method neither finish nor cancel a track rename; Enter does', async () => {
    const ui = await open(starterScore('Song'))
    const name = ui.host.querySelector('.music-track .music-track-name')!
    flushSync(() => name.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    const field = () => ui.host.querySelector<HTMLInputElement>('.music-track-name-input')
    field()!.value = '主旋律'
    const press = (init: KeyboardEventInit) =>
      flushSync(() => {
        field()!.dispatchEvent(
          new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
        )
      })
    press({ key: 'Enter', keyCode: 229 })
    press({ key: 'Escape', keyCode: 229 })
    expect(field()).not.toBeNull()
    press({ key: 'Enter' })
    expect(field()).toBeNull()
    expect((await ui.saved()).tracks.some((track) => track.name === '主旋律')).toBe(true)
    ui.handle.dispose()
  })

  it('each track is a compact mixer row: name, instrument, level, pan, mute and solo, the rest behind Track settings', async () => {
    const ui = await open(starterScore('Song'))
    const rows = [...ui.host.querySelectorAll('.music-track')]
    expect(rows).toHaveLength(starterScore('Song').tracks.length)
    for (const row of rows) {
      expect(row.querySelector('.music-track-name')).not.toBeNull()
      expect(row.querySelector(`[role="combobox"][aria-label="${en.instrument}"]`)).not.toBeNull()
      expect(row.querySelector(`input[type="range"][aria-label="${en.gain}"]`)).not.toBeNull()
      expect(row.querySelector(`input[type="range"][aria-label="${en.pan}"]`)).not.toBeNull()
      expect(row.querySelector(`button[aria-label="${en.mute}"]`)).not.toBeNull()
      expect(row.querySelector(`button[aria-label="${en.solo}"]`)).not.toBeNull()
      // the rest starts closed
      const toggle = row.querySelector(`button[aria-label="${en.trackSettings}"]`)!
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      expect(row.querySelector(`button[aria-label="${en.deleteTrack}"]`)).toBeNull()
      expect(row.querySelector('.music-track-name-field')).toBeNull()
    }
    const melody = ui.host.querySelector('.music-track[data-track="melody"]')!
    settings(melody)
    expect(
      melody
        .querySelector(`button[aria-label="${en.trackSettings}"]`)!
        .getAttribute('aria-expanded'),
    ).toBe('true')
    expect(melody.querySelector(`button[aria-label="${en.deleteTrack}"]`)).not.toBeNull()
    expect(melody.querySelector('.music-track-name-field')).not.toBeNull()
    // the row's level and pan are the song's mix
    const level = melody.querySelector<HTMLInputElement>(`input[aria-label="${en.gain}"]`)!
    flushSync(() => {
      level.value = '-9'
      level.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const pan = melody.querySelector<HTMLInputElement>(`input[aria-label="${en.pan}"]`)!
    flushSync(() => {
      pan.value = '0.5'
      pan.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const mix = (await ui.saved()).tracks.find((t) => t.id === 'melody')!.mix
    expect(mix).toMatchObject({ gainDb: -9, pan: 0.5 })
    expect(level.title).toContain('-9')
    ui.handle.dispose()
  })

  it("Mix for a section sets that section's level and mute, one undoable step each", async () => {
    const doc = starterScore('Song')
    doc.sections.push({ ...structuredClone(doc.sections[0]!), id: 'chorus', name: 'Chorus' })
    doc.form.push('chorus')
    const ui = await open(doc)
    const scope = ui.host.querySelector<HTMLButtonElement>(
      `[role="combobox"][aria-label="${en.mixFor}"]`,
    )!
    expect(scope.value).toBe('')
    expect(entries(scope).map((o) => o.label)).toEqual([
      en.wholeSong,
      doc.sections[0]!.name,
      'Chorus',
    ])
    ui.choose(scope, 'chorus')
    const row = () => ui.host.querySelector('.music-track[data-track="melody"]')!
    const level = row().querySelector<HTMLInputElement>(`input[aria-label="${en.gain}"]`)!
    // a section's level is an offset: 0 is the track's own level
    expect(level.value).toBe('0')
    flushSync(() => {
      level.value = '-6'
      level.dispatchEvent(new Event('change', { bubbles: true }))
    })
    flushSync(() =>
      row().querySelector<HTMLButtonElement>(`button[aria-label="${en.mute}"]`)!.click(),
    )
    let saved = await ui.saved()
    expect(saved.sections.find((s) => s.id === 'chorus')!.mix).toEqual({
      melody: { gainDb: -6, mute: true },
    })
    // the song's own mix is untouched
    expect(saved.tracks.find((t) => t.id === 'melody')!.mix).toEqual(
      doc.tracks.find((t) => t.id === 'melody')!.mix,
    )
    expect(
      row().querySelector(`button[aria-label="${en.mute}"]`)!.getAttribute('aria-pressed'),
    ).toBe('true')
    // back to the whole song: the row shows the song's level and mute again
    ui.choose(scope, '')
    expect(
      row().querySelector(`button[aria-label="${en.mute}"]`)!.getAttribute('aria-pressed'),
    ).toBe('false')
    // one undo takes back the mute only
    await ui.handle.undo!()
    saved = await ui.saved()
    expect(saved.sections.find((s) => s.id === 'chorus')!.mix).toEqual({ melody: { gainDb: -6 } })
    ui.handle.dispose()
  })
})

describe('music accompaniment styles', () => {
  it('Drum fills in the Tracks tab is one undoable step, shown for a kit alone', async () => {
    const ui = await open(starterScore('Song'))
    const box = () =>
      [...ui.host.querySelectorAll<HTMLLabelElement>('.music-check')]
        .find((label) => label.textContent!.trim() === en.drumFills)
        ?.querySelector('input')
    expect(box()!.checked).toBe(false)
    box()!.click()
    expect((await ui.saved()).global.fills).toBe(true)
    expect(box()!.checked).toBe(true)
    await ui.handle.undo!()
    flushSync()
    expect(box()!.checked).toBe(false)
    expect((await ui.saved()).global.fills).toBeUndefined()
    ui.handle.dispose()
    const bare = starterScore('Song')
    bare.tracks = bare.tracks.filter((track) => track.role !== 'drums')
    const other = await open(bare)
    expect(box.call(null)).toBeUndefined()
    other.handle.dispose()
  })

  it('Add intro and Add ending in the Song tab add a section each, one undoable step', async () => {
    const ui = await open(starterScore('Song'))
    ui.tab(en.song)
    const button = (label: string) =>
      [...ui.host.querySelectorAll<HTMLButtonElement>('.music-section-row button')].find(
        (candidate) => candidate.textContent!.trim() === label,
      )!
    const before = await ui.saved()
    button(en.addIntro).click()
    button(en.addEnding).click()
    const after = await ui.saved()
    expect(after.sections.map((s) => s.name)).toEqual([
      en.intro,
      ...before.sections.map((s) => s.name),
      en.outro,
    ])
    await ui.handle.undo!()
    await ui.handle.undo!()
    expect((await ui.saved()).form).toEqual(before.form)
    ui.handle.dispose()
  })

  it("an accompaniment style sets the band's patterns in one undoable step", async () => {
    const ui = await open(starterScore('Song'))
    const style = ui.host.querySelector<HTMLButtonElement>(
      `[role="combobox"][aria-label="${en.accompanimentStyle}"]`,
    )!
    expect(entries(style).map((o) => o.label)).toEqual([
      en.chooseStyle,
      en.style_none,
      en.style_pop,
      en.style_ballad,
      en.style_rock,
      en.style_disco,
      en.style_bossa,
      en.style_latin,
      en.style_funk,
      en.style_reggae,
      en.style_country,
    ])
    const before = await ui.saved()
    ui.choose(style, 'rock')
    const after = await ui.saved()
    const bass = (doc: MusicDoc) =>
      doc.tracks.find((t) => t.id === 'bass')!.pattern as { hits: unknown[] }
    expect(bass(after).hits).toHaveLength(8)
    expect(style.value).toBe('')
    await ui.handle.undo!()
    const undone = await ui.saved()
    expect(undone.tracks.map((t) => t.pattern)).toEqual(before.tracks.map((t) => t.pattern))
    ui.handle.dispose()
  })

  it('with a section in Mix for, the style applies to that section alone', async () => {
    const doc = starterScore('Song')
    doc.sections.push({ ...structuredClone(doc.sections[0]!), id: 'chorus', name: 'Chorus' })
    doc.form.push('chorus')
    const ui = await open(doc)
    const combo = (label: string) =>
      ui.host.querySelector<HTMLButtonElement>(`[role="combobox"][aria-label="${label}"]`)!
    ui.choose(combo(en.mixFor), 'chorus')
    const before = await ui.saved()
    ui.choose(combo(en.accompanimentStyle), 'rock')
    let saved = await ui.saved()
    expect(saved.tracks).toEqual(before.tracks)
    expect(saved.sections[0]).toEqual(before.sections[0])
    const chorus = () => saved.sections.find((s) => s.id === 'chorus')!
    expect((chorus().patterns!.bass as { hits: unknown[] }).hits).toHaveLength(8)
    // No accompaniment there: the band stays, silent in the chorus
    ui.choose(combo(en.accompanimentStyle), 'none')
    saved = await ui.saved()
    expect(saved.tracks.map((t) => t.id)).toEqual(before.tracks.map((t) => t.id))
    expect(Object.values(chorus().patterns!).every((p) => p === null)).toBe(true)
    await ui.handle.undo!()
    await ui.handle.undo!()
    expect(await ui.saved()).toEqual(before)
    // offered only where the section has something of its own
    const labels = () => entries(combo(en.accompanimentStyle)).map((o) => o.label)
    expect(labels()).not.toContain(en.likeWholeSong)
    ui.choose(combo(en.accompanimentStyle), 'rock')
    expect(labels()).toContain(en.likeWholeSong)
    ui.choose(combo(en.accompanimentStyle), 'inherit')
    expect(await ui.saved()).toEqual(before)
    await ui.handle.undo!()
    saved = await ui.saved()
    expect((chorus().patterns!.bass as { hits: unknown[] }).hits).toHaveLength(8)
    await ui.handle.undo!()
    expect(await ui.saved()).toEqual(before)
    ui.handle.dispose()
  })

  it('No accompaniment in the Tracks tab removes the band in one undoable step', async () => {
    // 6/8: no style fits, No accompaniment is still offered
    const doc = starterScore('Song')
    doc.global = { ...doc.global, timeSig: [6, 8] }
    const ui = await open(doc)
    const style = ui.host.querySelector<HTMLButtonElement>(
      `[role="combobox"][aria-label="${en.accompanimentStyle}"]`,
    )!
    expect(entries(style).map((o) => o.label)).toEqual([
      en.chooseStyle,
      en.style_none,
      en.style_ballad68,
    ])
    const before = await ui.saved()
    ui.choose(style, 'none')
    const after = await ui.saved()
    expect(after.tracks.map((t) => t.id)).toEqual(['melody'])
    expect(after.sections.map((s) => s.bars.map((b) => b.chords))).toEqual(
      before.sections.map((s) => s.bars.map((b) => b.chords)),
    )
    // nothing left to restyle: the select goes
    expect(
      ui.host.querySelector(`[role="combobox"][aria-label="${en.accompanimentStyle}"]`),
    ).toBeNull()
    await ui.handle.undo!()
    expect((await ui.saved()).tracks.map((t) => t.id)).toEqual(before.tracks.map((t) => t.id))
    ui.handle.dispose()
  })
})

describe('music phone listen layout', () => {
  /** a phone-sized window: (max-width: 639px) matches, nothing else does */
  const phone = () =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width: 639px'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }))
  const keys = (ui: Awaited<ReturnType<typeof open>>, ...list: KeyboardEventInit[]) => {
    const score = ui.host.querySelector<HTMLElement>('.music-score')!
    for (const init of list)
      flushSync(() => score.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init })))
  }
  const melodyNotes = (doc: MusicDoc) =>
    doc.sections[0]!.bars.flatMap((b) => b.notes.melody ?? []).filter((e) => e.pitch !== null)
      .length

  it('a phone-sized window opens a score in the listen layout, which cannot edit it until Edit', async () => {
    phone()
    const ui = await open(twinkle())
    const root = ui.host.querySelector('.gladoffice-music')!
    expect(root.classList.contains('listening')).toBe(true)
    // select every bar and clear them: refused while listening
    keys(ui, { key: 'a', ctrlKey: true }, { key: 'Delete' })
    expect(melodyNotes(await ui.saved())).toBe(14)
    ui.click(en.editScore)
    expect(root.classList.contains('listening')).toBe(false)
    expect(ui.host.querySelector(`button[aria-label="${en.editScore}"]`)).toBeNull()
    keys(ui, { key: 'a', ctrlKey: true }, { key: 'Delete' })
    expect(melodyNotes(await ui.saved())).toBe(0)
    ui.handle.dispose()
  })

  it('a new song on a phone opens for editing', async () => {
    phone()
    const ui = await open(starterScore('Song'))
    expect(ui.host.querySelector('.gladoffice-music')!.classList.contains('listening')).toBe(false)
    ui.handle.dispose()
  })
})

describe('music chords suggested from the melody', () => {
  it('music suggest chords previews in colour and accepts as one undo step', async () => {
    const ui = await open(twinkle())
    expect(ui.host.querySelector('.music-chord.preview')).toBeNull()
    ui.click(en.suggestChords)
    // previewed, not applied: the score keeps its chords
    expect(ui.host.querySelector('.music-suggestion')?.textContent).toContain(en.suggestPreview)
    await vi.waitFor(
      () => expect(ui.host.querySelectorAll('.music-chord.preview').length).toBeGreaterThan(0),
      { timeout: 15_000 },
    )
    const chords = (doc: MusicDoc) =>
      doc.sections[0]!.bars.slice(0, 4).map((b) => b.chords!.map((c) => c.symbol).join(' '))
    expect(chords(await ui.saved())).toEqual(['C', 'G', 'Am', 'F'])
    ui.click(en.cancel)
    expect(ui.host.querySelector('.music-suggestion')).toBeNull()
    ui.click(en.suggestChords)
    ui.click(en.accept)
    expect(chords(await ui.saved())).toEqual(['C', 'F C', 'F C', 'G C'])
    expect(ui.host.querySelector('.music-chord.preview')).toBeNull()
    // the bars without melody keep theirs; one undo restores the starter's chords
    expect((await ui.saved()).sections[0]!.bars[4]!.chords![0]!.symbol).toBe('C')
    await ui.handle.undo!()
    expect(chords(await ui.saved())).toEqual(['C', 'G', 'Am', 'F'])
    ui.handle.dispose()
  })

  it('music suggest chords covers the selected bars only and shows for a melody without auto tracks', async () => {
    const doc = twinkle()
    const ops = suggestOps(doc, 'melody', [{ section: doc.sections[0]!.id, bar: 2, toBar: 2 }])
    const preview = previewChords(doc, ops)!
    expect([...preview.chords.keys()]).toEqual([`${doc.sections[0]!.id}:2`])
    expect(preview.chords.get(`${doc.sections[0]!.id}:2`)!.map((c) => c.symbol)).toEqual(['F', 'C'])
    // nothing to suggest from: no melody
    expect(
      previewChords(starterScore('x'), suggestOps(starterScore('x'), 'melody', null)),
    ).toBeNull()
    const notesOnly = twinkle()
    notesOnly.tracks = notesOnly.tracks.filter((t) => t.kind === 'notes')
    const ui = await open(notesOnly)
    // an imported melody has no accompaniment track: Suggest chords still writes symbols
    const suggestButton = ui.host.querySelector<HTMLButtonElement>('.music-suggest')!
    expect(suggestButton).not.toBeNull()
    flushSync(() => suggestButton.click())
    expect(ui.host.querySelector('.music-suggestion')).not.toBeNull()
    ui.handle.dispose()
  })
})

describe('music transpose, piano and song settings', () => {
  it('music transpose: the whole song by an interval, or the selection', async () => {
    const ui = await open(twinkle())
    const dialog = await transposeDialog(ui)
    ui.choose(dialog.querySelector<HTMLButtonElement>('[role="combobox"]')!, '-3')
    flushSync(() => dialog.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click())
    const doc = await ui.saved()
    expect(doc.global.key).toBe('A major')
    expect(doc.sections[0]!.bars[0]!.notes.melody![0]!.pitch).toBe(57)
    expect(doc.sections[0]!.bars[1]!.chords![0]!.symbol).toBe('E')
    // the selection: bar 1 picked on the bar strip, a major second up
    const strip = await ui.barNumbers()
    flushSync(() => strip[0]!.click())
    const again = await transposeDialog(ui)
    expect(again.querySelector<HTMLInputElement>('input[value="selection"]')!.checked).toBe(true)
    flushSync(() => again.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click())
    const after = await ui.saved()
    expect(after.sections[0]!.bars[0]!.notes.melody![0]!.pitch).toBe(59)
    expect(after.sections[0]!.bars[1]!.notes.melody![0]!.pitch).toBe(66)
    expect(after.global.key).toBe('A major')
    ui.handle.dispose()
  })

  it('music transpose dialog doubles or halves note values for the whole song or the selection', async () => {
    const ui = await open(twinkle())
    const bars = twinkle().sections[0]!.bars.length
    const dialog = await transposeDialog(ui)
    expect(dialog.querySelector('.music-note-values')!.textContent).toContain(lateEn.noteValues)
    flushSync(() => dialog.querySelector<HTMLButtonElement>('[data-stretch="2"]')!.click())
    const doubled = await ui.saved()
    expect(doubled.sections[0]!.bars).toHaveLength(bars * 2)
    // quarters became halves; the time signature and tempo stay
    expect(doubled.sections[0]!.bars[0]!.notes.melody!.map((e) => e.dur.base)).toEqual([2, 2])
    expect(doubled.global.timeSig).toEqual(twinkle().global.timeSig)
    expect(doubled.global.bpm).toBe(twinkle().global.bpm)
    expect(ui.host.querySelector('.music-transpose')).toBeNull()
    // the selection: bars 1 and 2 picked on the bar strip, halved into one bar
    const strip = await ui.barNumbers()
    flushSync(() => strip[0]!.click())
    flushSync(() =>
      strip[1]!.dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true })),
    )
    const again = await transposeDialog(ui)
    expect(again.querySelector<HTMLInputElement>('input[value="selection"]')!.checked).toBe(true)
    flushSync(() => again.querySelector<HTMLButtonElement>('[data-stretch="0.5"]')!.click())
    const halved = await ui.saved()
    expect(halved.sections[0]!.bars).toHaveLength(bars * 2 - 1)
    expect(halved.sections[0]!.bars[0]!.notes.melody!.map((e) => e.dur.base)).toEqual([4, 4, 4, 4])
    // the selection follows the bars: the merged bar 1 alone, not the old bars 1 and 2
    const pressed = (await ui.barNumbers()).map((b) => b.getAttribute('aria-pressed'))
    expect(pressed.slice(0, 3)).toEqual(['true', 'false', 'false'])
    // and the bar commands work on it
    expect(
      ui.host.querySelector<HTMLButtonElement>('[data-command="music.deleteBar"]')!.disabled,
    ).toBe(false)
    // one undo step, with the dialog open on Selection, brings the two bars back; the
    // selection that meant them goes, and no button applies to the whole song instead
    const shown = await transposeDialog(ui)
    expect(shown.querySelector<HTMLInputElement>('input[value="selection"]')!.checked).toBe(true)
    await ui.handle.undo!()
    flushSync()
    expect((await ui.saved()).sections[0]!.bars).toHaveLength(bars * 2)
    for (const button of shown.querySelectorAll<HTMLButtonElement>(
      '[data-stretch], .gladoffice-dialog-primary',
    ))
      expect(button.disabled).toBe(true)
    const after = (await ui.barNumbers()).map((b) => b.getAttribute('aria-pressed'))
    expect(after.filter((p) => p === 'true')).toEqual([])
    ui.handle.dispose()
  })

  it('music editor refuses to save a score that would not open', async () => {
    const apply = vi.spyOn(MusicController.prototype, 'apply')
    const ui = await open(twinkle())
    try {
      // an edit, to reach the controller and make the score unsaved
      const dialog = await transposeDialog(ui)
      flushSync(() => dialog.querySelector<HTMLButtonElement>('[data-stretch="2"]')!.click())
      const controller = apply.mock.contexts[0] as MusicController
      const good = await ui.handle.save()
      expect(parseMusicFile(good.bytes).sections[0]!.bars).toHaveLength(16)
      // a score no op makes, as a bug could, in a new step (a score read back once is not
      // read again): the save is refused, nothing is written
      controller.apply([{ op: 'setMeta', title: 'Next step' }])
      controller.doc.sections[0]!.bars[0]!.tempoAt = [{ at: 9999, bpm: 90 }]
      await expect(ui.handle.save()).rejects.toThrow(en.scoreNotSaved)
      // nor is a background recovery copy made of it: the shell keeps the last readable one
      await expect(ui.handle.save({ background: true })).rejects.toThrow(en.scoreNotSaved)
      // undone, the score is the one already read back: both are made again
      controller.undo()
      await expect(ui.handle.save({ background: true })).resolves.toHaveProperty('bytes')
      await expect(ui.handle.save()).resolves.toHaveProperty('bytes')
    } finally {
      apply.mockRestore()
      ui.handle.dispose()
    }
  })

  it('music transpose dialog says why note values cannot be halved', async () => {
    const doc = twinkle()
    doc.sections[0]!.bars[0]!.notes.melody = [{ pitch: 60, dur: { base: 64 } }, ...rests(189)]
    const ui = await open(doc)
    const dialog = await transposeDialog(ui)
    flushSync(() => dialog.querySelector<HTMLButtonElement>('[data-stretch="0.5"]')!.click())
    expect(dialog.querySelector('[role="alert"]')!.textContent).toBe(lateEn.noteValuesTooShort)
    expect(ui.host.querySelector('.music-transpose')).not.toBeNull()
    expect((await ui.saved()).sections[0]!.bars).toHaveLength(doc.sections[0]!.bars.length)
    ui.handle.dispose()
  })

  it('the Transpose and Chord dialogs take the dialog frame: a title bar with a close button, the primary last', async () => {
    const ui = await open(twinkle())
    const dialog = await transposeDialog(ui)
    expect(dialog.classList.contains('gladoffice-dialog')).toBe(true)
    expect(dialog.querySelector('.gladoffice-dialog-title')!.textContent).toBe(en.transpose)
    const actions = [...dialog.querySelectorAll('.gladoffice-dialog-actions button')]
    expect(actions.map((button) => button.textContent)).toEqual([en.cancel, en.apply])
    expect(actions.at(-1)!.classList.contains('gladoffice-dialog-primary')).toBe(true)
    // the close button is Cancel by another name: nothing is transposed
    flushSync(() => dialog.querySelector<HTMLButtonElement>('.gladoffice-dialog-close')!.click())
    expect(ui.host.querySelector('.music-transpose')).toBeNull()
    expect((await ui.saved()).global.key).toBe(twinkle().global.key)
    ui.handle.dispose()
  })

  it('the Transpose dialog takes the keyboard focus and Cancel gives it back to the button', async () => {
    const ui = await open(twinkle())
    ui.button(en.transpose).focus()
    const dialog = await transposeDialog(ui)
    expect(document.activeElement).toBe(dialog.querySelector('input:checked'))
    const cancel = dialog.querySelector<HTMLButtonElement>('.gladoffice-dialog-actions button')!
    cancel.focus()
    flushSync(() => cancel.click())
    expect(document.activeElement).toBe(ui.button(en.transpose))
    ui.handle.dispose()
  })

  it('music popovers are auto popovers that close through their toggle event', async () => {
    const ui = await open(twinkle())
    const show = vi.spyOn(HTMLElement.prototype, 'showPopover')
    const pop = await transposeDialog(ui)
    expect(pop.getAttribute('popover')).toBe('auto')
    expect(show).toHaveBeenCalledOnce()
    expect(pop.style.left).not.toBe('')
    // Escape or a press outside closes it in the browser (light dismiss); the editor
    // hears the toggle event and drops it
    flushSync(() => pop.dispatchEvent(Object.assign(new Event('toggle'), { newState: 'closed' })))
    expect(ui.host.querySelector('.music-transpose')).toBeNull()
    expect(ui.button(en.transpose).getAttribute('aria-expanded')).toBe('false')
    show.mockRestore()
    ui.handle.dispose()
  })

  it('music piano keyboard writes notes at the cursor and adds chord notes with Shift', async () => {
    const ui = await open(starterScore('Song'))
    expect(ui.host.querySelector('.music-piano')).toBeNull()
    ui.click(en.pianoKeyboard)
    expect(ui.button(en.pianoKeyboard).getAttribute('aria-expanded')).toBe('true')
    expect(localStorage.getItem('gladoffice.music.piano')).toBe('on')
    const key = (pitch: number) =>
      ui.host.querySelector<HTMLButtonElement>(`.music-piano-key[data-pitch="${pitch}"]`)!
    expect(key(61).getAttribute('aria-label')).toBe('C#4')
    flushSync(() => key(64).click())
    flushSync(() => key(67).click())
    let melody = (await ui.saved()).sections[0]!.bars[0]!.notes.melody!
    expect(melody.slice(0, 2).map((e) => [e.pitch, e.dur.base])).toEqual([
      [64, 4],
      [67, 4],
    ])
    // the cursor moved on to the rest after them; go back to the G and add a C above
    ui.host
      .querySelector('.gladoffice-music')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    flushSync()
    flushSync(() =>
      key(72).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })),
    )
    melody = (await ui.saved()).sections[0]!.bars[0]!.notes.melody!
    expect(melody[1]).toMatchObject({ pitch: 67, chord: [72] })
    ui.click(en.pianoKeyboard)
    expect(ui.host.querySelector('.music-piano')).toBeNull()
    ui.handle.dispose()
  })

  it('a time signature change that removes notes says how many', async () => {
    const ui = await open(twinkle(), {})
    ui.tab(en.song)
    const select = [...ui.host.querySelectorAll<HTMLElement>('.music-panel .music-field')]
      .find((l) => l.querySelector('span')?.textContent === en.timeSignature)!
      .querySelector<HTMLButtonElement>('[role="combobox"]')!
    const message = () => ui.host.querySelector('.music-message')?.textContent ?? null
    // 4/4 to 3/4: the fourth beat of every melody bar goes (bars 1 and 3 had a note there)
    ui.choose(select, '3/4')
    expect(message()).toBe(
      'Notes that no longer fit the new time signature were removed: 2. Undo brings them back.',
    )
    // back to 4/4 removes nothing
    ui.choose(select, '4/4')
    expect(message()).toBeNull()
    ui.handle.dispose()
  })

  it('music song tab sets the pickup, changes at a bar and the tempo mark toggle', async () => {
    const ui = await open(twinkle(), {})
    ui.tab(en.song)
    const field = (label: string) =>
      [
        ...ui.host.querySelectorAll<HTMLElement>('.music-panel label, .music-panel .music-field'),
      ].find((l) => l.querySelector('span')?.textContent === label)!
    // the tempo lives in the transport; the Song tab only offers the mark on the score
    expect(field(en.tempo)).toBeUndefined()
    const show = field(en.showTempo).querySelector('input')!
    expect(show.checked).toBe(false)
    flushSync(() => show.click())
    expect(localStorage.getItem('gladoffice.music.tempoMark:f1')).toBe('on')
    ui.choose(field(en.pickup).querySelector<HTMLButtonElement>('[role="combobox"]')!, '48')
    expect((await ui.saved()).sections[0]!.bars[0]!.partial).toBe(48)
    // a bar picked: its key, time and tempo changes
    const strip = await ui.barNumbers()
    flushSync(() => strip[2]!.click())
    expect(ui.host.textContent).toContain('Changes at bar 3')
    const changes = [
      ...ui.host.querySelectorAll<HTMLElement>('.music-panel label, .music-panel .music-field'),
    ]
    const keys = changes.filter((l) => l.querySelector('span')?.textContent === en.key)
    ui.choose(keys.at(-1)!.querySelector<HTMLButtonElement>('[role="combobox"]')!, 'G major')
    expect((await ui.saved()).sections[0]!.bars[2]!.key).toBe('G major')
    const bpm = changes.find((l) => l.querySelector('span')?.textContent === en.tempoChange)!
    const input = bpm.querySelector('input')!
    flushSync(() => {
      input.value = '72'
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect((await ui.saved()).sections[0]!.bars[2]!.tempo).toBe(72)
    ui.handle.dispose()
  })

  it('music song tab writes repeat signs and voltas at the selected bar', async () => {
    const ui = await open(twinkle(), {})
    ui.tab(en.song)
    const strip = await ui.barNumbers()
    flushSync(() => strip[1]!.click())
    const field = (label: string) =>
      [
        ...ui.host.querySelectorAll<HTMLElement>('.music-panel label, .music-panel .music-field'),
      ].find((l) => l.querySelector('span')?.textContent === label)!
    const bar = async (n: number) => (await ui.saved()).sections[0]!.bars[n - 1]!
    // Start repeat at bar 2
    flushSync(() => field(en.startRepeat).querySelector('input')!.click())
    expect((await bar(2)).repeatStart).toBe(true)
    // End repeat at bar 3, played three times
    flushSync(() => strip[2]!.click())
    ui.choose(field(en.endRepeat).querySelector<HTMLButtonElement>('[role="combobox"]')!, '3')
    expect((await bar(3)).repeatEnd).toBe(3)
    // the ending: "1, 2" are the passes that play bar 3; a bad list is refused
    const ending = field(en.ending).querySelector('input')!
    const type = (value: string) =>
      flushSync(() => {
        ending.value = value
        ending.dispatchEvent(new Event('change', { bubbles: true }))
      })
    type('1, 2')
    expect((await bar(3)).ending).toEqual([1, 2])
    type('first')
    expect((await bar(3)).ending).toEqual([1, 2])
    expect(ui.host.querySelector('.music-message')?.textContent).toBe(en.endingInvalid)
    expect(ending.value).toBe('1, 2')
    type('')
    expect((await bar(3)).ending).toBeUndefined()
    // None removes the repeat end; unticking removes the start
    ui.choose(field(en.endRepeat).querySelector<HTMLButtonElement>('[role="combobox"]')!, '')
    expect((await bar(3)).repeatEnd).toBeUndefined()
    flushSync(() => strip[1]!.click())
    flushSync(() => field(en.startRepeat).querySelector('input')!.click())
    expect((await bar(2)).repeatStart).toBeUndefined()
    ui.handle.dispose()
  })

  it("the track's Clef choice sets and clears its clef", async () => {
    const ui = await open(twinkle(), {})
    ui.tab(en.tracks)
    const melody = ui.host.querySelector('.music-track[data-track="melody"]')!
    // the clef sits in the track's settings, opened from its row
    flushSync(() => melody.querySelector<HTMLButtonElement>('.music-track-more')!.click())
    const select = [...melody.querySelectorAll<HTMLElement>('.music-field')]
      .find((l) => l.querySelector('span')?.textContent === en.clef)!
      .querySelector<HTMLButtonElement>('[role="combobox"]')!
    expect(select.value).toBe('')
    expect(entries(select).map((o) => o.label)).toEqual([
      en.clefAuto,
      en.clef_treble,
      en.clef_bass,
      en.clef_alto,
      en.clef_tenor,
    ])
    ui.choose(select, 'tenor')
    expect((await ui.saved()).tracks.find((t) => t.id === 'melody')!.clef).toBe('tenor')
    ui.choose(select, '')
    expect((await ui.saved()).tracks.find((t) => t.id === 'melody')!.clef).toBeUndefined()
    // the key its player reads
    const written = [...melody.querySelectorAll<HTMLElement>('.music-field')]
      .find((l) => l.querySelector('span')?.textContent === en.writtenFor)!
      .querySelector<HTMLButtonElement>('[role="combobox"]')!
    expect(entries(written).map((o) => o.label)).toContain('B♭ (−2)')
    ui.choose(written, '-2')
    expect((await ui.saved()).tracks.find((t) => t.id === 'melody')!.transpose).toBe(-2)
    ui.choose(written, '0')
    expect((await ui.saved()).tracks.find((t) => t.id === 'melody')!.transpose).toBeUndefined()
    // an accompaniment track has no clef choice
    const pad = ui.host.querySelector('.music-track[data-track="pad"]')
    flushSync(() => pad?.querySelector<HTMLButtonElement>('.music-track-more')?.click())
    expect(
      [...(pad?.querySelectorAll('label span, .music-field span') ?? [])].some(
        (s) => s.textContent === en.clef,
      ),
    ).toBe(false)
    ui.handle.dispose()
  })

  it('music score hides the tempo mark unless Show tempo is on', () => {
    const doc = twinkle()
    const marks = (tempo: boolean) =>
      layoutScore(doc, 900, true, tempo).flatMap((s) => s.bars.map((b) => b.marks.tempo))
    expect(marks(false).filter(Boolean)).toEqual([])
    expect(marks(true)[0]).toBe(doc.global.bpm)
    // a tempo change written in a bar still shows
    doc.sections[0]!.bars[2]!.tempo = 72
    expect(marks(false).filter(Boolean)).toEqual([72])
  })
})

describe('music example and library', () => {
  it('music Open example opens Canon in D from the library', async () => {
    const fetched: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(String(url))
      return new Response(canon)
    })
    const openNew = vi.fn()
    const request = vi.fn()
    const ui = await open(starterScore('Song'), { openNew, request })
    ui.click(en.openExample)
    await vi.waitFor(() => expect(openNew).toHaveBeenCalled())
    expect(fetched[0]).toMatch(/pieces\/classical-pachelbel-canon\.gladmusic$/)
    expect(openNew.mock.calls[0]![0].name).toBe('Canon in D.gladmusic')
    ui.handle.dispose()
  })

  it('music library controls are links to the library route that handle only a plain click', async () => {
    const request = vi.fn()
    const doc = starterScore('Song')
    const ui = await open(doc, { request })
    // the File menu item and the toolbar control (the new-song card's: new-song.test.ts)
    const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href="#/music-lib"]')]
    expect(links.map((a) => a.textContent?.trim())).toEqual([en.musicLibrary, en.libraryShort])
    const toolbar = links[1]!
    // the name starts with the label it shows (accessibility.md, Label in name)
    expect(toolbar.getAttribute('aria-label')).toBe(`${en.libraryShort}: ${en.libraryTooltip}`)
    expect(toolbar.getAttribute('title')).toBe(en.libraryTooltip)
    // a Ctrl, ⌘ or middle click is the browser's: a new tab on the library
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { button: 1 }]) {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init })
      flushSync(() => toolbar.dispatchEvent(event))
      expect(event.defaultPrevented).toBe(false)
    }
    expect(request).not.toHaveBeenCalled()
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true })
    flushSync(() => toolbar.dispatchEvent(plain))
    expect(plain.defaultPrevented).toBe(true)
    expect(request).toHaveBeenCalledWith('music-library')
    // the File menu item is the same kind of link
    const item = links[0]!
    const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    flushSync(() => item.dispatchEvent(ctrl))
    expect(ctrl.defaultPrevented).toBe(false)
    expect(request).toHaveBeenCalledTimes(1)
    const menuPlain = new MouseEvent('click', { bubbles: true, cancelable: true })
    flushSync(() => item.dispatchEvent(menuPlain))
    expect(menuPlain.defaultPrevented).toBe(true)
    expect(request).toHaveBeenCalledTimes(2)
    ui.handle.dispose()
  })
})

describe('music view follows the selection', () => {
  it('the score scrolls the selected event into view when the selection moves', async () => {
    const scrolled: Element[] = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this)
    }
    try {
      const ui = await open(twinkle())
      await ui.barNumbers()
      const score = ui.host.querySelector<HTMLElement>('.music-score')!
      const key = (k: string) =>
        flushSync(() =>
          score.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })),
        )
      key('ArrowRight')
      for (let i = 0; i < 5; i++) key('ArrowRight')
      await vi.waitFor(() => {
        const last = scrolled.at(-1)
        expect(last?.classList.contains('music-selected')).toBe(true)
        expect(last?.classList.contains('focus')).toBe(true)
      })
      const before = scrolled.length
      // the same selection again scrolls nothing more
      flushSync()
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(scrolled.length).toBe(before)
      // a bar selection (a keyboard click on bar 3's number) shows its first bar
      flushSync(() => ui.host.querySelectorAll<HTMLButtonElement>('.music-bar-number')[2]!.click())
      await vi.waitFor(() =>
        expect(scrolled.at(-1)?.classList.contains('music-bar-selected')).toBe(true),
      )
      ui.handle.dispose()
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })
})

describe('music banners', () => {
  it('the suggestion banner overlays the score instead of pushing it down', async () => {
    const css = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../src/music.css'),
      'utf8',
    )
    const rule = /\.music-banners\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toMatch(/position:\s*absolute/)
    expect(/\.music-score-area\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/position:\s*relative/)
    const ui = await open(twinkle())
    ui.click(en.suggestChords)
    const area = ui.host.querySelector('.music-score-area')!
    // the banner sits in the overlay, beside the score, not above it
    expect(area.querySelector('.music-banners .music-suggestion')).not.toBeNull()
    expect(area.querySelector(':scope > .music-score')).not.toBeNull()
    ui.handle.dispose()
  })

  it('the suggestion banner closes with its × button', async () => {
    // a real, focusable button named Close, the banner's last; it drops the preview, like Cancel
    const song = await open(twinkle())
    song.click(en.suggestChords)
    const suggestion = song.host.querySelector('.music-suggestion')!
    const x = suggestion.querySelector<HTMLButtonElement>(
      `button.gladoffice-dialog-close[aria-label="${en.close}"]`,
    )!
    expect(x.type).toBe('button')
    expect(x.tabIndex).toBe(0)
    expect(suggestion.lastElementChild).toBe(x)
    flushSync(() => x.click())
    expect(song.host.querySelector('.music-suggestion')).toBeNull()
    expect(song.host.querySelector('.music-chord.preview')).toBeNull()
    song.handle.dispose()
  })
})

it("the tempo field is never taller than the toolbar's controls", () => {
  // docs/spec/shell.md, The File row: its Arabic label in Firefox on Linux grew the tempo
  // field to 30 px, which moved File's line 1 px down
  const source = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../src/MusicToolbar.svelte'),
    'utf8',
  )
  const rule =
    /\.music-tempo\s*\{([^}]*)\}/.exec(source.slice(source.indexOf('<style>')))?.[1] ?? ''
  expect(rule).toContain('max-block-size: var(--control-height)')
})
