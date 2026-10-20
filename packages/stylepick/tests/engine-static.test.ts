// SPDX-License-Identifier: Apache-2.0
// The engine entry carries code, not data: styles and options are static files the app fetches
// (docs/spec/stylepick.md 5.8.11).
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { applyStyle, composeStyle, DATA_HASH, optionPath, stylePath } from '../src/engine'
import { resolveStyle, optionValues } from '../src/engine/resolve'
import { staticFiles, dataHash } from '../tools/engine/build-static'
import { ITEMS } from '../src/items/types'
import type { ArtboardDocument } from '@gladoffice/artboard/model'

const files = staticFiles()

describe('static style data', () => {
  it('composes from the files exactly what the full data resolves', () => {
    for (const id of ['ukiyo-e', 'bauhaus', 'ascii', 'photo-editorial']) {
      const base = JSON.parse(files.get(stylePath(id))!)
      expect(base).toEqual(resolveStyle(id))
      const fonts = JSON.parse(files.get(optionPath('fonts', 'fraunces-dm-sans'))!)
      const colour = JSON.parse(files.get(optionPath('colour', 'from-style:ascii'))!)
      expect(composeStyle(base, { fonts, colour })).toEqual(
        resolveStyle(id, { fonts: 'fraunces-dm-sans', colour: 'from-style:ascii' }),
      )
    }
  })

  it('has a file for every style and every option, under the data hash', () => {
    expect(DATA_HASH).toBe(dataHash(files))
    const options = [...files.keys()].filter((p) => p.includes('/option/'))
    for (const item of ITEMS) expect(options.some((p) => p.includes(`/option/${item}/`))).toBe(true)
    expect([...files.keys()].every((p) => p.startsWith(`${DATA_HASH}/`))).toBe(true)
    expect(optionPath('colour', 'from-style:ascii')).toBe(
      `${DATA_HASH}/option/colour/from-style~ascii.json`,
    )
  })

  it('keeps the picker entry small', async () => {
    const out = await build({
      entryPoints: [join(import.meta.dirname, '../src/picker/index.ts')],
      bundle: true,
      minify: true,
      write: false,
      format: 'esm',
      platform: 'neutral',
      mainFields: ['module', 'main'],
      conditions: ['import'],
      logLevel: 'silent',
    })
    expect(gzipSync(out.outputFiles[0]!.contents).length).toBeLessThanOrEqual(20 * 1024)
  })

  it('keeps the engine entry small', async () => {
    const out = await build({
      entryPoints: [join(import.meta.dirname, '../src/engine/index.ts')],
      bundle: true,
      minify: true,
      write: false,
      format: 'esm',
      platform: 'neutral',
      mainFields: ['module', 'main'],
      conditions: ['import'],
      logLevel: 'silent',
    })
    expect(gzipSync(out.outputFiles[0]!.contents).length).toBeLessThanOrEqual(40 * 1024)
  })
})

describe('the previous colour comes from the caller', () => {
  it('without it, rule 1 is skipped (luminance decides)', () => {
    const bauhaus = resolveStyle('bauhaus')
    // a palette whose light set has a dark ground: only the previous option tells it is light
    const base = resolveStyle('ascii')
    const darkLight = {
      ...base.values.colour,
      light: { ...base.values.colour.light, ground: '#315A31' },
    }
    const odd = { ...base, values: { ...base.values, colour: darkLight } }
    const doc = {
      schema: 3,
      id: 'd',
      name: 'd',
      width: 1000,
      height: 600,
      pages: [{ id: 'p', background: '#ffffff', elements: [] }],
      createdAt: 0,
      updatedAt: 0,
    } as ArtboardDocument
    const once = applyStyle(doc, odd).doc
    const known = applyStyle(once, bauhaus, { previousColour: darkLight })
    expect(known.doc.pages[0]!.background).toBe(applyStyle(doc, bauhaus).doc.pages[0]!.background)
    expect(applyStyle(once, bauhaus).doc.pages[0]!.background).toBe(
      bauhaus.values.colour.dark.ground.toLowerCase(),
    )
  })
})
