// SPDX-License-Identifier: Apache-2.0
// The website runtimes of the CLI's HTML export (docs/spec/fly-through.md, 5; conversions.md,
// Headless exports): `convert --to html` of a deck with a fly-through writes
// `js/fly-through-<kind>.js` as the same self-contained script the app's export writes, not the
// export page's own 62 bytes. Skipped where there is no browser.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Script } from 'node:vm'
import { strFromU8, unzipSync } from 'fflate'
import { JSDOM } from 'jsdom'
import { beforeAll, describe, expect, it } from 'vitest'
import { createDocument, createPage, createText } from '@gladoffice/artboard/utils/factory'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { serializeDesign } from '../src/formats/design'
import { findBrowser } from '../src/formats/diagrams'
import { run, tempDir } from './helpers'

type FlyThrough = NonNullable<ArtboardDocument['flyThrough']>

/** a GLB with an empty scene (a JSON chunk only): the model kind needs a model to export */
function emptyGlb(): string {
  const json = Buffer.from('{"asset":{"version":"2.0"}}   ')
  const glb = Buffer.alloc(20 + json.length)
  glb.writeUInt32LE(0x46546c67, 0)
  glb.writeUInt32LE(2, 4)
  glb.writeUInt32LE(glb.length, 8)
  glb.writeUInt32LE(json.length, 12)
  glb.writeUInt32LE(0x4e4f534a, 16)
  json.copy(glb, 20)
  return `data:model/gltf-binary;base64,${glb.toString('base64')}`
}

/** each runtime file with the fly-through that makes the export write it (needs.ts) */
const RUNTIMES: [name: string, flyThrough: FlyThrough][] = [
  ['strip', { kind: 'strip', theme: 'meadow' }],
  ['road', { kind: 'road', theme: 'neon' }],
  ['model', { kind: 'model', src: emptyGlb(), bounds: { center: [0, 0, 0], radius: 1 } }],
  ['space', { kind: 'space' }],
  ['space-3d', { kind: 'space', environment: { sky: 'space', stars: 0.6 } }],
  ['canvas', { kind: 'canvas', depth: { tilt: 10 } }],
  ['fixed', { kind: 'fixed', backdrop: '#0b1020' }],
  // a road with a sky layer also writes the background layers' code (12.6)
  ['layers', { kind: 'road', theme: 'neon', layers: [{ colors: ['#102040', '#304070'] }] }],
]

const dir = tempDir()
const deck = (flyThrough: FlyThrough): ArtboardDocument => {
  const doc: ArtboardDocument = { ...createDocument({ width: 1280, height: 720 }), kind: 'deck' }
  doc.pages = [0, 1].map((i) => ({
    ...createPage(),
    elements: [createText({ text: `Slide ${i + 1}` })],
  }))
  doc.flyThrough = flyThrough
  return doc
}

/** the deck exported to HTML as a folder: its files by path */
async function exported(name: string, flyThrough: FlyThrough): Promise<Record<string, Uint8Array>> {
  const file = join(dir, `${name}.glad`)
  writeFileSync(file, await serializeDesign(deck(flyThrough)))
  const out = join(dir, `${name}.zip`)
  const r = await run(
    ['convert', file, '--to', 'html', '--html-format', 'folder', '--out', out, '--json'],
    { cwd: dir },
  )
  expect(r.code, r.stdout).toBe(0)
  return unzipSync(new Uint8Array(readFileSync(out)))
}

describe.skipIf(!findBrowser())('the fly-through runtimes of the CLI export', () => {
  const files: Record<string, Record<string, Uint8Array>> = {}
  beforeAll(async () => {
    for (const [name, flyThrough] of RUNTIMES) files[name] = await exported(name, flyThrough)
  }, 600_000)

  it("convert glad→html writes each fly-through kind's runtime as the real script, not the export page", () => {
    for (const [name] of RUNTIMES) {
      const path = `js/fly-through-${name}.js`
      const bytes = files[name]![path]
      expect(bytes, `${name}: ${path}`).toBeDefined()
      const text = strFromU8(bytes!)
      expect(text.slice(0, 20), name).not.toMatch(/<(!doctype|html)/i)
      // the smallest runtime (the layers') is 15 KB; the page the browser answered is 62 bytes
      expect(bytes!.length, name).toBeGreaterThan(10_000)
      // it is a script that parses
      expect(() => new Script(text, { filename: path }), name).not.toThrow()
      // three.js only where a 3D scene draws (fly-through.md, 5)
      const withThree = /WebGLRenderer/.test(text)
      expect(withThree, name).toBe(name === 'model' || name === 'space-3d')
    }
  })

  it("convert glad→html writes an interactive 3D model's viewer as the real script", async () => {
    // the 3D viewer of a website folder is made as the runtimes are (scene3d-embed.md)
    const file = join(dir, 'model-site.glad')
    const created = await run(
      ['design', 'create', '--kind', 'site', '--blank', '1440x900', '--out', file, '--json'],
      { cwd: dir },
    )
    expect(created.code, created.stdout).toBe(0)
    const ops = join(dir, 'model-site-ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'addModel3d', page: 0, src: emptyGlb(), id: 'm1' },
        { op: 'setModel3dInteractive', id: 'm1', interactive: true },
      ]),
    )
    const applied = await run(['design', 'apply', file, '--ops', ops, '--json'], { cwd: dir })
    expect(applied.code, applied.stdout).toBe(0)
    const out = join(dir, 'model-site.zip')
    const r = await run(['convert', file, '--to', 'html', '--out', out, '--json'], { cwd: dir })
    expect(r.code, r.stdout).toBe(0)
    const viewer = strFromU8(unzipSync(new Uint8Array(readFileSync(out)))['js/model-viewer.js']!)
    expect(viewer.slice(0, 20)).not.toMatch(/<(!doctype|html)/i)
    expect(viewer.length).toBeGreaterThan(100_000)
    expect(() => new Script(viewer)).not.toThrow()
  })

  it('an exported deck starts its runtime: the stage turns live', () => {
    const entries = files.strip!
    // runScripts lets the test run the file by hand; the CLI's jsdom typing leaves it out
    const options = { runScripts: 'outside-only', pretendToBeVisual: true }
    const dom = new JSDOM(
      strFromU8(entries['index.html']!),
      options as ConstructorParameters<typeof JSDOM>[1],
    )
    const stage = dom.window.document.querySelector('.artboard-stage')!
    expect(stage.classList.contains('gladoffice-fly-through-live')).toBe(false)
    dom.window.eval(strFromU8(entries['js/fly-through-strip.js']!))
    expect(stage.classList.contains('gladoffice-fly-through-live')).toBe(true)
  })
})
