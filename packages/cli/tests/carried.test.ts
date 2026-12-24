// SPDX-License-Identifier: Apache-2.0
// Best-effort: an op that takes its selection, layer, track or clipboard from a refused op
// does not run (docs/spec/agent-editors.md, Op batches).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { readWav, writeWav } from '@gladoffice/audio-core/wav'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }

async function apply(
  domain: 'image' | 'audio',
  file: string,
  ops: unknown[],
  mode = 'best-effort',
) {
  const dir = tempDir()
  const out = join(dir, `out.${file.split('.').at(-1)}`)
  if (domain === 'image') {
    const p = new PNG({ width: 20, height: 20 })
    for (let i = 0; i < 400; i++) p.data.set([10, 200, 30, 255], i * 4)
    writeFileSync(join(dir, file), PNG.sync.write(p))
  } else writeFileSync(join(dir, file), writeWav([new Float32Array(32000).fill(0.5)], 8000))
  writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
  const r = await run(
    [domain, 'apply', file, '--ops', 'ops.json', '--out', out, '--mode', mode, '--json'],
    { cwd: dir, env },
  )
  const detail = r.json().detail
  const refused = (detail.failures ?? []).map((f: { index: number }) => f.index)
  return { code: r.code, out, detail, refused }
}

const red = (path: string) => {
  const { data } = PNG.sync.read(readFileSync(path))
  return Array.from({ length: 400 }, (_, i) => data[i * 4]).filter((r) => r === 255).length
}

const fill = { op: 'fill', color: '#ff0000' }
const outside = { op: 'selectRect', x: 200, y: 10, width: 5, height: 5 }
const inside = { op: 'selectRect', x: 0, y: 0, width: 5, height: 5 }

describe('an op after a refused one it depends on', () => {
  it('a fill after a refused selection does not paint the whole layer', async () => {
    const r = await apply('image', 'a.png', [{ op: 'flip', direction: 'vertical' }, outside, fill])
    expect(r.refused).toEqual([1, 2])
    expect(r.detail.failures[1]).toMatchObject({ op: 'fill', code: 'op_rejected' })
    expect(r.detail.failures[1].message).toContain('op 1 (selectRect)')
    expect(r.detail.retry.indexes).toEqual([1, 2])
    expect(red(r.out)).toBe(0)
  })

  it('a selection of its own puts the rest of the batch right again', async () => {
    const r = await apply('image', 'a.png', [outside, { op: 'feather', radius: 1 }, inside, fill])
    expect(r.refused).toEqual([0, 1])
    expect(red(r.out)).toBe(25)
  })

  it('a misspelt op may have been the selection', async () => {
    const r = await apply('image', 'a.png', [
      { op: 'addLayer' },
      { op: 'selectBox', x: 0, y: 0, width: 5, height: 5 },
      { ...fill, layer: 0 },
      { op: 'fil', color: '#ff0000' },
    ])
    expect(r.refused).toEqual([1, 2, 3])
  })

  it('an op without a layer does not fall on the layer below a refused new one', async () => {
    const bad = { op: 'addLayer', fill: 'nope' }
    const r = await apply('image', 'a.png', [bad, fill, { op: 'fill', color: '#ff0000', layer: 0 }])
    expect(r.refused).toEqual([0, 1])
    expect(red(r.out)).toBe(400)
  })

  it('a refused op that carries nothing stops no other', async () => {
    const r = await apply('image', 'a.png', [{ op: 'fill', color: 'nope' }, inside, fill])
    expect(r.refused).toEqual([0])
    expect(red(r.out)).toBe(25)
  })

  it('strict lists only the ops at fault', async () => {
    const r = await apply('image', 'a.png', [outside, fill], 'strict')
    expect(r.refused).toEqual([0])
    expect(r.code).toBe(1)
  })

  it('a delete after a refused select keeps the sound', async () => {
    const r = await apply('audio', 'a.wav', [
      { op: 'gain', db: -6 },
      { op: 'select', from: 100, to: 110 },
      { op: 'delete' },
      { op: 'select', from: 0, to: 1 },
      { op: 'silence' },
    ])
    expect(r.refused).toEqual([1, 2])
    const [sound] = readWav(new Uint8Array(readFileSync(r.out))).channels
    expect(sound!.length).toBe(32000)
    expect([sound![4000], sound![20000] !== 0]).toEqual([0, true])
  })

  it('a paste after a refused copy does not paste the copy before it', async () => {
    const r = await apply('audio', 'a.wav', [
      { op: 'copy', from: 0, to: 1 },
      { op: 'copy', from: 100, to: 110 },
      { op: 'paste', at: 2 },
      { op: 'gain', db: -6 },
    ])
    expect(r.refused).toEqual([1, 2])
  })

  it('an effect after a refused addTrack does not fall on the first track', async () => {
    const r = await apply('audio', 'a.wav', [
      { op: 'addTrack', file: 'missing.wav' },
      { op: 'reverse' },
      { op: 'gain', db: -6, track: 't1', from: 0, to: 1 },
    ])
    expect(r.refused).toEqual([0, 1])
  })
})
