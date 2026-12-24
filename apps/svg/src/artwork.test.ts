// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { artworkClock, lottieToSvg } from './artwork'
import { exportLottie } from './io/lottie-export'
import { exportStaticSvg } from './io/svg-export'
import { GLADOFFICE_SVG_NAMESPACE, serializeSvgFile } from './io/svg-file'
import { createDefaultProject } from './model/factories'
import type { Project } from './model/types'

function animated(): Project {
  const project = createDefaultProject()
  return {
    ...project,
    duration: 1000,
    tracks: [
      {
        id: 'fade',
        nodeId: project.rootIds[0]!,
        property: 'opacity',
        keyframes: [
          { id: 'a', time: 0, value: 1, easing: { kind: 'linear' } },
          { id: 'b', time: 1000, value: 0, easing: { kind: 'linear' } },
        ],
      },
    ],
  }
}

describe('artwork entry', () => {
  it('artworkClock samples an SVG editor file at a time and loops', () => {
    const project = animated()
    const clock = artworkClock(serializeSvgFile(project))
    expect(clock).not.toBeNull()
    expect(clock!.duration).toBe(1000)
    expect(clock!.loop).toBe(true)
    expect(clock!.frameAt(250)).toBe(exportStaticSvg(project, 250))
    expect(clock!.frameAt(250)).not.toBe(clock!.frameAt(750))
    expect(clock!.frameAt(1250)).toBe(clock!.frameAt(250))
    expect(clock!.frameAt(3000)).toBe(clock!.frameAt(0))
    // A frame is a still: no model, no CSS animation.
    expect(clock!.frameAt(250)).not.toContain(GLADOFFICE_SVG_NAMESPACE)
    expect(clock!.frameAt(250)).not.toContain('@keyframes')
  })

  it('artworkClock holds the last frame of a drawing that plays once', () => {
    const project = { ...animated(), loop: false }
    const clock = artworkClock(serializeSvgFile(project))!
    expect(clock.loop).toBe(false)
    expect(clock.frameAt(250)).toBe(exportStaticSvg(project, 250))
    expect(clock.frameAt(1250)).toBe(exportStaticSvg(project, 1000))
    expect(clock.frameAt(3000)).toBe(clock.frameAt(1000))
  })

  it("frames have the artboard's px, whatever size the file has", () => {
    const project = animated()
    const { width, height } = project
    const rootAttributes = { width: '100%', height: '50mm', viewBox: `0 0 ${width} ${height}` }
    const file = serializeSvgFile({
      ...project,
      preserved: { rootAttributes, head: [], defs: '' },
    })
    expect(file).toContain('width="100%" height="50mm"')
    const frame = artworkClock(file)!.frameAt(250)
    expect(frame).toContain(` width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"`)
    expect(frame).toBe(exportStaticSvg(project, 250))
  })

  it("artworkClock is null for an svg without the editor's metadata", () => {
    expect(
      artworkClock(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
      ),
    ).toBeNull()
    expect(artworkClock('not an svg')).toBeNull()
    // Changed outside the editor: the metadata is stale, so there is no clock.
    const edited = serializeSvgFile(animated()).replace('</svg>', '<circle r="3"/></svg>')
    expect(artworkClock(edited)).toBeNull()
  })

  it('a placed drawing from a newer major uses its SVG markup', () => {
    const svg = serializeSvgFile(animated()).replace('"schema": 1', '"schema": 2')
    expect(artworkClock(svg)).toBeNull()
  })

  it('lottieToSvg turns a Lottie file into an animated SVG editor file', () => {
    const lottie = exportLottie(animated()).lottie
    const result = lottieToSvg(JSON.parse(JSON.stringify(lottie)))
    expect(result.warnings).toEqual([])
    expect(result.svg).toContain(GLADOFFICE_SVG_NAMESPACE)
    expect(result.svg).toContain('@keyframes')
    const clock = artworkClock(result.svg)
    expect(clock?.duration).toBe(1000)
    expect(clock!.frameAt(100)).not.toBe(clock!.frameAt(900))
    expect(() => lottieToSvg({ v: '5.7.0' })).toThrow()
  })

  it('the artwork entry imports neither Svelte nor the artboard', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const seen = new Set<string>()
    const bare = new Set<string>()
    const pending = [resolve(here, 'artwork.ts')]
    const specifiers =
      /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(?\s*['"]([^'"]+)['"]/g
    while (pending.length > 0) {
      const file = pending.pop()!
      if (seen.has(file)) continue
      seen.add(file)
      for (const match of readFileSync(file, 'utf8').matchAll(specifiers)) {
        const specifier = match[1] ?? match[2]!
        if (!specifier.startsWith('.')) {
          bare.add(specifier)
          continue
        }
        const target = resolve(dirname(file), specifier)
        const candidates = [target, `${target}.ts`, resolve(target, 'index.ts')]
        const found = candidates.find(
          (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
        )
        if (!found) throw new Error(`cannot resolve ${specifier} from ${file}`)
        pending.push(found)
      }
    }
    const files = [...seen]
    expect(files.length).toBeGreaterThan(1)
    expect(files.filter((file) => /\.svelte(\.[jt]s)?$/.test(file))).toEqual([])
    expect(
      // the suite's colour parser imports nothing and is allowed (@gladoffice/ui/color), as are
      // the standard rigs
      [...bare].filter(
        (name) =>
          /^svelte(\/|$)|^@gladoffice\/(artboard|ui)(\/|$)/.test(name) &&
          name !== '@gladoffice/ui/color' &&
          // the standard rigs and their posing maths: data and plain functions, no imports
          // (packages/artboard/src/rig; the fly-through poses its hero with them)
          !/^@gladoffice\/artboard\/rig(\/library)?$/.test(name),
      ),
    ).toEqual([])
  })
})
