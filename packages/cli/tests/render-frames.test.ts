// SPDX-License-Identifier: Apache-2.0
// Frames over time (docs/spec/video.md, 6): `render --every` (a labelled contact sheet) and
// `render --around` (an action strip) of a .glad video, in one browser session.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { createDocument, createText } from '@gladoffice/artboard/utils/factory'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { defaultRegistry } from '../src/cli'
import { findBrowser } from '../src/formats/diagrams'
import { serializeDesign } from '../src/formats/design'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { readGladFile, run, tempDir } from './helpers'

/** a 320 × 180 video of two scenes, 1 s and 1.5 s, a text in each */
async function video(dir: string): Promise<string> {
  const doc: ArtboardDocument = { ...createDocument({ width: 320, height: 180 }), kind: 'video' }
  const second = structuredClone(doc.pages[0]!)
  second.id = 'p2'
  doc.pages.push(second)
  doc.pages.forEach((page, i) => {
    page.advanceAfter = i ? 1500 : 1000
    page.background = '#ffffff'
    page.elements = [
      Object.assign(
        createText({ id: `t${i}`, x: 20, y: 20, width: 280, height: 100, text: 'Hi' }),
        {
          color: '#000000',
        },
      ),
    ]
  })
  const file = join(dir, 'clip.glad')
  writeFileSync(file, await serializeDesign(doc))
  return file
}

const size = (path: string) => {
  const png = PNG.sync.read(readFileSync(path))
  return { width: png.width, height: png.height }
}

describe.skipIf(!findBrowser())('render frames over time', () => {
  it('render --every draws the video at each step and a labelled contact sheet', async () => {
    const dir = tempDir()
    const file = await video(dir)
    const out = join(dir, 'every')
    const r = await run(['render', file, '--out', out, '--every', '500', '--tile', '160', '--json'])
    expect(r.code, r.stdout).toBe(0)
    const { files, grid } = r.json().detail
    expect(files.map((f: { time: number; page: number }) => [f.page, f.time])).toEqual([
      [0, 0],
      [0, 500],
      [1, 0],
      [1, 500],
      [1, 1000],
    ])
    expect(files[2].path).toBe(join(out, 'clip-t1000.png'))
    expect(grid.path).toBe(join(out, 'clip-every.png'))
    expect(grid.tiles).toHaveLength(5)
    expect(size(grid.path)).toEqual({ width: grid.width, height: grid.height })
    // the label: dark digits on a white box at the tile's bottom left, on the white page
    const sheet = PNG.sync.read(readFileSync(grid.path))
    const tile = grid.tiles[1]
    let ink = 0
    for (let y = tile.y + tile.h - 20; y < tile.y + tile.h; y++)
      for (let x = tile.x; x < tile.x + 60; x++)
        if (sheet.data[(y * sheet.width + x) * 4]! < 128) ink++
    expect(ink).toBeGreaterThan(10)
  }, 180_000)

  it('render --around draws an action strip around a moment', async () => {
    const dir = tempDir()
    const file = await video(dir)
    const out = join(dir, 'strip')
    const r = await run([
      'render',
      file,
      '--out',
      out,
      '--around',
      '1100',
      '--step',
      '100',
      '--span',
      '400',
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    const { files, grid } = r.json().detail
    // 900 to 1300 ms on the video's clock: the end of scene 1, then scene 2 from its start
    expect(files.map((f: { time: number; page: number }) => [f.page, f.time])).toEqual([
      [0, 900],
      [1, 0],
      [1, 100],
      [1, 200],
      [1, 300],
    ])
    expect(grid.path).toBe(join(out, 'clip-strip.png'))
    expect(grid).toMatchObject({ cols: 5, rows: 1 })
  }, 180_000)

  it('render --every refuses more than 240 frames and a design that is not a video without --page', async () => {
    const dir = tempDir()
    const file = await video(dir)
    const many = await run(['render', file, '--out', dir, '--every', '1', '--json'])
    // too many frames is a resource limit (exit 2)
    expect(many.code).toBe(2)
    expect(many.json().message).toContain('2500 frames')
    const both = await run([
      'render',
      file,
      '--out',
      dir,
      '--every',
      '500',
      '--time',
      '0',
      '--json',
    ])
    expect(both.code).toBe(1)
    const doc = (await readGladFile(file)) as ArtboardDocument
    const design = join(dir, 'design.glad')
    writeFileSync(design, await serializeDesign({ ...doc, kind: 'design' }))
    const refused = await run(['render', design, '--out', dir, '--every', '500', '--json'])
    expect(refused.code).toBe(1)
    expect(refused.json().message).toContain('--page')
  }, 60_000)

  it('the MCP render takes every and attaches only the sheet', async () => {
    const dir = tempDir()
    const file = await video(dir)
    const ctx = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'frames', version: '0' })
    await client.connect(b)
    try {
      const r = await client.callTool({
        name: 'render',
        arguments: { file, out: join(dir, 'mcp'), every: 1000 },
      })
      expect(r.isError).not.toBe(true)
      const content = r.content as { type: string }[]
      expect(content.filter((c) => c.type === 'image')).toHaveLength(1)
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  }, 180_000)
})
