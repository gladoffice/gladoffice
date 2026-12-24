// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  AgentSurface,
  EditorContext,
  EditorHandle,
  OfficeFile,
  Reply,
  ToolExecution,
} from '@gladoffice/platform'
import { createAgentAttachmentRegistry } from '@gladoffice/ai-web/agent-attachments'
import { parseMusicFile } from '@gladoffice/music-core'
import { writeWav } from '@gladoffice/audio-core'
import { mountEditor } from '../src/index'
import { Player } from '../src/player.svelte'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'

// the conversion-matrix ABC, read from the e2e fixtures (no import leaves the workspace)
const abc = readFileSync(
  join(import.meta.dirname, '../../../e2e/fixtures/conversion-matrix/matrix.abc'),
  'utf8',
)
const sampleBytes = new TextEncoder().encode(sample)
const file = (): OfficeFile => ({
  id: 'm1',
  name: 'morning-light.gladmusic',
  bytes: sampleBytes,
  mimeType: 'application/vnd.gladoffice.music+json',
  lastModified: 1,
})

afterEach(() => document.body.replaceChildren())

async function open(
  sessionId: string | null = 'music-mount-1',
  agentHost?: EditorContext['agentHost'],
) {
  const context: EditorContext = {
    file: file(),
    agentHost,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    ...(sessionId ? { agentSessionId: sessionId } : {}),
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
  const host = document.body.appendChild(document.createElement('div'))
  const handle: EditorHandle = await mountEditor(host, context)
  const agent = handle.agent as AgentSurface
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  async function run(runId: string, calls: { name: string; input: Record<string, unknown> }[]) {
    value(await agent.beginRun({ runId, attachmentIds: [] }))
    const results: ToolExecution[] = []
    for (const [i, call] of calls.entries())
      results.push(value(await agent.execute({ runId, call: { id: `call${i}`, ...call } })))
    value(await agent.endRun({ runId }))
    return results
  }
  const undoRun = async (runId: string) => value(await agent.undoRun({ runId }))
  const score = async () => parseMusicFile((await handle.save()).bytes)
  return { handle, context, agent, value, run, undoRun, score }
}

const RATE = 22_050
/** A sung line in stereo at 120 BPM, one quarter per pitch from 0 s, a breath between. */
function sungWav(pitches: number[]): Uint8Array {
  const left = sungLine(pitches, RATE)
  return writeWav([left, left.slice()], RATE)
}

/** The line `sungWav` holds, as samples at `rate`. */
function sungLine(pitches: number[], rate: number): Float32Array {
  const quarter = 0.5
  const left = new Float32Array(Math.round((pitches.length * quarter + 0.5) * rate))
  pitches.forEach((midi, n) => {
    const f = 440 * 2 ** ((midi - 69) / 12)
    const from = Math.round(n * quarter * rate)
    const length = Math.round((quarter - 0.06) * rate)
    for (let i = 0; i < length; i++) {
      const env = Math.min(1, i / 400, (length - i) / 400)
      const t = i / rate
      left[from + i] =
        0.3 * env * (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t))
    }
  })
  return left
}

const firstNote = (doc: Awaited<ReturnType<typeof parseMusicFile>>) =>
  doc.sections.find((s) => s.id === 'a')!.bars[0]!.notes.melody![0]!.pitch

