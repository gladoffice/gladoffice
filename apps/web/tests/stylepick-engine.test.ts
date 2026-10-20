// SPDX-License-Identifier: Apache-2.0
// The engine adapter (docs/spec/editors.md, Changing design items): stylepick's real engine
// over its static data, read here from the package's full data as the build writes it.
import { describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument } from '@gladoffice/artboard/model'
import { applyItems, DATA_HASH, optionPath } from '@gladoffice/stylepick/engine'
import { optionValues, resolveStyle, restyle } from '../../../packages/stylepick/src/engine/resolve'
import { createEngine, type ReadData } from '../src/stylepick-engine'

/** the files the build writes (tools/engine/build-static.ts), from the full data */
function packageData(): ReadData & { paths: string[] } {
  const paths: string[] = []
  const read = vi.fn(async (path: string) => {
    paths.push(path)
    const [hash, kind, ...rest] = path.replace(/\.json$/, '').split('/')
    if (hash !== DATA_HASH) throw new Error(`${path}: HTTP 404`)
    if (kind === 'style') return resolveStyle(rest[0]!)
    const id = rest[1]!.replace(/~/g, ':')
    const values = optionValues(rest[0] as 'colour', id)
    if (values === undefined) throw new Error(`${path}: HTTP 404`)
    return { id, values }
  })
  return Object.assign(read, { paths })
}

const doc = (): ArtboardDocument =>
  ({
    schema: 3,
    id: 'd',
    kind: 'design',
    name: 'Doc',
    width: 1080,
    height: 1080,
    createdAt: 0,
    updatedAt: 0,
    pages: [
      {
        id: 'p',
        name: 'Page',
        background: '#ffffff',
        elements: [
          {
            id: 't',
            type: 'text',
            role: 'title',
            text: 'Title',
            x: 0,
            y: 0,
            width: 500,
            height: 80,
            rotation: 0,
            opacity: 1,
            fontFamily: 'Inter',
            fontSize: 60,
            color: '#000000',
          },
        ],
      },
    ],
  }) as unknown as ArtboardDocument

describe('the engine adapter', () => {
  it('the editors get the real engine through the adapter', async () => {
    const read = packageData()
    const engine = createEngine(read)
    const style = await engine.resolveStyle('woodcut')
    expect(style).toEqual(resolveStyle('woodcut'))
    const applied = await engine.applyStyle(doc(), style)
    expect(applied.doc).toEqual(restyle(doc(), resolveStyle('woodcut')).doc)
    // each file once
    await engine.resolveStyle('woodcut')
    expect(read.paths.filter((p) => p.includes('/style/woodcut.'))).toHaveLength(1)
    await expect(engine.resolveStyle('no-such-style')).rejects.toThrow(
      'unknown style no-such-style',
    )
  })

  it('tuned items come from their option files', async () => {
    const engine = createEngine(packageData())
    const fonts = resolveStyle('swiss').items.fonts
    const tuned = await engine.resolveStyle('woodcut', { fonts })
    expect(tuned).toEqual(resolveStyle('woodcut', { fonts }))
    await expect(engine.resolveStyle('woodcut', { fonts: 'no-such-pairing' })).rejects.toThrow(
      'unknown fonts option no-such-pairing',
    )
  })

  it('the adapter reads the chosen options and passes the recorded colour as the previous colour and the other recorded items as current', async () => {
    const read = packageData()
    const engine = createEngine(read)
    const swiss = resolveStyle('swiss').items
    const woodcut = resolveStyle('woodcut').items
    const once = await engine.applyItems(doc(), { colour: swiss.colour, fonts: swiss.fonts })
    const value = <T>(item: 'colour' | 'fonts' | 'icons', id: string) =>
      ({ id, values: optionValues(item, id) as T }) as never
    expect(once.doc).toEqual(
      applyItems(doc(), {
        colour: value('colour', swiss.colour),
        fonts: value('fonts', swiss.fonts),
      }).doc,
    )
    expect(once.doc.design?.items).toEqual({ colour: swiss.colour, fonts: swiss.fonts })
    // a colour change: the recorded colour is the previous one, the fonts are current
    const twice = await engine.applyItems(once.doc, { colour: woodcut.colour })
    expect(twice.doc).toEqual(
      applyItems(
        once.doc,
        { colour: value('colour', woodcut.colour) },
        {
          previousColour: optionValues('colour', swiss.colour) as never,
          current: { fonts: optionValues('fonts', swiss.fonts) as never },
        },
      ).doc,
    )
    expect(read.paths).toContain(optionPath('colour', swiss.colour))
    // each file once
    expect(read.paths.filter((p) => p === optionPath('fonts', swiss.fonts))).toHaveLength(1)
  })

  it('an unknown option is an error naming it', async () => {
    const engine = createEngine(packageData())
    await expect(engine.applyItems(doc(), { fonts: 'no-such-pairing' })).rejects.toThrow(
      'unknown fonts option no-such-pairing',
    )
    // a recorded option whose file is gone is only left out
    const recorded = { ...doc(), design: { items: { fonts: 'gone' }, version: 1 } }
    const swiss = resolveStyle('swiss').items
    await expect(engine.applyItems(recorded, { colour: swiss.colour })).resolves.toBeTruthy()
  })
})
