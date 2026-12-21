// SPDX-License-Identifier: Apache-2.0
// The engine adapter (docs/spec/editors.md, Changing design items): stylepick's real engine
// over its static data, read here from the package's full data as the build writes it.
import { describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument } from '@gladoffice/artboard/model'
import { applyItems, DATA_HASH, optionPath } from '@gladoffice/stylepick/engine'
import { optionValues, resolveStyle } from '@gladoffice/stylepick/engine/resolve'
import { createEngine } from '../src/stylepick-engine'
import type { ReadData } from '../src/stylepick-data'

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
    schema: 6,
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

  it('the design service hands the editor a scheme from the engine', async () => {
    const engine = createEngine(packageData())
    // no colour option: worked out from the document's own colours
    const own = await engine.scheme!(doc())
    expect(own.light.ground).toBe('#ffffff')
    expect(own.light.text).toBe('#000000')
    expect(own.dark.ground).not.toBe('#ffffff')
    // a recorded colour option: its two sets
    const colour = resolveStyle('swiss').items.colour
    const { doc: styled } = await engine.applyItems(doc(), { colour })
    const values = optionValues('colour', colour) as {
      light: { text: string }
      dark: { text: string }
    }
    const scheme = await engine.scheme!({ ...styled, colorScheme: undefined })
    expect(scheme.light.text).toBe(values.light.text.toLowerCase())
    expect(scheme.dark.text).toBe(values.dark.text.toLowerCase())
    expect(styled.colorScheme).toEqual(scheme)
  })
})

describe('start blank in a style (editors.md, Start blank in a style)', () => {
  it("a blank in a style reads the style's bucket and its options, and an unknown style is an error naming it", async () => {
    // the build's own style buckets and option files (tools/engine/build-static.ts), made for the
    // paths the adapter asks for; the whole static set and its hash are checked in stylepick's
    // engine-static test, and building all of it here took over a minute
    const { optionFile, styleBuckets } =
      await import('../../../packages/stylepick/tools/engine/build-static')
    const buckets = styleBuckets()
    const read: ReadData = async (path) => {
      const [hash, kind, item, name] = path.replace(/\.json$/, '').split('/')
      const id = name?.replace(/~/g, ':') ?? ''
      let file: string | undefined
      if (hash === DATA_HASH && kind === 'option') {
        if (optionValues(item as 'colour', id) !== undefined)
          file = optionFile(item as 'colour', id)
      } else if (hash === DATA_HASH) file = buckets.get(path.slice(path.indexOf('/') + 1))
      if (!file) throw new Error(`${path}: HTTP 404`)
      return JSON.parse(file)
    }
    const engine = createEngine(read)
    const style = resolveStyle('ukiyo-e')
    const { doc: dressed } = await engine.styleBlank!(doc(), 'ukiyo-e')
    expect(dressed.design?.items.colour).toBe(style.items.colour)
    expect(dressed.design?.items.fonts).toBe(style.items.fonts)
    const els = dressed.pages[0]!.elements
    expect(els.some((el) => el.deco === 'texture')).toBe(true)
    expect(els.some((el) => el.deco === 'ornament')).toBe(true)
    await expect(engine.styleBlank!(doc(), 'no-such-style')).rejects.toThrow(
      'unknown style no-such-style',
    )
  }, 60_000)
})
