// SPDX-License-Identifier: Apache-2.0
// Best-effort in image and audio stops at the first rejected op, as later ops act on what the
// ones before them left (docs/spec/agent-editors.md, Op batches).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { readWav, writeWav } from '@gladoffice/audio-core/wav'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }

async function apply(file: string, ops: unknown[], mode = 'best-effort') {
  const dir = tempDir()
  const out = join(dir, `out.${file.split('.').at(-1)}`)
  if (file.endsWith('.png')) {
    const p = new PNG({ width: 20, height: 20 })
    for (let i = 0; i < 400; i++) p.data.set([10, 200, 30, 255], i * 4)
    writeFileSync(join(dir, file), PNG.sync.write(p))
  } else writeFileSync(join(dir, file), writeWav([new Float32Array(32000).fill(0.5)], 8000))
  writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
  const domain = file.endsWith('.png') ? 'image' : 'audio'
  const r = await run(
    [domain, 'apply', file, '--ops', 'ops.json', '--out', out, '--mode', mode, '--json'],
    { cwd: dir, env },
  )
  const { detail, ...answer } = r.json()
  const refused = detail.failures.map((f: { index: number }) => f.index)
  return { ...answer, out, detail, refused }
}

const fill = { op: 'fill', color: '#ff0000' }
const outside = { op: 'selectRect', x: 200, y: 10, width: 5, height: 5 }
const inside = { op: 'selectRect', x: 0, y: 0, width: 5, height: 5 }

describe('best-effort where ops act on what the ones before them left', () => {
  it('a refused selection stops the batch, so the fill after it does not paint the whole layer', async () => {
    const r = await apply('a.png', [inside, fill, outside, { ...fill, color: '#0000ff' }, inside])
    expect(r.status).toBe('partial')
    expect(r.refused).toEqual([2])
    expect(r.detail.failures[0].op).toBe('selectRect')
    expect(r.detail.batch).toEqual({ total: 5, applied: 2, failed: 1, skipped: 2 })
    expect(r.detail.retry.indexes).toEqual([2, 3, 4])
    expect(r.detail.retry.note).toContain('the ops after it were not run')
    const { data } = PNG.sync.read(readFileSync(r.out))
    expect([data[0], data[2], data.at(-4), data.at(-2)]).toEqual([255, 0, 10, 30])
  })

  it('the ops after a refused cut, which moves every later time, do not run', async () => {
    const r = await apply('a.wav', [
      { op: 'gain', db: -6 },
      { op: 'delete', from: 0, too: 1 },
      { op: 'silence', from: 1, to: 2 },
    ])
    expect(r.refused).toEqual([1])
    expect(r.detail.retry.indexes).toEqual([1, 2])
    const [sound] = readWav(new Uint8Array(readFileSync(r.out))).channels
    expect(sound!.length).toBe(32000)
    expect(sound![12000]).toBeCloseTo(0.25, 1)
  })

  it('a refused first op writes nothing', async () => {
    const r = await apply('a.png', [outside, fill])
    expect([r.status, r.refused]).toEqual(['error', [0]])
    expect(r.suggestion).toContain('the ops before the first rejected one')
    expect(existsSync(r.out)).toBe(false)
  })

  it('strict lists every op at fault', async () => {
    const r = await apply('a.png', [outside, fill, { op: 'fill', color: 'nope' }], 'strict')
    expect([r.status, r.refused]).toEqual(['error', [0, 2]])
    expect(existsSync(r.out)).toBe(false)
  })
})
