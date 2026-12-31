// SPDX-License-Identifier: Apache-2.0
// `convert clip.glad --to mp4` (docs/spec/video.md, 6, MP4 from the CLI and MCP): the app's
// own video export run in the local Chrome, checked by tools/verify-mp4.mjs. Skipped where
// there is no Chrome or no ffmpeg.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeWav } from '@gladoffice/audio-core/wav'
import { findBrowser } from '../src/formats/diagrams'
import { readGladFile, run, tempDir, writeGladFile } from './helpers'

const REPO = resolve(__dirname, '../../..')
const hasFfmpeg = ['ffprobe', 'ffmpeg'].every(
  (tool) => spawnSync(tool, ['-version'], { stdio: 'ignore' }).status === 0,
)

/** a 2 s 640 × 360 video: a text, a 440 Hz tone for the whole length and one caption */
async function clip(): Promise<{ dir: string; file: string }> {
  const dir = tempDir()
  const file = join(dir, 'clip.glad')
  const made = await run([
    'design',
    'create',
    '--kind',
    'video',
    '--blank',
    '640x360',
    '--out',
    file,
    '--json',
  ])
  expect(made.code, made.stdout).toBe(0)
  const rate = 48_000
  const tone = new Float32Array(rate * 2)
  for (let i = 0; i < tone.length; i++) tone[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / rate)
  const wav = join(dir, 'tone.wav')
  writeFileSync(wav, writeWav([tone, tone], rate))
  const ops = join(dir, 'ops.json')
  writeFileSync(
    ops,
    JSON.stringify([
      { op: 'setSceneLength', page: 0, length: 2000 },
      {
        op: 'addElement',
        page: 0,
        element: { type: 'text', id: 't', text: 'Hello', x: 40, y: 40, fontSize: 64 },
      },
      { op: 'addAnimation', id: 't', effect: 'fade', trigger: 'auto' },
      { op: 'addAudioClip', file: wav, start: 0, id: 'tone' },
      { op: 'addCaption', start: 200, end: 1500, text: 'A caption' },
    ]),
  )
  const applied = await run(['design', 'apply', file, '--ops', ops, '--json'])
  expect(applied.code, applied.stdout).toBe(0)
  return { dir, file }
}

/** tools/verify-mp4.mjs on `mp4` against `glad`: its report */
function verify(
  mp4: string,
  glad: string,
  audioCodec: string,
  audio = 'auto',
  more: string[] = [],
) {
  const r = spawnSync(
    process.execPath,
    [
      join(REPO, 'tools/verify-mp4.mjs'),
      mp4,
      '--glad',
      glad,
      '--audio',
      audio,
      '--audio-codec',
      audioCodec,
      ...more,
      '--json',
    ],
    { encoding: 'utf8', cwd: REPO },
  )
  const report = JSON.parse(r.stdout) as {
    ok: boolean
    checks: { name: string; status: string; detail: string }[]
    sync?: { ok: boolean; offset?: number }[]
  }
  return { ...report, failed: report.checks.filter((c) => c.status === 'failed') }
}

