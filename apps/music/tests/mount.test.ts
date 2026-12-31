// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { AgentLaunchRequest, EditorContext, OfficeFile } from '@gladoffice/platform'
import { parseMusicFile, serializeText } from '@gladoffice/music-core'
import { mountEditor } from '../src/index'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'
import { en } from '../src/strings'
import { Player } from '../src/player.svelte'
import { MusicController, READ_ONLY } from '../src/controller.svelte'
import { createFront } from '@gladoffice/platform/front'

// Keep the real notation; jsdom supplies neither fonts nor canvas text metrics.
vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
beforeAll(() => {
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

const sampleBytes = new TextEncoder().encode(sample)

function context(file?: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onPlaying: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
}
const musicFile = (bytes: Uint8Array): OfficeFile => ({
  id: 'f1',
  name: 'song.gladmusic',
  bytes,
  mimeType: 'application/vnd.gladoffice.music+json',
  lastModified: 1,
})

afterEach(() => document.body.replaceChildren())

describe('music editor', () => {
  it('music has no AI button of its own', async () => {
    // its AI lives in the agent dock (docs/spec/music/editor.md, Agent surface)
    const host = document.body.appendChild(document.createElement('div'))
    const requestAgent = vi.fn<(request: AgentLaunchRequest) => void>()
    const handle = await mountEditor(host, {
      ...context(),
      agentSessionId: 'music-session',
      agentHost: { requestAgent },
    })
    try {
      const before = await handle.save()
      handle.setAi?.(true)
      flushSync()
      expect(host.querySelector('.music-toolbar [title="Open AI assistant"]')).toBeNull()
      expect(host.querySelector('[data-command="music.aiOpenAssistant"]')).toBeNull()
      expect(host.querySelector('.gladoffice-ai-mark')).toBeNull()
      // the surface loads with the first agent call; nothing is launched or changed
      // the first import of the surface module takes over a second under the test transform
      const inspected = await handle.agent!.inspect({})
      expect(inspected).toMatchObject({
        ok: true,
        value: { manifest: { domain: 'music' }, selection: null },
      })
      if (!inspected.ok) throw new Error(inspected.message)
      expect(inspected.value.manifest.tools.map((tool) => tool.name)).toEqual([
        'music_read',
        'music_apply',
        'music_check',
        'music_harmonize',
        'guide',
      ])
      expect(requestAgent).not.toHaveBeenCalled()
      expect((await handle.save()).bytes).toEqual(before.bytes)
      expect(await handle.undo!()).toBe(false)
    } finally {
      handle.dispose()
    }
  })

  it("the dock's Send in Music reads the selected notes when it is sent", async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, {
      ...context(musicFile(sampleBytes)),
      agentSessionId: 'music-selected',
      agentHost: { requestAgent: vi.fn() },
    })
    try {
      flushSync()
      const score = host.querySelector<HTMLElement>('.music-score')!
      score.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      flushSync()
      // Send inspects without a captured selection: the live one is captured then
      // (packages/platform agent-surface.ts) and scopes the run (agent-session.ts)
      const inspected = await handle.agent!.inspect({})
      expect(inspected).toMatchObject({
        ok: true,
        value: {
          // the chip reads track, section and bars (docs/spec/music/editor.md, 2026-11-05)
          selection: {
            id: expect.any(String),
            summary: expect.stringMatching(/^Melody, .*: bar 1/),
          },
        },
      })
      if (!inspected.ok || !inspected.value.selection) throw new Error('no selection')
      await handle.agent!.inspect({})
      const begin = await handle.agent!.beginRun({
        runId: 'r1',
        selectionId: inspected.value.selection.id,
        attachmentIds: [],
      })
      expect(begin).toMatchObject({ ok: true })
      await handle.agent!.endRun({ runId: 'r1' })
    } finally {
      handle.dispose()
    }
  })

  it('WAV export plays a file whose tempo is out of range clamped and keeps its tempo', async () => {
    const doc = parseMusicFile(sample)
    doc.global.bpm = 5000
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(
      host,
      context(musicFile(new TextEncoder().encode(serializeText(doc)))),
    )
    try {
      const wav = await handle.exportAs!('wav')
      expect(new TextDecoder().decode(wav.bytes.subarray(0, 4))).toBe('RIFF')
      flushSync()
      expect(host.querySelector('.music-message')?.textContent ?? '').not.toContain('Correct')
      const saved = await handle.save()
      expect(JSON.parse(new TextDecoder().decode(saved.bytes)).global.bpm).toBe(5000)
    } finally {
      handle.dispose()
    }
  })

  it('a never-saved library copy enables quick access Save', async () => {
    const save = (host: HTMLElement) =>
      host.querySelector<HTMLButtonElement>('.gladoffice-quick-access button')!
    const opened = document.body.appendChild(document.createElement('div'))
    const first = await mountEditor(opened, context(musicFile(sampleBytes)))
    flushSync()
    expect(save(opened).disabled).toBe(true)
    first.dispose()
    const copy = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(copy, { ...context(musicFile(sampleBytes)), unsaved: true })
    flushSync()
    expect(save(copy).disabled).toBe(false)
    // once saved, it has nothing to save
    handle.saved!(await handle.save())
    flushSync()
    expect(save(copy).disabled).toBe(true)
    handle.dispose()
  })

  it('saves an unedited score byte for byte', async () => {
    const original = musicFile(sampleBytes)
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context(original))
    expect(await handle.save()).toMatchObject({ bytes: original.bytes, rev: 0 })
    expect(handle.saveFormats!()).toEqual([
      {
        id: 'gladmusic',
        extensions: ['gladmusic'],
        mimeType: 'application/vnd.gladoffice.music+json',
      },
    ])
    expect(host.querySelector('.music-panel')).not.toBeNull()
    handle.dispose()
  })

  it('refuses a file that is not a score, saying why', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    await expect(
      mountEditor(
        host,
        context(musicFile(new TextEncoder().encode('{"format":"gladmusic","schema":9}'))),
      ),
    ).rejects.toThrow(
      /could not be opened as a music score: This song was made with a newer GladOffice \(file schema 9; this version reads 2\)/,
    )
  })

  it('a file of a newer minor version opens read-only until Save As', async () => {
    const newer = JSON.parse(sample)
    newer.minor = 9
    newer.sections[1].bars[0].glow = 'C4/4'
    const original = musicFile(new TextEncoder().encode(JSON.stringify(newer, null, 2)))
    const onSaveAsFirst = vi.fn()
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, { ...context(original), onSaveAsFirst })
    try {
      flushSync()
      expect(host.querySelector('.music-status')?.textContent).toContain(en.newerFile)
      expect(onSaveAsFirst).toHaveBeenCalledOnce()
      // a recovery copy is the file itself; the user's save (a Save As) is this version's file
      expect((await handle.save({ background: true })).bytes).toBe(original.bytes)
      const copy = await handle.save()
      expect(new TextDecoder().decode(copy.bytes)).toBe(sample)
      handle.saved!({ ...copy, id: 'f2', name: 'copy.gladmusic' })
      flushSync()
      expect(host.querySelector('.music-status')?.textContent).not.toContain(en.newerFile)
    } finally {
      handle.dispose()
    }
    // the controller refuses every edit while read-only
    const controller = new MusicController(parseMusicFile(sample))
    controller.readOnly = true
    expect(controller.apply([{ op: 'addBar', section: 'a' }])).toMatchObject({
      failure: { error: READ_ONLY },
    })
    controller.readOnly = false
    expect(controller.apply([{ op: 'addBar', section: 'a' }])).toHaveProperty('step')
  })

  it('a file that is not a GladOffice music file says so in plain words', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const opening = mountEditor(
      host,
      context(musicFile(new TextEncoder().encode('{"format":"other","schema":1}'))),
    )
    await expect(opening).rejects.toThrow(
      '“song.gladmusic” could not be opened as a music score: it is not a GladOffice music file.',
    )
  })

  it('starts a new song from a starter that plays: chords and accompaniment, no melody', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context())
    const doc = parseMusicFile((await handle.save()).bytes)
    expect(doc.global).toMatchObject({ key: 'C major', timeSig: [4, 4] })
    const bars = doc.sections.flatMap((s) => s.bars)
    expect(bars).toHaveLength(8)
    expect(bars.map((b) => b.chords?.map((c) => c.symbol).join(' '))).toEqual([
      'C',
      'G',
      'Am',
      'F',
      'C',
      'G',
      'Am',
      'F',
    ])
    expect(doc.tracks.map((t) => t.id)).toEqual([
      'melody',
      'pad',
      'arp',
      'bass',
      'kick',
      'snare',
      'hat',
    ])
    // the melody is empty: every bar a rest
    expect(bars.every((b) => (b.notes.melody ?? []).every((e) => e.pitch === null))).toBe(true)
    // and the editor says so, with the example song a click away
    expect(host.querySelector('.music-new-song')?.textContent).toContain(en.emptyMelody)
    handle.dispose()
  })

  it("an unsaved song's tab name has no extension, an opened file keeps its file name", async () => {
    const host = document.body.appendChild(document.createElement('div'))
    // an opened file: its file name
    const opened = context(musicFile(sampleBytes))
    const first = await mountEditor(host, opened)
    expect(opened.onTitle).toHaveBeenLastCalledWith('song.gladmusic')
    first.dispose()
    // a library piece the shell says exists nowhere yet: the name alone
    const piece = { ...context(musicFile(sampleBytes)), unsaved: true }
    const second = await mountEditor(host, piece)
    expect(piece.onTitle).toHaveBeenLastCalledWith('song')
    second.dispose()
    // an opened file restored with unsaved edits: still its file name
    const restored = { ...context(musicFile(sampleBytes)), unsaved: true, named: true }
    const third = await mountEditor(host, restored)
    expect(restored.onTitle).toHaveBeenLastCalledWith('song.gladmusic')
    third.dispose()
  })

  it('starts a new song, names it from its title and exports WAV', async () => {
    const ctx = context()
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, ctx)
    expect(ctx.onTitle).toHaveBeenCalledWith(en.untitledTitle)
    expect(await handle.undo!()).toBe(false)
    const saved = await handle.save()
    const doc = parseMusicFile(saved.bytes)
    expect(doc.sections[0]!.bars).toHaveLength(8)
    // without a Worker no audio encoder runs; the score exports need none
    expect(handle.exportFormats!().map((f) => f.id)).toEqual([
      'musicxml',
      'mid',
      'midi',
      'abc',
      'wav',
      'pdf',
      'svg',
      'png',
    ])
    const wav = await handle.exportAs!('wav')
    expect(wav.name).toBe(`${en.untitledTitle}.wav`)
    expect(new TextDecoder().decode(wav.bytes.subarray(0, 4))).toBe('RIFF')
    expect(wav.bytes.length).toBeGreaterThan(44_100 * 4 * 8)
    handle.dispose()
  })

  it("music reports playback to the shell's tab", async () => {
    // jsdom has no audio: the editor's player is driven by hand
    const players: Player[] = []
    const render = Player.prototype.render
    const spy = vi.spyOn(Player.prototype, 'render').mockImplementation(function (
      this: Player,
      ...args: Parameters<Player['render']>
    ) {
      players.push(this)
      return render.apply(this, args)
    })
    const ctx = context()
    const handle = await mountEditor(document.body.appendChild(document.createElement('div')), ctx)
    spy.mockRestore()
    const player = players[0]!
    try {
      flushSync()
      expect(ctx.onPlaying).not.toHaveBeenCalled()
      // Play on, the audio still being prepared: nothing sounds yet
      player.playing = true
      player.waiting = true
      flushSync()
      expect(ctx.onPlaying).not.toHaveBeenCalled()
      player.waiting = false
      flushSync()
      // with what the tab's control shows (docs/spec/shell.md, Playback control on the tab)
      expect(ctx.onPlaying).toHaveBeenLastCalledWith(
        true,
        expect.objectContaining({ paused: false, length: player.duration }),
      )
      player.playing = false
      flushSync()
      expect(ctx.onPlaying).toHaveBeenLastCalledWith(false)
      player.playing = true
      flushSync()
    } finally {
      handle.dispose()
    }
    // disposed while it sounds: the tab hears it stop
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(false)
    expect(ctx.onPlaying).toHaveBeenCalledTimes(4)
  })

  it("music takes the tab's playback commands", async () => {
    const players: Player[] = []
    const render = Player.prototype.render
    const spy = vi.spyOn(Player.prototype, 'render').mockImplementation(function (
      this: Player,
      ...args: Parameters<Player['render']>
    ) {
      players.push(this)
      return render.apply(this, args)
    })
    const ctx = context()
    const handle = await mountEditor(document.body.appendChild(document.createElement('div')), ctx)
    spy.mockRestore()
    const player = players[0]!
    // jsdom has no audio: the real transport runs, and what sounds is set by hand as above
    const play = vi.spyOn(player, 'play')
    try {
      player.duration = 20
      player.playing = true
      flushSync()
      handle.playback!({ action: 'pause' })
      flushSync()
      expect(player.playing).toBe(false)
      expect(player.paused).toBe(true)
      // a paused song keeps the tab's paused speaker, with its place
      expect(ctx.onPlaying).toHaveBeenLastCalledWith(
        false,
        expect.objectContaining({ paused: true, length: 20, seekable: true }),
      )
      // a second pause changes nothing: still paused, at the same place
      const at = player.at
      handle.playback!({ action: 'pause' })
      flushSync()
      expect(player.paused).toBe(true)
      expect(player.at).toBe(at)
      handle.playback!({ action: 'seek', position: 7 })
      expect(player.at).toBe(7)
      expect(player.paused).toBe(true)
      handle.playback!({ action: 'play' })
      expect(play).toHaveBeenCalledTimes(1)
      // a Play from where it paused (jsdom cannot start Web Audio: the sound is set by hand)
      expect(play.mock.calls[0]).toEqual([])
      // the resumed song waits for its audio: the tab keeps its control, as playing
      player.playing = true
      player.waiting = true
      player.paused = false
      flushSync()
      expect(ctx.onPlaying).toHaveBeenLastCalledWith(
        true,
        expect.objectContaining({ paused: false }),
      )
      player.waiting = false
      flushSync()
      expect(ctx.onPlaying).toHaveBeenLastCalledWith(
        true,
        expect.objectContaining({ paused: false }),
      )
      handle.playback!({ action: 'stop' })
      flushSync()
      expect(player.paused).toBe(false)
      expect(ctx.onPlaying).toHaveBeenLastCalledWith(false)
    } finally {
      handle.dispose()
    }
  })

  it("the person's own Undo and Redo keep the bar, as Before and After do", async () => {
    const handle = await mountEditor(
      document.body.appendChild(document.createElement('div')),
      context(),
    )
    const seek = vi.spyOn(Player.prototype, 'seek')
    try {
      const tempo = document.querySelector<HTMLInputElement>('input[aria-label="Tempo"]')!
      const { value } = tempo
      tempo.value = String(Number(value) * 2)
      tempo.dispatchEvent(new Event('change', { bubbles: true }))
      flushSync()
      handle.playback!({ action: 'seek', position: 0 })
      const player = seek.mock.contexts[0] as Player
      // jsdom renders no sound: the length is set by hand
      player.duration = 100
      handle.playback!({ action: 'seek', position: 2 })
      handle.undo!()
      flushSync()
      expect(tempo.value).toBe(value)
      expect(player.at).toBeCloseTo(4, 6)
      handle.redo!()
      expect(player.at).toBeCloseTo(2, 6)
    } finally {
      seek.mockRestore()
      handle.dispose()
    }
  })

  it('music rests behind: the score cursor stops while the song keeps sounding', async () => {
    // animation frames are run by hand (docs/spec/shell.md, Background tabs rest)
    const frames = new Map<number, FrameRequestCallback>()
    let next = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.set(++next, callback)
      return next
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => void frames.delete(id))
    const runFrames = () => {
      const due = [...frames.values()]
      frames.clear()
      for (const callback of due) callback(0)
      flushSync()
    }
    const players: Player[] = []
    const render = Player.prototype.render
    const spy = vi.spyOn(Player.prototype, 'render').mockImplementation(function (
      this: Player,
      ...args: Parameters<Player['render']>
    ) {
      players.push(this)
      return render.apply(this, args)
    })
    const front = createFront(true)
    const ctx = { ...context(musicFile(sampleBytes)), front: front.signal }
    const handle = await mountEditor(document.body.appendChild(document.createElement('div')), ctx)
    spy.mockRestore()
    const player = players[0]!
    try {
      flushSync()
      for (let i = 0; i < 100 && frames.size; i++) runFrames()
      vi.spyOn(player, 'position').mockReturnValue(1)
      player.playing = true
      player.waiting = false
      flushSync()
      runFrames()
      expect(frames.size).toBeGreaterThan(0)
      // behind: no frame is asked for, the song still sounds
      front.set(false)
      flushSync()
      runFrames()
      expect(frames.size).toBe(0)
      expect(player.playing).toBe(true)
      expect(ctx.onPlaying).toHaveBeenLastCalledWith(
        true,
        expect.objectContaining({ paused: false }),
      )
      // in front again, the cursor follows the song once more
      front.set(true)
      flushSync()
      expect(frames.size).toBeGreaterThan(0)
    } finally {
      handle.dispose()
      vi.restoreAllMocks()
    }
  })
})

