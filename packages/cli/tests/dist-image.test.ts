// SPDX-License-Identifier: Apache-2.0
// The image editor's ops in the built package (bin/gladoffice → dist/): its adjustments and
// filters are found with Vite's eager import.meta.glob, which build.mjs expands into static
// imports (docs/spec/image-editor.md, AI → CLI and MCP).
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { beforeAll, describe, expect, it } from 'vitest'
import { imageOps } from '@gladoffice/image-editor/agent'
import { tempDir } from './helpers'

const here = resolve(__dirname, '..')
const bin = join(here, 'bin', 'gladoffice')

describe('the built package', () => {
  beforeAll(() => {
    // bin/gladoffice builds dist/ in a checkout when it is missing or stale
    const built = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' })
    expect(built.status, built.stderr).toBe(0)
  })

  it('the bundled CLI keeps the adjust and filter ops', () => {
    const wanted = imageOps()
      // Blur Background, a filter in the menu, is in the picture group: it needs the cut-out model
      .filter((def) => ['adjust', 'filter'].includes(def.group) || def.op === 'blurBackground')
      .map((def) => def.op)
    expect(wanted.length).toBeGreaterThanOrEqual(15)
    // the image guide the bundle lists (the MCP schema names no op)
    const guide = spawnSync(process.execPath, [bin, 'guide', 'image', '--json'], {
      encoding: 'utf8',
    })
    expect(guide.status, guide.stderr).toBe(0)
    const ops = (JSON.parse(guide.stdout).detail.ops as { op: string }[]).map((o) => o.op)
    for (const op of wanted) expect(ops, op).toContain(op)
    // and they run: a levels and a blur on a PNG through the built chunks
    const dir = tempDir()
    const p = new PNG({ width: 4, height: 4 })
    p.data.fill(255)
    writeFileSync(join(dir, 'white.png'), PNG.sync.write(p))
    writeFileSync(
      join(dir, 'ops.json'),
      JSON.stringify([
        { op: 'levels', channels: [{ high: 128 }] },
        { op: 'gaussianBlur', radius: 1 },
      ]),
    )
    const r = spawnSync(
      process.execPath,
      [bin, 'image', 'apply', 'white.png', '--ops', 'ops.json', '--json'],
      {
        cwd: dir,
        encoding: 'utf8',
      },
    )
    expect(r.status, r.stdout + r.stderr).toBe(0)
    expect([...PNG.sync.read(readFileSync(join(dir, 'white.png'))).data.subarray(0, 4)]).toEqual([
      128, 128, 128, 255,
    ])
  }, 120_000)
})
