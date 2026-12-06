// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, New files: `image apply` and `audio apply` on a file that does
// not exist yet make it when the batch's first op creates the document.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { readWav } from '@gladoffice/audio-core/wav'
import { run, tempDir } from './helpers'

const opsFile = (dir: string, ops: unknown[]) => {
  const file = join(dir, `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(file, JSON.stringify(ops))
  return file
}

describe('new files from ops', () => {
  it('image apply makes a blank picture and edits it in one batch', async () => {
    const dir = tempDir()
    const path = join(dir, 'new.png')
    const ops = opsFile(dir, [
      { op: 'newImage', width: 40, height: 30, background: '#336699' },
      { op: 'selectRect', x: 0, y: 0, width: 10, height: 10 },
      { op: 'fill', color: '#ff0000' },
    ])
    const r = await run(['image', 'apply', path, '--ops', ops, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const png = PNG.sync.read(readFileSync(path))
    expect([png.width, png.height]).toEqual([40, 30])
    expect([...png.data.subarray(0, 4)]).toEqual([255, 0, 0, 255])
    const far = (29 * 40 + 39) * 4
    expect([...png.data.subarray(far, far + 4)]).toEqual([0x33, 0x66, 0x99, 255])
  })

  it('a missing file without a creating first op is not found, and newImage comes first', async () => {
    const dir = tempDir()
    const path = join(dir, 'none.png')
    const missing = await run([
      'image',
      'apply',
      path,
      '--ops',
      opsFile(dir, [{ op: 'selectAll' }]),
      '--json',
    ])
    expect(missing.code).toBe(2)
    expect(existsSync(path)).toBe(false)
    const second = await run([
      'image',
      'apply',
      path,
      '--ops',
      opsFile(dir, [{ op: 'selectAll' }, { op: 'newImage', width: 4, height: 4 }]),
      '--json',
    ])
    expect(second.code).not.toBe(0)
  })

  it('newImage on an existing picture is refused and the picture is kept', async () => {
    const dir = tempDir()
    const path = join(dir, 'photo.png')
    const made = await run([
      'image',
      'apply',
      path,
      '--ops',
      opsFile(dir, [{ op: 'newImage', width: 4, height: 4 }]),
      '--json',
    ])
    expect(made.code, made.stdout + made.stderr).toBe(0)
    const before = readFileSync(path)
    const again = await run([
      'image',
      'apply',
      path,
      '--ops',
      opsFile(dir, [{ op: 'newImage', width: 8, height: 8 }]),
      '--json',
    ])
    expect(again.code).toBe(1)
    expect(again.stdout + again.stderr).toContain('newImage starts a new picture')
    expect(readFileSync(path)).toEqual(before)
    // best-effort drops a rejected first op: the retry starting with newImage is refused too
    const retried = await run([
      'image',
      'apply',
      path,
      '--ops',
      opsFile(dir, [
        { op: 'fill', color: 'nope' },
        { op: 'newImage', width: 8, height: 8 },
      ]),
      '--mode',
      'best-effort',
      '--json',
    ])
    expect(retried.stdout + retried.stderr).toContain('newImage starts a new picture')
    expect(readFileSync(path)).toEqual(before)
  })

  it('audio apply makes a blank sound and places sounds on it in one batch', async () => {
    const dir = tempDir()
    const path = join(dir, 'new.wav')
    const ops = opsFile(dir, [
      { op: 'setLength', seconds: 2 },
      { op: 'insertSynth', recipe: 'tone', at: 0.5 },
    ])
    const r = await run(['audio', 'apply', path, '--ops', ops, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const wav = readWav(readFileSync(path))
    expect(wav.channels.length).toBe(2)
    expect(wav.channels[0]!.length).toBe(2 * 48000)
    const peak = (from: number, to: number) =>
      Math.max(...wav.channels[0]!.subarray(from, to).map(Math.abs))
    expect(peak(0, 24000)).toBe(0)
    expect(peak(24000, 48000)).toBeGreaterThan(0.01)
  })
})