describe('music score view', () => {
  it('music editor shows accompaniment by default and remembers the toggle per document', async () => {
    localStorage.clear()
    const open = async (id: string) => {
      const host = document.body.appendChild(document.createElement('div'))
      const handle = await mountEditor(host, context({ ...musicFile(sampleBytes), id }))
      const toggle = () => host.querySelector<HTMLButtonElement>('.music-accompaniment')!
      return { handle: handle as typeof handle & { showAccompaniment: () => boolean }, toggle }
    }
    // no stored choice: shown
    const first = await open('song-1')
    expect(first.toggle().getAttribute('aria-pressed')).toBe('true')
    expect(first.handle.showAccompaniment()).toBe(true)
    first.toggle().click()
    flushSync()
    expect(first.toggle().getAttribute('aria-pressed')).toBe('false')
    expect(first.handle.showAccompaniment()).toBe(false)
    expect(localStorage.getItem('gladoffice.music.accompaniment:song-1')).toBe('off')
    first.handle.dispose()
    // the same document opens with it hidden again; another one shows it
    const again = await open('song-1')
    expect(again.toggle().getAttribute('aria-pressed')).toBe('false')
    again.handle.dispose()
    const other = await open('song-2')
    expect(other.toggle().getAttribute('aria-pressed')).toBe('true')
    other.handle.dispose()
  })
})