describe('music agent surface', () => {
  it('bar numbers after a manual edit are refused until the agent reads again', async () => {
    const { handle, agent, value, run, score } = await open()
    const bars = async () => (await score()).sections.find((s) => s.id === 'a')!.bars.length
    const before = await bars()
    await run('empty', [
      { name: 'music_apply', input: { ops: [{ op: 'addBar', section: 'a', at: 1 }] } },
    ])
    value(await agent.inspect({}))
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    // the person takes the empty bar back: bar 1 holds their music now
    expect(handle.undo!()).toBe(true)
    const input = { ops: [{ op: 'deleteBar', section: 'a', bar: 1 }] }
    const apply = () => agent.execute({ runId: 'r', call: { id: 'c', name: 'music_apply', input } })
    const refused = await apply()
    expect(refused).toMatchObject({ ok: false, code: 'stale' })
    expect(!refused.ok && refused.message).toContain('music_read')
    expect(await bars()).toBe(before)
    value(await agent.execute({ runId: 'r', call: { id: 'd', name: 'music_read', input: {} } }))
    expect(value(await apply()).mutated).toBe(true)
    // the run's own edits never count
    expect(value(await apply()).mutated).toBe(true)
  })

  // the dock shows step summaries as given: what changed and where, not op names
  it('music step summaries say what changed in plain words, in the interface language', async () => {
    const { handle, run } = await open()
    const notes = (pitch: string) =>
      [1, 2, 3, 4].map((bar) => ({ op: 'setNote', section: 'a', bar, note: 1, pitch, dur: '4' }))
    const [wrote, chords, added, deleted, rejected] = await run('summaries', [
      { name: 'music_apply', input: { ops: notes('E5') } },
      {
        name: 'music_apply',
        input: { ops: [{ op: 'setChord', section: 'a', bar: 2, beat: 1, symbol: 'Em7' }] },
      },
      {
        name: 'music_apply',
        input: {
          ops: [
            { op: 'addBar', section: 'a' },
            { op: 'addBar', section: 'a' },
          ],
        },
      },
      { name: 'music_apply', input: { ops: [{ op: 'deleteBar', section: 'a', bar: 9 }] } },
      { name: 'music_apply', input: { ops: [{ op: 'nope' }] } },
    ])
    expect(wrote!.summary).toBe('Wrote 4 bar(s) in Melody')
    expect(chords!.summary).toBe('Changed the chords in 1 bar(s)')
    expect(added!.summary).toBe('Added 2 bar(s)')
    expect(deleted!.summary).toBe('Deleted 1 bar(s)')
    expect(rejected!.summary).toBe('Music edit rejected')
    handle.setLang?.('de')
    await vi.waitFor(async () => {
      const [again] = await run('summaries-de', [
        { name: 'music_apply', input: { ops: notes('G5') } },
      ])
      expect(again!.summary).not.toBe('Wrote 4 bar(s) in Melody')
    })
    // taken down, as every other test here: a live editor keeps drawing after the file ends
    handle.dispose()
  })

  it('reads the score and lists its tools', async () => {
    const { agent, value, run, handle } = await open()
    const context = value(await agent.inspect({}))
    expect(context.manifest.domain).toBe('music')
    expect(context.manifest.tools.map((t) => t.name)).toEqual([
      'music_read',
      'music_apply',
      'music_check',
      'music_harmonize',
      'guide',
    ])
    expect(context.document).toContain('Tempo 96 BPM, D major, 4/4; form: intro a b a2')
    const [read, guide, expression] = await run('read', [
      { name: 'music_read', input: { section: 'a' } },
      { name: 'guide', input: { topic: 'notes' } },
      { name: 'guide', input: { topic: 'expression' } },
    ])
    expect(read!.output).toMatch(/^ {2}bar 1 \| D$/m)
    expect(read!.output).toContain('melody: F#5/4 E5/8 D5/8 A4/4 D5/4')
    expect(read!.output).not.toContain('Section b ')
    expect(guide!.output).toContain('setNote')
    expect(guide!.output).toContain('addTuplet')
    expect(guide!.output).toContain('insertGrace')
    expect(expression!.output).toContain('setExpression')
    handle.dispose()
  })

  it('an edit made while a save writes is in the next save, after that save completes', async () => {
    // every step is a revision the shell hears, an undo too (docs/spec/shell.md, Save state)
    const { run, handle, context } = await open()
    context.onEdit = vi.fn()
    const edit = (pitch: string) =>
      run(`edit ${pitch}`, [
        {
          name: 'music_apply',
          input: { ops: [{ op: 'set_note', section: 'a', bar: 1, note: 1, pitch }] },
        },
      ])
    await edit('G5')
    const writing = await handle.save()
    expect(writing.rev).toBe(1)
    await edit('A5')
    await handle.undo!()
    expect(context.onEdit).toHaveBeenLastCalledWith(3)
    handle.saved!(writing, writing.rev)
    // the undo is back at the written score, yet a revision the file does not hold
    const next = await handle.save()
    expect(next).toMatchObject({ rev: 3 })
    expect(next.bytes).not.toBe(writing.bytes)
    expect(firstNote(parseMusicFile(next.bytes))).toBe(79)
    expect(context.onDirty).not.toHaveBeenCalled()
    handle.dispose()
  })

  it('a capture reads the committed document before it awaits', async () => {
    const { run, handle } = await open()
    await run('edit', [
      {
        name: 'music_apply',
        input: { ops: [{ op: 'set_note', section: 'a', bar: 1, note: 1, pitch: 'G5' }] },
      },
    ])
    const capturing = handle.save()
    await handle.undo!()
    const capture = await capturing
    expect(capture.rev).toBe(1)
    expect(firstNote(parseMusicFile(capture.bytes))).toBe(79)
    handle.dispose()
  })

  it('music surface applies ops as one undoable step', async () => {
    const { run, handle, score, context } = await open()
    const [result] = await run('edit', [
      {
        name: 'music_apply',
        input: {
          ops: [
            { op: 'set_note', section: 'a', bar: 1, note: 1, pitch: 'G5' },
            { op: 'setChord', section: 'a', bar: 1, symbol: 'Em7' },
          ],
        },
      },
    ])
    expect(result!.mutated).toBe(true)
    expect(context.onDirty).toHaveBeenCalledWith(true)
    expect(firstNote(await score())).toBe(79)
    // the editor's own undo reverts the whole batch in one step
    expect(await handle.undo!()).toBe(true)
    const after = await score()
    expect(firstNote(after)).toBe(78)
    expect(after.sections[1]!.bars[0]!.chords).toEqual([{ beat: 1, symbol: 'D' }])
    handle.dispose()
  })

  it('music surface sets the song metadata as one undoable step and reads it back', async () => {
    const { run, handle, score } = await open()
    const meta = {
      description: 'A morning song',
      keywords: ['dawn'],
      authors: [{ name: 'Ann', role: 'lyricist' }],
      license: 'CC-BY-4.0',
      licenseText: 'Credit Ann',
      source: 'https://example.org/song',
      language: ['zh', 'en'],
    }
    const [applied] = await run('edit', [
      { name: 'music_apply', input: { ops: [{ op: 'setMeta', ...meta }] } },
    ])
    expect(applied!.mutated).toBe(true)
    expect((await score()).meta).toEqual({ title: '晨光 Morning Light', ...meta })
    const [read] = await run('read', [{ name: 'music_read', input: {} }])
    expect(String(read!.output)).toContain(`Metadata: ${JSON.stringify(meta)}`)
    // the editor's own undo restores the metadata it had
    expect(await handle.undo!()).toBe(true)
    expect((await score()).meta).toEqual({
      title: '晨光 Morning Light',
      authors: [{ name: 'GladOffice', role: 'composer' }],
    })
    handle.dispose()
  })

  it('imports an attached score and restores the previous score with Undo', async () => {
    const registry = createAgentAttachmentRegistry('score-import')
    const [picked] = registry.register([
      new File(['%', ' '.repeat(2 * 1024 * 1024), '\n', abc], 'song.abc'),
    ])
    const capture = registry.capture('score-import', [picked!.id])
    const readAttachment = vi.fn<
      NonNullable<NonNullable<EditorContext['agentHost']>['readAttachment']>
    >(async ({ attachmentId, accept }) => {
      const file = await capture.file(attachmentId, accept)
      return file.ok
        ? { ok: true, value: file }
        : { ok: false, code: 'invalid', message: file.error }
    })
    const { handle, agent, value, score } = await open('score-import', {
      readAttachment,
      requestAgent: vi.fn(),
    })
    try {
      const before = await score()
      value(await agent.beginRun({ runId: 'import', attachmentIds: [picked!.id] }))
      const call = (file: string) =>
        agent.execute({
          runId: 'import',
          call: {
            id: file,
            name: 'music_apply',
            input: { ops: [{ op: 'importScore', file }] },
          },
        })
      expect(
        value(
          await agent.assess!({
            runId: 'import',
            call: {
              id: 'preview',
              name: 'music_apply',
              input: { ops: [{ op: 'import_score', file: 'attachment:0' }] },
            },
          }),
        ),
      ).toEqual({ kind: 'replace-document' })
      const bad = await call('attachment:1')
      expect(bad.ok && !bad.value.isError).toBe(false)
      expect(readAttachment).not.toHaveBeenCalled()
      const imported = value(await call('attachment:0'))
      expect(imported.mutated, imported.output).toBe(true)
      expect(imported.output).toContain('import note(s)')
      expect((await score()).meta.title).toBe('Matrix Tune')
      value(await agent.endRun({ runId: 'import' }))
      expect(await handle.undo!()).toBe(true)
      expect(await score()).toEqual(before)
    } finally {
      capture.dispose()
      handle.dispose()
    }
  })

  it('keeps an intervening edit when a score attachment finishes importing', async () => {
    const readAttachment = vi.fn(async () => {
      await handle.undo!()
      return {
        ok: true as const,
        value: { name: 'song.abc', bytes: new TextEncoder().encode(abc) },
      }
    })
    const { handle, agent, value, score, run } = await open('score-import', {
      readAttachment,
      requestAgent: vi.fn(),
    })
    try {
      const before = await score()
      await run('first', [
        { name: 'music_apply', input: { ops: [{ op: 'setMeta', title: 'Edited' }] } },
      ])
      value(await agent.beginRun({ runId: 'import', attachmentIds: ['picked'] }))
      const result = value(
        await agent.execute({
          runId: 'import',
          call: {
            id: 'apply',
            name: 'music_apply',
            input: { ops: [{ op: 'importScore', file: 'attachment:picked' }] },
          },
        }),
      )
      expect(result.isError).toBe(true)
      expect(result.output).toContain('changed during import')
      expect(await score()).toEqual(before)
    } finally {
      handle.dispose()
    }
  })

  // docs/spec/music/hum.md, Agent and command line › In the editor's AI panel
  it("the editor's agent transcribes an attached audio file as one undo step", async () => {
    const readAttachment = vi.fn(async () => ({
      ok: true as const,
      value: { name: 'hum.wav', bytes: sungWav([67, 69, 71, 72]) },
    }))
    const { handle, agent, value, score } = await open('transcribe', {
      readAttachment,
      requestAgent: vi.fn(),
    })
    try {
      const before = await score()
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      const result = value(
        await agent.execute({
          runId: 'hum',
          call: {
            id: 'apply',
            name: 'music_apply',
            input: {
              ops: [
                {
                  op: 'transcribeAudio',
                  file: 'attachment:0',
                  section: 'a',
                  bar: 1,
                  track: 'melody',
                  asSung: true,
                  bpm: 120,
                  downbeat: 0,
                },
              ],
            },
          },
        }),
      )
      expect(result.isError, result.output).toBeFalsy()
      expect(result.mutated).toBe(true)
      expect(readAttachment).toHaveBeenCalledOnce()
      const written = (await score()).sections
        .find((s) => s.id === 'a')!
        .bars[0]!.notes.melody!.filter((e) => e.pitch !== null)
        .map((e) => e.pitch)
      expect(written).toEqual([67, 69, 71, 72])
      value(await agent.endRun({ runId: 'hum' }))
      // the melody is one step: one Undo takes it away
      expect(await handle.undo!()).toBe(true)
      expect(await score()).toEqual(before)
    } finally {
      handle.dispose()
    }
  })

  it("the editor's agent transcribes an attached MP3 through the browser's decoder", async () => {
    // the browser's decoder, standing in: it hands back the line at the rate asked for
    const decode = vi.fn(async () => {
      const line = sungLine([67, 69, 71, 72], 16_000)
      return {
        numberOfChannels: 2,
        length: line.length,
        sampleRate: 16_000,
        getChannelData: () => line,
      }
    })
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = decode
      },
    )
    const readAttachment = vi.fn(async (_request: { accept: string[] }) => ({
      ok: true as const,
      value: { name: 'hum.mp3', bytes: new TextEncoder().encode('ID3 an mp3 stand-in') },
    }))
    const { handle, agent, value, score } = await open('transcribe', {
      readAttachment,
      requestAgent: vi.fn(),
    })
    try {
      const before = await score()
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      const op = {
        op: 'transcribeAudio',
        file: 'attachment:0',
        section: 'a',
        bar: 1,
        track: 'melody',
        asSung: true,
        bpm: 120,
        downbeat: 0,
      }
      const result = value(
        await agent.execute({
          runId: 'hum',
          call: { id: 'apply', name: 'music_apply', input: { ops: [op] } },
        }),
      )
      expect(result.isError, result.output).toBeFalsy()
      expect(decode).toHaveBeenCalledOnce()
      expect(readAttachment.mock.calls[0]![0]).toMatchObject({
        accept: expect.arrayContaining(['wav', 'flac', 'mp3', 'm4a', 'ogg']),
      })
      const written = (await score()).sections
        .find((s) => s.id === 'a')!
        .bars[0]!.notes.melody!.filter((e) => e.pitch !== null)
        .map((e) => e.pitch)
      expect(written).toEqual([67, 69, 71, 72])
      value(await agent.endRun({ runId: 'hum' }))
      expect(await handle.undo!()).toBe(true)
      expect(await score()).toEqual(before)
    } finally {
      handle.dispose()
      vi.unstubAllGlobals()
    }
  })

  it("the editor's agent refuses transcribeAudio without an attached audio file it can decode", async () => {
    const readAttachment = vi.fn(async () => ({
      ok: true as const,
      value: { name: 'hum.wav', bytes: new TextEncoder().encode('ID3 not a wave') },
    }))
    const { handle, agent, value, score } = await open('transcribe', {
      readAttachment,
      requestAgent: vi.fn(),
    })
    try {
      const before = await score()
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      const send = async (ops: unknown[]) =>
        value(
          await agent.execute({
            runId: 'hum',
            call: { id: String(Math.random()), name: 'music_apply', input: { ops } },
          }),
        )
      const op = { op: 'transcribeAudio', file: 'attachment:0', section: 'a', bar: 1 }
      // a path on a disk is not an attachment
      const path = await send([{ ...op, file: 'hum.wav' }])
      expect(path.isError).toBe(true)
      expect(path.output).toContain('not a file attached')
      // with another op it is not alone
      const mixed = await send([op, { op: 'setMeta', title: 'x' }])
      expect(mixed.isError).toBe(true)
      expect(mixed.output).toContain('alone')
      // that refusal comes first, as on the command line, whatever else is wrong
      const after = await send([{ op: 'setNote', section: 'a', bar: 999, note: 1 }, op])
      expect(JSON.parse(after.output).failure).toMatchObject({
        index: 1,
        op: 'transcribeAudio',
        error: 'Send transcribeAudio alone with an audio file.',
      })
      // a mistyped destination is said before the file is read
      const missing = await send([{ ...op, section: 'nowhere' }])
      expect(missing.isError).toBe(true)
      expect(readAttachment).not.toHaveBeenCalled()
      // what is not WAV or FLAC goes to the browser's decoder; none here, so it is refused
      const mp3 = await send([op])
      expect(mp3.isError).toBe(true)
      expect(mp3.output).toContain('convert it to WAV or FLAC')
      expect(await score()).toEqual(before)
    } finally {
      handle.dispose()
    }
  })

  /** a mount whose agent reads `take` as the attached file, and a transcribeAudio call */
  async function withTake(take: () => Promise<Uint8Array> | Uint8Array) {
    const readAttachment = vi.fn(async () => ({
      ok: true as const,
      value: { name: 'hum.wav', bytes: await take() },
    }))
    const opened = await open('transcribe', { readAttachment, requestAgent: vi.fn() })
    const op = (bar: number) => ({
      op: 'transcribeAudio',
      file: 'attachment:0',
      section: 'a',
      bar,
      track: 'melody',
      asSung: true,
      bpm: 120,
      downbeat: 0,
    })
    const send = async (bar: number, onProgress?: () => void) =>
      opened.value(
        await opened.agent.execute(
          { runId: 'hum', call: { id: `b${bar}`, name: 'music_apply', input: { ops: [op(bar)] } } },
          onProgress ? { onProgress } : undefined,
        ),
      )
    return { ...opened, readAttachment, op, send }
  }

  it("the editor's agent asks before a transcription writes over notes", async () => {
    const { handle, agent, value, score, op } = await withTake(() => sungWav([67]))
    try {
      const doc = await score()
      const bars = doc.sections.find((s) => s.id === 'a')!.bars
      const filled = bars.filter((b) => b.notes.melody?.some((e) => e.pitch !== null)).length
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      const notice = value(
        await agent.assess!({
          runId: 'hum',
          call: { id: 'ask', name: 'music_apply', input: { ops: [op(1)] } },
        }),
      )
      expect(filled).toBeGreaterThan(0)
      expect(notice).toEqual({ kind: 'delete-content', count: filled, unit: 'bars' })
    } finally {
      handle.dispose()
    }
  })

  it("the editor's agent transcribes a two-bar take at the last bar as one undo step", async () => {
    const { handle, agent, value, score, send } = await withTake(() =>
      sungWav([67, 69, 71, 72, 74, 72, 71, 69]),
    )
    try {
      const before = await score()
      const last = before.sections.find((s) => s.id === 'a')!.bars.length
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      const result = await send(last)
      expect(result.isError, result.output).toBeFalsy()
      const bars = (await score()).sections.find((s) => s.id === 'a')!.bars
      expect(bars).toHaveLength(last + 1)
      const sung = (b: number) => bars[b - 1]!.notes.melody!.filter((e) => e.pitch !== null)
      expect(sung(last).map((e) => e.pitch)).toEqual([67, 69, 71, 72])
      expect(sung(last + 1).map((e) => e.pitch)).toEqual([74, 72, 71, 69])
      value(await agent.endRun({ runId: 'hum' }))
      // one Undo takes away the notes and the added bar
      expect(await handle.undo!()).toBe(true)
      expect(await score()).toEqual(before)
    } finally {
      handle.dispose()
    }
  })

  it("the editor's agent reports a transcription's progress", async () => {
    // a slow read of the attachment (25 seconds) reports the call alive while it lasts
    const progress = vi.fn()
    const { handle, agent, value, send } = await withTake(() => {
      const before = progress.mock.calls.length
      vi.advanceTimersByTime(25_000)
      expect(progress.mock.calls.length - before).toBeGreaterThanOrEqual(2)
      return sungWav([67, 69])
    })
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      expect((await send(1, progress)).isError).toBeFalsy()
      // and the analysis itself reports how far it has come
      expect(progress.mock.calls.some(([p]) => p.done > 0)).toBe(true)
    } finally {
      vi.useRealTimers()
      handle.dispose()
    }
  })

  it("the editor's agent stops a transcription at its own deadline", async () => {
    // an attachment read that never ends: the call ends at 9 minutes, before the dock's cap
    const { handle, agent, value, score, send } = await withTake(
      () => new Promise<Uint8Array>(() => {}),
    )
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    try {
      const before = await score()
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      const progress = vi.fn()
      const pending = send(1, progress)
      await vi.advanceTimersByTimeAsync(9 * 60_000 + 1)
      const result = await pending
      expect(result.isError).toBe(true)
      expect(result.output).toContain('took too long')
      // alive all along: a report every 10 seconds
      expect(progress.mock.calls.length).toBeGreaterThanOrEqual(50)
      vi.useRealTimers()
      expect(await score()).toEqual(before)
    } finally {
      vi.useRealTimers()
      handle.dispose()
    }
  })

  it("the editor's agent does not write a take over a score changed after it was allowed", async () => {
    const { handle, agent, value, score, run, op, readAttachment } = await withTake(() =>
      sungWav([67, 69, 71, 72]),
    )
    try {
      await run('first', [
        { name: 'music_apply', input: { ops: [{ op: 'setMeta', title: 'Edited' }] } },
      ])
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      // the dock asks about the bars at risk, then the user's Undo lands before Allow
      value(
        await agent.assess!({
          runId: 'hum',
          call: { id: 'ask', name: 'music_apply', input: { ops: [op(1)] } },
        }),
      )
      expect(await handle.undo!()).toBe(true)
      const before = await score()
      // read again, so only what was allowed is out of date (agent-rpc.md, Places)
      const read = { id: 'read', name: 'music_read', input: {} }
      value(await agent.execute({ runId: 'hum', call: read }))
      const result = value(
        await agent.execute({
          runId: 'hum',
          call: { id: 'go', name: 'music_apply', input: { ops: [op(1)] } },
        }),
      )
      expect(result.isError).toBe(true)
      expect(result.output).toContain('changed after this transcription was allowed')
      expect(readAttachment).not.toHaveBeenCalled()
      expect(await score()).toEqual(before)
    } finally {
      handle.dispose()
    }
  })

  it("the editor's agent forgets a transcription's answer when its run ends", async () => {
    // Codex r3, 2026-12-04: a denied transcription's entry stayed until the editor closed
    const { handle, agent, value, run, op } = await withTake(() => sungWav([67, 69, 71, 72]))
    try {
      value(await agent.beginRun({ runId: 'asked', attachmentIds: ['take'] }))
      value(
        await agent.assess!({
          runId: 'asked',
          call: { id: 'ask', name: 'music_apply', input: { ops: [op(1)] } },
        }),
      )
      value(await agent.endRun({ runId: 'asked' }))
      await run('edit', [
        { name: 'music_apply', input: { ops: [{ op: 'setMeta', title: 'Edited' }] } },
      ])
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      const result = value(
        await agent.execute({
          runId: 'hum',
          call: { id: 'go', name: 'music_apply', input: { ops: [op(1)] } },
        }),
      )
      expect(result.isError, result.output).toBeFalsy()
    } finally {
      handle.dispose()
    }
  })

  it("the editor's agent reports a transcription as one record", async () => {
    const { handle, agent, value, send } = await withTake(() => sungWav([67, 69, 71, 72]))
    try {
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      const result = await send(1)
      expect(result.isError, result.output).toBeFalsy()
      const { summary } = JSON.parse(result.output) as { summary: string[] }
      // as the command line: the caller's one op, not the paste it stands for
      expect(summary).toHaveLength(1)
      expect(summary[0]).toMatch(/^transcribeAudio: /)
    } finally {
      handle.dispose()
    }
  })

  it("the editor's agent names the first op sent alone in a batch, as the command line does", async () => {
    const { handle, agent, value } = await open('transcribe', { requestAgent: vi.fn() })
    try {
      value(await agent.beginRun({ runId: 'mixed', attachmentIds: [] }))
      const take = { op: 'transcribeAudio', file: 'attachment:0', section: 'a', bar: 1 }
      const result = value(
        await agent.execute({
          runId: 'mixed',
          call: {
            id: 'both',
            name: 'music_apply',
            input: { ops: [{ op: 'importScore', file: 'attachment:0' }, take] },
          },
        }),
      )
      expect(result.isError).toBe(true)
      expect(JSON.parse(result.output).failure).toMatchObject({
        index: 0,
        op: 'importScore',
        error: 'Send importScore alone with a score file.',
      })
    } finally {
      handle.dispose()
    }
  })

  it("the editor's agent does not write a take over a score edited while it was read", async () => {
    let edit: () => Promise<unknown> = async () => {}
    const { handle, agent, value, score, run, send } = await withTake(async () => {
      await edit()
      return sungWav([67, 69, 71, 72])
    })
    try {
      const original = await score()
      await run('first', [
        { name: 'music_apply', input: { ops: [{ op: 'setMeta', title: 'Edited' }] } },
      ])
      // the user's Undo lands while the attachment is read
      edit = async () => handle.undo!()
      value(await agent.beginRun({ runId: 'hum', attachmentIds: ['take'] }))
      const result = await send(1)
      expect(result.isError).toBe(true)
      expect(result.output).toContain('The score changed while the take was read or heard')
      // the Undo stands, and no take was written over it
      expect(await score()).toEqual(original)
    } finally {
      handle.dispose()
    }
  })

  it('music_apply lists the bars still to write after the written notes', async () => {
    const { run, handle } = await open()
    const [started, mixed, last] = await run('compose', [
      {
        name: 'music_apply',
        input: {
          ops: [
            { op: 'addTrack', kind: 'notes', id: 'lead', name: 'Lead' },
            { op: 'setNote', section: 'intro', bar: 1, note: 1, track: 'lead', pitch: 'C5' },
          ],
        },
      },
      { name: 'music_apply', input: { ops: [{ op: 'setTrackMix', track: 'lead', gainDb: -3 }] } },
      {
        name: 'music_apply',
        input: {
          ops: [{ op: 'setNote', section: 'a2', bar: 9, note: 1, track: 'lead', pitch: 'C5' }],
        },
      },
    ])
    // 27 bars: the lead has its first bar written, 26 left after it
    expect(JSON.parse(started!.output)).toMatchObject({ applied: true, emptyBars: 26 })
    // a batch that writes no notes, and one that reaches the score's end, list nothing
    expect(JSON.parse(mixed!.output)).not.toHaveProperty('emptyBars')
    expect(JSON.parse(last!.output)).not.toHaveProperty('emptyBars')
    handle.dispose()
  })

  it('music surface rejects a bad batch without changing the score', async () => {
    const { run, handle, score, undoRun } = await open()
    const [result] = await run('bad', [
      {
        name: 'music_apply',
        input: {
          ops: [
            { op: 'setNote', section: 'a', bar: 1, note: 1, pitch: 60 },
            { op: 'setChord', section: 'a', bar: 1, symbol: 'Zz' },
          ],
        },
      },
    ])
    expect(result!.isError).toBe(true)
    expect(result!.output).toContain('"index":1')
    expect(firstNote(await score())).toBe(78)
    expect(await undoRun('bad')).toBe('gone')
    handle.dispose()
  })

  it('music surface undoes a run only while it is the latest change', async () => {
    const { run, handle, score, undoRun } = await open()
    const edit = (pitch: number) => ({
      name: 'music_apply',
      input: { ops: [{ op: 'setNote', section: 'a', bar: 1, note: 1, pitch }] },
    })
    await run('one', [edit(80), edit(81)])
    expect(firstNote(await score())).toBe(81)
    expect(await undoRun('one')).toBe('undone')
    expect(firstNote(await score())).toBe(78)
    await run('two', [edit(83)])
    // a later change by the user: the run is no longer the latest
    await run('user', [edit(84)])
    expect(await undoRun('two')).toBe('not-latest')
    expect(firstNote(await score())).toBe(84)
    handle.dispose()
  })

  it('music surface checks the score and suggests chords without editing', async () => {
    const { run, handle, score, context } = await open()
    const before = await score()
    const [check, harmony, missing] = await run('look', [
      { name: 'music_check', input: {} },
      { name: 'music_harmonize', input: { section: 'a', toBar: 2 } },
      { name: 'music_harmonize', input: { section: 'nope' } },
    ])
    expect(JSON.parse(check!.output)).toEqual({ issues: [] })
    const { chords } = JSON.parse(harmony!.output) as {
      chords: {
        bar: number
        beat: number
        symbol: string
        degree: string
        alternatives: unknown[]
      }[]
    }
    expect(chords.length).toBeGreaterThan(0)
    expect(chords[0]).toMatchObject({ bar: 1, beat: 1 })
    expect(chords[0]!.degree).toBeTruthy()
    expect(Array.isArray(chords[0]!.alternatives)).toBe(true)
    expect(harmony!.mutated).toBeUndefined()
    expect(missing!.isError).toBe(true)
    expect(missing!.output).toContain('unknown section "nope"')
    expect(await score()).toEqual(before)
    expect(context.onDirty).not.toHaveBeenCalledWith(true)
    handle.dispose()
  })

  it('music_check with sound measures the rendered score, and one that cannot play says why', async () => {
    const { run, handle, score } = await open()
    const before = await score()
    const figures = { lufs: -15.2 }
    const measure = vi.spyOn(Player.prototype, 'measure').mockResolvedValueOnce(figures as never)
    const [plain, sound] = await run('sound', [
      { name: 'music_check', input: {} },
      { name: 'music_check', input: { sound: true } },
    ])
    expect(JSON.parse(plain!.output)).toEqual({ issues: [] })
    expect(JSON.parse(sound!.output)).toEqual({ issues: [], sound: figures })
    expect(measure).toHaveBeenCalledTimes(1)
    expect(sound!.mutated).toBeUndefined()
    measure.mockRejectedValueOnce(new Error('no sound'))
    const [failed] = await run('again', [{ name: 'music_check', input: { sound: true } }])
    expect(failed!.isError).toBe(true)
    expect(JSON.parse(failed!.output)).toEqual({ issues: [], soundError: 'no sound' })
    expect(await score()).toEqual(before)
    measure.mockRestore()
    handle.dispose()
  })

  it('has no agent surface without a mount session', async () => {
    const { handle } = await open(null)
    expect(handle.agent).toBeUndefined()
    handle.dispose()
  })
})