describe.skipIf(!findBrowser() || !hasFfmpeg)('convert --to mp4', () => {
  it('convert --to mp4 writes the video with its sound and captions, and verify-mp4 passes it', async () => {
    const { dir, file } = await clip()
    const out = join(dir, 'clip.mp4')
    const r = await run(
      ['convert', file, '--to', 'mp4', '--out', out, '--resolution', '360', '--json'],
      { cwd: dir },
    )
    expect(r.code, r.stdout).toBe(0)
    const detail = r.json().detail
    expect(detail).toMatchObject({
      width: 640,
      height: 360,
      fps: 30,
      frames: 60,
      duration_ms: 2000,
      video_codec: expect.stringMatching(/^avc/),
      captions: true,
    })
    // the bundled AAC encoder runs where Chrome has none, so the sound is never Opus here
    expect(detail.audio_codec).toBe('aac')
    expect(r.json().warnings ?? []).not.toContainEqual(
      expect.objectContaining({ code: 'audio_opus' }),
    )
    expect(detail.notes).not.toContain('no-sound')
    expect(detail.notes).not.toContain('fallback')
    expect(readFileSync(out).subarray(4, 8).toString('latin1')).toBe('ftyp')
    const report = verify(out, file, detail.audio_codec)
    expect(report.failed).toEqual([])
    expect(report.checks.find((c) => c.name.startsWith('audio ('))?.detail).toBe(detail.audio_codec)
  }, 300_000)

  it('--srt writes the captions beside the MP4 under a name players do not load', async () => {
    const { dir, file } = await clip()
    const out = join(dir, 'film.mp4')
    const r = await run(
      [
        'convert',
        file,
        '--to',
        'mp4',
        '--out',
        out,
        '--resolution',
        '360',
        '--fps',
        '15',
        '--srt',
        '--json',
      ],
      { cwd: dir },
    )
    expect(r.code, r.stdout).toBe(0)
    const srt = join(dir, 'subtitles-film.srt')
    expect(r.json().detail).toMatchObject({ fps: 15, frames: 30, srt })
    expect(readFileSync(srt, 'utf8')).toBe('1\r\n00:00:00,200 --> 00:00:01,500\r\nA caption\r\n')
  }, 300_000)

  it('--srt keeps an existing captions file unless --force', async () => {
    const { dir, file } = await clip()
    const srt = join(dir, 'subtitles-film.srt')
    writeFileSync(srt, 'hand-edited')
    writeFileSync(join(dir, 'film.srt'), 'of an earlier export')
    const args = ['convert', file, '--to', 'mp4', '--out', join(dir, 'film.mp4'), '--srt']
    const refused = await run([...args, '--json'], { cwd: dir })
    expect(refused.code).toBe(2)
    expect(refused.json()).toMatchObject({ code: 'output_exists' })
    expect(readFileSync(srt, 'utf8')).toBe('hand-edited')
    expect(existsSync(join(dir, 'film.mp4'))).toBe(false)
    const forced = await run([...args, '--resolution', '360', '--force', '--json'], { cwd: dir })
    expect(forced.code, forced.stdout).toBe(0)
    expect(readFileSync(srt, 'utf8')).toContain('A caption')
    expect(forced.json().warnings).toContainEqual(
      expect.objectContaining({ code: 'subtitle_file_beside' }),
    )
  }, 300_000)

  it('a subtitle file beside the video is named only when its captions are burned in', async () => {
    const { dir, file } = await clip()
    writeFileSync(join(dir, 'film.srt'), 'of an earlier export')
    const silent = join(dir, 'silent.glad')
    await writeGladFile(silent, { ...(await readGladFile(file)), captions: undefined })
    const codes = async (from: string, ...more: string[]) => {
      const args = ['convert', from, '--to', 'mp4', '--out', join(dir, 'film.mp4'), '--force']
      const r = await run([...args, '--resolution', '360', '--fps', '10', '--json', ...more], {
        cwd: dir,
      })
      expect(r.code, r.stdout).toBe(0)
      return (r.json().warnings ?? []).map((w: { code: string }) => w.code)
    }
    expect(await codes(file)).toContain('subtitle_file_beside')
    expect(await codes(silent, '--srt')).toEqual(['no_captions'])
  }, 300_000)

  it('--recording writes the recorded talk, and refuses a deck without one', async () => {
    const { dir, file } = await clip()
    const film = await readGladFile(file)
    const deck = join(dir, 'talk.glad')
    const [first] = film.pages
    const doc = {
      ...film,
      kind: 'deck',
      audio: undefined,
      captions: undefined,
      pages: [first, { ...first, id: 'two', elements: [] }],
    }
    await writeGladFile(deck, doc)
    const out = join(dir, 'talk.mp4')
    const args = ['convert', deck, '--to', 'mp4', '--out', out, '--resolution', '360']
    args.push('--fps', '15', '--recording', '--json')
    const refused = await run(args, { cwd: dir })
    expect(refused.code).toBe(1)
    expect(refused.stdout + refused.stderr).toContain('no recorded talk')

    const some = await run([...args, '--pages', '1'], { cwd: dir })
    expect([some.code, some.stdout + some.stderr]).toEqual([
      1,
      expect.stringContaining('leave --pages out'),
    ])

    const tone = `data:audio/wav;base64,${readFileSync(join(dir, 'tone.wav')).toString('base64')}`
    const voice = [{ src: tone, at: 0, duration: 2000 }]
    const slides = [
      { page: first.id, at: 0 },
      { page: 'two', at: 1200 },
    ]
    // as a browser records it: written as it goes, so it names no length
    const picture = join(dir, 'camera.webm')
    const green = ['-f', 'lavfi', '-i', 'color=c=lime:s=320x180:r=24:d=2', '-c:v', 'libvpx']
    spawnSync('ffmpeg', ['-v', 'error', ...green, '-f', 'webm', '-live', '1', picture])
    const src = `data:video/webm;base64,${readFileSync(picture).toString('base64')}`
    const camera = { clips: [{ src, at: 0, duration: 2000 }], hidden: ['two'] }
    await writeGladFile(deck, { ...doc, recording: { duration: 2000, voice, camera, slides } })
    const r = await run(args, { cwd: dir })
    expect(r.code, r.stdout).toBe(0)
    // the talk's two seconds, not five for each slide
    expect(r.json().detail).toMatchObject({ duration_ms: 2000, frames: 30, audio_codec: 'aac' })
    // the camera's picture in its corner, and not on the slide it is hidden on
    const greenAt = (seconds: string) => {
      const pixel = ['-vf', 'crop=2:2:580:310,scale=1:1', '-frames:v', '1', '-pix_fmt', 'rgb24']
      const args = ['-v', 'error', '-ss', seconds, '-i', out, ...pixel, '-f', 'rawvideo', '-']
      const [red, , blue] = spawnSync('ffmpeg', args).stdout
      return red! < 100 && blue! < 100
    }
    expect([greenAt('0.6'), greenAt('1.7')]).toEqual([true, false])
  }, 300_000)

  it('--no-sound writes a silent MP4', async () => {
    const { dir, file } = await clip()
    const out = join(dir, 'quiet.mp4')
    const r = await run(
      [
        'convert',
        file,
        '--to',
        'mp4',
        '--out',
        out,
        '--resolution',
        '360',
        '--no-sound',
        '--no-captions',
        '--json',
      ],
      { cwd: dir },
    )
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ audio_codec: null, captions: false })
    expect(existsSync(join(dir, 'quiet.srt'))).toBe(false)
    expect(verify(out, file, 'aac', 'silent').failed).toEqual([])
  }, 300_000)

  it('the MP4 has effect sounds at their steps and transition sounds at their pages, within a frame', async () => {
    const dir = tempDir()
    const file = join(dir, 'sounds.glad')
    const made = await run(
      ['design', 'create', '--kind', 'video', '--blank', '640x360', '--out', file, '--json'],
      { cwd: dir },
    )
    expect(made.code, made.stdout).toBe(0)
    const text = (id: string) => ({ type: 'text', id, text: id, x: 40, y: 40, fontSize: 64 })
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'setSceneLength', page: 0, length: 2000 },
        { op: 'addElement', page: 0, element: text('one') },
        { op: 'addAnimation', id: 'one', effect: 'fade', trigger: 'auto', sound: 'pop' },
        { op: 'addPage' },
        { op: 'setSceneLength', page: 1, length: 2000 },
        { op: 'setTransition', page: 1, effect: 'fade', sound: 'coin' },
        { op: 'addElement', page: 1, element: text('two') },
        {
          op: 'addAnimation',
          id: 'two',
          effect: 'fade',
          trigger: 'auto',
          delay: 700,
          sound: 'laser',
        },
      ]),
    )
    const applied = await run(['design', 'apply', file, '--ops', ops, '--json'], { cwd: dir })
    expect(applied.code, applied.stdout).toBe(0)
    const out = join(dir, 'sounds.mp4')
    const r = await run(
      ['convert', file, '--to', 'mp4', '--out', out, '--resolution', '360', '--json'],
      { cwd: dir },
    )
    expect(r.code, r.stdout).toBe(0)
    const report = verify(out, file, 'aac', 'required', ['--sync'])
    expect(report.failed).toEqual([])
    expect(report.sync).toHaveLength(3)
    expect(report.sync!.every((e) => e.ok)).toBe(true)
  }, 300_000)
})
