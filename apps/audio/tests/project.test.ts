// SPDX-License-Identifier: Apache-2.0
// The .gladaudio project in the editor (docs/spec/audio.md, Project file).
import { describe, expect, it, vi } from 'vitest'
import { AudioDoc, keepSourceMedia, readWav, writeWav } from '@gladoffice/audio-core'
import { decodeProject, projectBytes, readProject } from '@gladoffice/audio-core/project'
import { GLADAUDIO_MINOR } from '@gladoffice/audio-core/project-fields'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { OfficeFile, SaveFormat } from '@gladoffice/platform'
import { encodeFlacFile } from '@gladoffice/audio-core/flac'
import { commentItem, withTags } from '@gladoffice/audio-core/tags'
import { readSoundTags } from '@gladoffice/audio-core/tags-file'
import { projectTags } from '@gladoffice/audio-core/text-tags'
import { flushSync } from 'svelte'
import { deliverLibraryItem } from '@gladoffice/platform/library-insert'
import { saveWhenUnsaved } from '../../../tools/testing/save-when-unsaved.mjs'
import {
  RATE,
  button,
  click,
  nameOf,
  open,
  pickNext,
  ramp,
  setup,
  sources,
  stubDecoder,
  stubMicrophone,
  ui,
} from './harness'

setup()

const MIME = 'application/vnd.gladoffice.audio+zip'

/** a sound file's channels as the editor decodes them, its bytes noted */
function imported(seconds: number, name: string) {
  const bytes = writeWav([ramp(seconds), ramp(seconds)], RATE, 16)
  const channels = readWav(bytes).channels
  keepSourceMedia(channels, { bytes, rate: RATE, channels: 2, frames: channels[0]!.length, name })
  return channels
}

async function projectFile(meta?: Record<string, string>): Promise<OfficeFile> {
  const voice = imported(2, 'voice.wav')
  const music = imported(1, 'music.wav')
  const doc = new AudioDoc(
    RATE,
    2,
    [
      AudioDoc.newTrack('Voice', [{ source: voice, offset: 0, length: 2 * RATE, at: 0 }]),
      {
        ...AudioDoc.newTrack(
          'Music',
          [{ source: music, offset: 0, length: RATE, at: RATE / 2 }],
          't2',
        ),
        volume: 0.4,
        mute: true,
      },
    ],
    [{ id: 'l1', at: 0, end: RATE, text: 'Intro' }],
    meta,
  )
  return {
    id: 'session.gladaudio',
    name: 'session.gladaudio',
    bytes: await projectBytes(doc, { bits: 24 }),
    mimeType: MIME,
    lastModified: 1,
  }
}

const reopen = async (bytes: Uint8Array) => (await decodeProject(await readProject(bytes))).doc

