// SPDX-License-Identifier: Apache-2.0
// `.gladsound` documents in the CLI (docs/spec/sound-effects.md, .gladsound documents).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { soundInfo } from '@gladoffice/audio-core/tags-file'
import { readWav } from '@gladoffice/audio-core/wav'
import { newScore } from '@gladoffice/music-core'
import { serialize } from '@gladoffice/music-core/file'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const DROP = {
  meta: { title: 'Drop' },
  layers: [{ recipe: 'tone', params: { freq: 400, toFreq: 1200, decay: 0.05 } }],
}

describe('a gladsound in the CLI', () => {
  it("audio render writes a score's title and authors into the sound file", async () => {
    const dir = tempDir()
    const score = newScore('Winter')
    score.meta.authors = [{ name: 'Ann Lee', role: 'composer' }]
    score.sections[0]!.bars.length = 1
    const song = join(dir, 'winter.gladmusic')
    writeFileSync(song, serialize(score))
    const wav = join(dir, 'winter.wav')
    const rendered = await cli(['audio', 'render', song, '--out', wav], dir)
    expect(rendered.code, rendered.stdout + rendered.stderr).toBe(0)
    expect(soundInfo(readFileSync(wav)).meta).toMatchObject({
      title: 'Winter',
      authors: [{ name: 'Ann Lee' }],
    })
  })

  it('audio apply makes, reads, changes and renders a gladsound', async () => {
    const dir = tempDir()
    const path = join(dir, 'drop.gladsound')
    const opsFile = join(dir, 'ops.json')
    const apply = (ops: object[], ...more: string[]) => {
      writeFileSync(opsFile, JSON.stringify(ops))
      return cli(['audio', 'apply', path, '--ops', opsFile, ...more], dir)
    }
    const made = await apply([{ op: 'insertSound', document: DROP }])
    expect(made.code, made.stdout + made.stderr).toBe(0)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
      format: 'gladsound',
      schema: 1,
      ...DROP,
    })

    const read = await cli(['audio', 'read', path], dir)
    const { detail } = read.json()
    expect(detail).toMatchObject({ format: 'gladsound', meta: { title: 'Drop' } })
    const document = detail.tracks[0].clips[0].gladsound
    expect(document.layers).toEqual(DROP.layers)

    document.layers.push({ recipe: 'tick', at: 0.3 })
    const changed = await apply([
      { op: 'replaceSound', at: 0, document },
      { op: 'setDocumentInfo', title: 'Drip' },
    ])
    expect(changed.code, changed.stdout + changed.stderr).toBe(0)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({
      meta: { title: 'Drip' },
      layers: [{ recipe: 'tone' }, { recipe: 'tick', at: 0.3 }],
    })

    const wav = join(dir, 'drop.wav')
    const rendered = await cli(['audio', 'render', path, '--out', wav], dir)
    expect(rendered.code, rendered.stdout + rendered.stderr).toBe(0)
    // its Info is the document's, and it has no tags beside it to leave out
    expect(rendered.json().warnings).toBeUndefined()
    const sound = readWav(readFileSync(wav))
    expect(sound.sampleRate).toBe(48000)
    expect(sound.channels[0]!.length).toBeGreaterThan(0.3 * 48000)
    expect((await cli(['info', path], dir)).json().summary).toContain('48000 Hz')

    // more than the one sound is no gladsound
    const before = readFileSync(path, 'utf8')
    const more = await apply([{ op: 'fadeOut', from: 0, to: 0.1 }])
    expect(more.code).not.toBe(0)
    expect(more.stdout + more.stderr).toContain('one synthesized sound')
    expect(readFileSync(path, 'utf8')).toBe(before)
    const other = join(dir, 'faded.wav')
    expect((await apply([{ op: 'fadeOut', from: 0, to: 0.1 }], '--out', other)).code).toBe(0)
    expect(existsSync(other)).toBe(true)
  }, 180_000)

  it('a bad or newer gladsound says what is wrong', async () => {
    const dir = tempDir()
    const path = join(dir, 'x.gladsound')
    const error = async (value: object) => {
      writeFileSync(path, JSON.stringify(value))
      const r = await cli(['audio', 'read', path], dir)
      expect(r.code).not.toBe(0)
      return r.stdout + r.stderr
    }
    const layers = [{ recipe: 'tone', params: { decay: 99 } }]
    expect(await error({ format: 'gladsound', schema: 1, layers })).toContain(
      'layers[0].params.decay',
    )
    expect(await error({ format: 'gladsound', schema: 9, layers })).toMatch(/newer/i)
  }, 180_000)
})
