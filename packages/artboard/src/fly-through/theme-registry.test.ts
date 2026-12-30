// SPDX-License-Identifier: Apache-2.0
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { themesData } from './site/export'
import { STRIP_THEMES } from './strip/themes'
import { ROAD_THEMES } from './road/themes'
import { roadThemes, stripThemes, useThemes } from './theme-registry'
import type { FlyThrough } from '../types-fly-through'

describe('exported fly-through runtimes embed only the theme the deck uses (fly-through.md, 5)', () => {
  it("the data carries the deck's one strip or road theme under the id it asks by", () => {
    const [, second] = STRIP_THEMES
    const strip = themesData({ kind: 'strip', theme: second!.id } as FlyThrough)
    expect(strip).toEqual({ themes: { strip: second } })
    // an unknown id draws the first theme, carried under that id
    expect(themesData({ kind: 'strip', theme: 'gone' } as FlyThrough).themes!.strip).toEqual({
      ...STRIP_THEMES[0],
      id: 'gone',
    })
    const road = ROAD_THEMES.at(-1)!
    expect(themesData({ kind: 'road', theme: road.id } as FlyThrough)).toEqual({
      themes: { road },
    })
    // a space draws a road theme's landscape only when its environment names one
    expect(
      themesData({ kind: 'space', environment: { theme: road.id } } as FlyThrough).themes,
    ).toEqual({ road })
    expect(themesData({ kind: 'space' } as FlyThrough)).toEqual({})
    expect(themesData({ kind: 'canvas' } as FlyThrough)).toEqual({})
  })

  it("the drawing code reads the editor's themes, and a runtime's from its data", () => {
    // the editor: every theme, an unknown id the first
    expect(stripThemes.of(STRIP_THEMES[1]!.id)).toBe(STRIP_THEMES[1])
    expect(stripThemes.of('gone')).toBe(STRIP_THEMES[0])
    expect(roadThemes.of(ROAD_THEMES[1]!.id)).toBe(ROAD_THEMES[1])
    // a runtime's data adds its theme under the id the deck asks by
    const own = { ...STRIP_THEMES[2]!, id: 'own' }
    useThemes({ strip: own })
    expect(stripThemes.of('own')).toBe(own)
  })

  it('a bundle keeps the lists that fill the registry, and a runtime carries none', async () => {
    const bundle = async (contents: string) => {
      const { outputFiles } = await build({
        stdin: { contents, resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
        bundle: true,
        format: 'esm',
        write: false,
        logLevel: 'silent',
      })
      return outputFiles[0]!.text
    }
    const last = [STRIP_THEMES.at(-1)!.id, ROAD_THEMES.at(-1)!.id].map((id) => `"${id}"`)
    // package.json's sideEffects names them: only for their effect, they would be left out
    const lists = await bundle("import './strip/themes'\nimport './road/themes'")
    for (const id of last) expect(lists).toContain(id)
    const runtimes = await bundle("import './site/strip'\nimport './site/road'")
    for (const id of last) expect(runtimes).not.toContain(id)
  })
})