describe('the audio project file', () => {
  it('Save is on for a document the shell counts as unsaved, as one restored after a reload', async () => {
    await open(await projectFile(), { unsaved: true })
    const edit = () => click('toolbar.addTrack')
    await saveWhenUnsaved({ host: ui.host, handle: ui.handle!, edit })
  })

  it('sound files are copies while more than one track holds sound', async () => {
    const told: SaveFormat[][] = []
    const bytes = writeWav([ramp(1), ramp(1)], RATE, 16)
    const wav = { id: 'a', name: 'a.wav', bytes, mimeType: 'audio/wav', lastModified: 1 }
    await open(wav, { onSaveFormats: (formats) => void told.push(formats) })
    const copies = (formats: SaveFormat[]) => formats.filter((f) => f.export).map((f) => f.id)
    const sounds = ui.handle!.saveFormats!()
      .filter((f) => !f.project)
      .map((f) => f.id)
    expect(copies(ui.handle!.saveFormats!())).toEqual([])
    // an empty track loses nothing
    click('toolbar.addTrack')
    expect(told).toEqual([])
    pickNext(new File([bytes.slice()], 'b.wav'))
    click('toolbar.importAudio')
    await vi.waitFor(() => expect(told).toHaveLength(1))
    expect(copies(told[0]!)).toEqual(sounds)
    ui.handle!.undo!()
    expect(copies(told[1]!)).toEqual([])
  })

  it('a .gladaudio opens with its tracks and labels and saves them back', async () => {
    const file = await projectFile()
    await open(file)
    await vi.waitFor(() => expect(ui.host.querySelector('.au-labels')).not.toBeNull())
    expect(ui.host.querySelectorAll('.au-track')).toHaveLength(2)
    expect(ui.host.querySelector('.au-label')!.textContent).toContain('Intro')
    expect(ui.ctx.onTitle).toHaveBeenCalledWith('session.gladaudio')
    // Save As offers the project and its folder beside the sound formats
    expect(ui.handle!.saveFormats!().map((f) => f.id)).toEqual(
      expect.arrayContaining(['wav24', 'flac24', 'gladaudio', 'gladaudio_folder']),
    )
    // an unchanged project saves as itself
    expect((await ui.handle!.save()).bytes).toBe(file.bytes)
    // an edit, then Save writes the project in place, with nothing left out
    ui.handle!.undo?.()
    await ui.handle!.save({ format: 'gladaudio' }).then((saved) => ui.handle!.saved?.(saved))
    const saved = await ui.handle!.save({ format: 'gladaudio' })
    expect(saved.name).toBe('session.gladaudio')
    expect(saved.mimeType).toBe(MIME)
    expect(saved.notices ?? []).toEqual([])
    const doc = await reopen(saved.bytes)
    expect(doc.tracks.map((t) => [t.name, t.volume, t.mute])).toEqual([
      ['Voice', 1, false],
      ['Music', 0.4, true],
    ])
    expect(doc.labels.map((l) => l.text)).toEqual(['Intro'])
    // the sounds are the very bytes that went in
    const media = Object.keys(unzipSync(saved.bytes)).filter((n) => n.startsWith('media/'))
    expect(media).toHaveLength(2)
    expect(strFromU8(unzipSync(saved.bytes)['project.json']!)).toContain('"bits": 24')
  })

  it('Save As a sound file from a project writes the mix and the tab stays the project', async () => {
    await open(await projectFile({ title: 'Session' }))
    const wav = await ui.handle!.save({ format: 'wav24' })
    expect(wav.name).toBe('session.wav')
    // the mix: the muted music left out, and a save that says so
    expect(readWav(wav.bytes).channels[0]!.length).toBe(2 * RATE)
    expect(wav.notices).toEqual(['1 muted track was left out of the saved file.'])
    // the project's meta in the WAV's own tags
    expect(new TextDecoder().decode(wav.bytes.subarray(-40))).toMatch(/INFOINAM.*Session/s)
    // the tab was not told it is the WAV (a copy): its next Save is the project
    const again = await ui.handle!.save({ format: 'gladaudio' })
    expect(again.name).toBe('session.gladaudio')
  })

  /** the project as a newer minor of GladOffice writes it */
  function newerMinor(project: Uint8Array): Uint8Array {
    const entries = unzipSync(project)
    const json = JSON.parse(strFromU8(entries['project.json']!))
    json.minor = GLADAUDIO_MINOR + 1
    json.tempo = 120
    return zipSync({
      mimetype: [entries.mimetype!, { level: 0 }],
      ...Object.fromEntries(
        Object.entries(entries)
          .filter(([n]) => n !== 'mimetype' && n !== 'project.json')
          .map(([n, b]) => [n, [b, { level: 0 }] as const]),
      ),
      'project.json': strToU8(JSON.stringify(json)),
    })
  }

  it('a take recorded in a read-only project is offered as a file', async () => {
    const take = writeWav([ramp(1)], RATE)
    stubMicrophone(take)
    const file = await projectFile()
    const onBusy = vi.fn()
    await open({ ...file, bytes: newerMinor(file.bytes) }, { onBusy, onSaveAsFirst: vi.fn() })
    click('toolbar.record')
    await vi.waitFor(() => expect(onBusy).toHaveBeenCalledWith('Recording…'))
    click('toolbar.record')
    await vi.waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(null))
    expect(ui.host.querySelectorAll('.au-track')).toHaveLength(2)
    expect(ui.ctx.exportFile).toHaveBeenCalledOnce()
    const [kept] = vi.mocked(ui.ctx.exportFile).mock.calls[0]!
    expect(kept).toMatchObject({ name: 'Recording 1.wav', mimeType: 'audio/wav', bytes: take })
    flushSync()
    expect(ui.host.querySelector('[role="alert"]')?.textContent).toContain('read-only')
  })

  it('a newer-minor project is read-only until Save As: no edit, by hand or by the agent', async () => {
    const file = await projectFile()
    const bytes = newerMinor(file.bytes)
    const onSaveAsFirst = vi.fn()
    const onImportReport = vi.fn()
    ui.host = document.body.appendChild(document.createElement('div'))
    const { mountEditor } = await import('../src/index')
    ui.ctx = {
      file: { ...file, bytes },
      lang: 'en',
      platform: {} as never,
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      onSaveAsFirst,
      onImportReport,
      exportFile: vi.fn(async () => true),
    }
    ui.handle = await mountEditor(ui.host, ui.ctx)
    expect(onSaveAsFirst).toHaveBeenCalledOnce()
    expect(onImportReport).toHaveBeenCalledWith({
      compat: [],
      items: [],
      newer: { schema: 1, minor: GLADAUDIO_MINOR + 1 },
    })
    // no edit takes (the agent's ops go through the same document: audio-core's tests)
    click('toolbar.addTrack')
    await vi.waitFor(() => expect(ui.host.textContent).toContain('read-only'))
    expect(ui.host.querySelectorAll('.au-track')).toHaveLength(2)
    expect(ui.handle.undo?.()).toBe(false)
    // a recovery copy is the file itself
    expect((await ui.handle.save({ background: true })).bytes).toBe(bytes)
    // Save As writes this version's project, editable from then on
    const copy = await ui.handle.save({ format: 'gladaudio' })
    ui.handle.saved?.(copy)
    click('toolbar.addTrack')
    await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(3))
    const pkg = await readProject(copy.bytes)
    expect(pkg.newer).toBe(false)
    expect(strFromU8(unzipSync(copy.bytes)['project.json']!)).not.toContain('tempo')
  })

  it("a project's reader warnings show when it opens", async () => {
    const file = await projectFile()
    const entries = unzipSync(file.bytes)
    const json = JSON.parse(strFromU8(entries['project.json']!))
    // the music's clip dropped: its source is played by nothing
    json.tracks[1].clips = []
    const stray = 'media/0000000000000000.wav'
    const bytes = zipSync({
      mimetype: [entries.mimetype!, { level: 0 }],
      ...Object.fromEntries(
        Object.entries(entries)
          .filter(([n]) => n !== 'mimetype' && n !== 'project.json')
          .map(([n, b]) => [n, [b, { level: 0 }] as const]),
      ),
      [stray]: [new Uint8Array(16), { level: 0 }],
      'project.json': strToU8(JSON.stringify(json)),
    })
    await open({ ...file, bytes })
    await vi.waitFor(() =>
      expect(ui.host.textContent).toContain('1 sound in the project is played by no clip'),
    )
    // a sound project.json does not name is not read from the ZIP, as from the folder (Limits)
    expect(ui.host.textContent).not.toContain('not part of it')
  })

  it('Save As .gladaudio from an opened sound file makes the project the document', async () => {
    const bytes = writeWav([ramp(1), ramp(1)], RATE, 16)
    await open({ id: 'take.wav', name: 'take.wav', bytes, mimeType: 'audio/wav', lastModified: 1 })
    click('toolbar.addTrack')
    // the project is offered as a project: Save As in it adopts the file (owner, 2026-12-02)
    const offered = ui.handle!.saveFormats!().filter((f) => f.id.startsWith('gladaudio'))
    expect(offered.every((f) => f.project)).toBe(true)
    const project = await ui.handle!.save({ format: 'gladaudio' })
    expect(project).toMatchObject({ name: 'take.gladaudio', mimeType: MIME })
    expect(project.notices ?? []).toEqual([])
    // the shell takes it as the tab's file; the next Save writes the project, not a WAV
    ui.handle!.saved?.(project)
    expect(ui.ctx.onTitle).toHaveBeenLastCalledWith('take.gladaudio')
    click('toolbar.addTrack')
    const next = await ui.handle!.save()
    expect(next).toMatchObject({ name: 'take.gladaudio', mimeType: MIME })
    const doc = await reopen(next.bytes)
    expect(doc.tracks).toHaveLength(3)
    // the WAV went in as its own bytes
    const json = strFromU8(unzipSync(next.bytes)['project.json']!)
    expect(json).toContain('"name": "take.wav"')
  })

  it('Save As .gladaudio keeps the track number and genre, a sound file made from it has them, and the save names a cover', async () => {
    const tags = { TRACKNUMBER: '3', GENRE: 'Podcast' }
    const plain = encodeFlacFile([ramp(1), ramp(1)], RATE, 16)
    const items = Object.entries(tags).map(([name, text]) => commentItem(name, text))
    const blocks = [{ type: 6, body: new Uint8Array(32) }]
    const bytes = withTags(plain, {}, { items, blocks })
    stubDecoder([ramp(1), ramp(1)])
    await open({ id: 'a', name: 'a.flac', bytes, mimeType: 'audio/flac', lastModified: 1 })
    const project = await ui.handle!.save({ format: 'gladaudio' })
    expect(project.notices!.join()).toContain('PICTURE')
    ui.handle!.saved?.(project)
    expect(projectTags((await ui.handle!.save({ format: 'flac' })).bytes)).toEqual({
      tags,
      left: [],
    })
    // named once: the next save is of the project
    click('toolbar.addTrack')
    const next = await ui.handle!.save()
    expect(next.notices ?? []).toEqual([])
    const { info } = await decodeProject(await readProject(next.bytes))
    expect(info.tags).toEqual(tags)
  })

  it('Import audio takes a project as its mix', async () => {
    await open()
    const file = await projectFile()
    pickNext(new File([new Uint8Array(file.bytes)], 'session.gladaudio'))
    click('toolbar.importAudio')
    await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(2))
    const saved = await ui.handle!.save({ format: 'gladaudio' })
    const doc = await reopen(saved.bytes)
    // one track holding the mix (the voice alone: the music is muted) at the new document's
    // 48 kHz, a render source
    const track = doc.tracks.find((t) => t.name === 'session')!
    expect(track.clips[0]!.length).toBe(2 * 48000)
    expect(strFromU8(unzipSync(saved.bytes)['project.json']!)).toContain('"origin": "render"')
  })

  it("a newer-minor project's plain Save asks where, and Save As a sound file unlocks the tab", async () => {
    const file = await projectFile()
    await open({ ...file, bytes: await newerBytes(file.bytes) })
    // Save never hands the newer file back as saved (which would unlock it): Save As instead
    await expect(ui.handle!.save()).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(ui.ctx.request).toHaveBeenCalledWith('save-as'))
    // Save As a WAV, which the shell adopts as the tab's file: the tab edits that sound now
    const wav = await ui.handle!.save({ format: 'wav' })
    ui.handle!.saved?.(wav)
    click('toolbar.addTrack')
    await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(3))
  })

  it('a library sound sent to a read-only project while it plays is refused and playback goes on', async () => {
    const file = await projectFile()
    await open({ ...file, bytes: await newerBytes(file.bytes) })
    const handle = ui.handle!
    click('transport.play')
    await vi.waitFor(() => expect(nameOf(button('transport.play'))).toBe('Pause'))
    const pop = { library: 'sounds', sound: 'pop', name: 'Pop' } as const
    expect(await deliverLibraryItem(handle, pop, () => true)).toBe(false)
    flushSync()
    expect(nameOf(button('transport.play'))).toBe('Pause')
    expect(sources.some((s) => s.started && !s.stopped)).toBe(true)
    expect(ui.host.querySelectorAll('.au-track')).toHaveLength(2)
    expect(handle.undo!()).toBe(false)
  })

  it('a project saves as a project whatever its name: a .wav name, a folder without extension', async () => {
    const file = await projectFile()
    for (const opened of [
      { ...file, name: 'Interview.wav' },
      { ...file, name: 'Interview', form: 'folder' as const },
    ]) {
      await open(opened)
      click('toolbar.addTrack')
      const saved = await ui.handle!.save()
      expect(saved.mimeType).toBe(MIME)
      expect((await reopen(saved.bytes)).tracks).toHaveLength(3)
    }
  })

  it('Export label ranges reads every part back and names the Info a WAV cannot hold', async () => {
    // review r8: the range exporter wrote a ZIP whose WAV lacked the language, unsaid
    const ctx = await open(await projectFile({ title: 'Talk', language: ['fr'] } as never))
    await vi.waitFor(() => expect(ui.host.querySelector('.au-labels')).not.toBeNull())
    click('toolbar.exportLabels')
    await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalled())
    await vi.waitFor(() => expect(ui.host.textContent).toContain('written without language'))
    const files = unzipSync(vi.mocked(ctx.exportFile).mock.calls[0]![0].bytes)
    expect(readSoundTags(files['01 Intro.wav']!).meta).toEqual({ title: 'Talk' })
  })

  it('a project with a source saves as a WAV without it, and the save names it', async () => {
    // review r8 (product rule): a field the format cannot hold never blocks an export
    await open(await projectFile({ title: 'Talk', source: 'https://example.com/talk' }))
    const saved = await ui.handle!.save({ format: 'wav' })
    expect(readSoundTags(saved.bytes).meta).toEqual({ title: 'Talk' })
    expect(saved.notices?.join(' ')).toContain('written without source')
  })
})

describe('a project too long to mix in memory', () => {
  it('opens and edits; Play and Save as a sound file say it is too long to mix', async () => {
    const file = await projectFile()
    const entries = unzipSync(file.bytes)
    const json = JSON.parse(strFromU8(entries['project.json']!))
    // one silent clip near hour 24: a valid project whose mix would pass 4 GiB
    json.tracks[0].clips.push({ id: 'far', at: 86_400 * RATE - 20, length: 10 })
    entries['project.json'] = strToU8(JSON.stringify(json))
    const bytes = zipSync(
      Object.fromEntries(Object.entries(entries).map(([n, b]) => [n, [b, { level: 0 }] as const])),
    )
    await open({ ...file, bytes })
    click('transport.play')
    await vi.waitFor(() =>
      expect(ui.host.textContent).toContain('This project is too long to mix in memory.'),
    )
    click('toolbar.addTrack')
    await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(3))
    await expect(ui.handle!.save({ format: 'wav' })).rejects.toThrow(
      'This project is too long to mix in memory.',
    )
    expect((await ui.handle!.save({ format: 'gladaudio' })).mimeType).toBe(MIME)
  })
})

/** the project's bytes made a newer minor's */
async function newerBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const entries = unzipSync(bytes)
  const json = JSON.parse(strFromU8(entries['project.json']!))
  json.minor = GLADAUDIO_MINOR + 1
  return zipSync({
    mimetype: [entries.mimetype!, { level: 0 }],
    ...Object.fromEntries(
      Object.entries(entries)
        .filter(([n]) => n !== 'mimetype' && n !== 'project.json')
        .map(([n, b]) => [n, [b, { level: 0 }] as const]),
    ),
    'project.json': strToU8(JSON.stringify(json)),
  })
}
