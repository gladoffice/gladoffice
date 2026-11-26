// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { artworkToDotLottie, dotLottieAnimation, dotLottieId, toDotLottie } from './dotlottie'
import { exportLottie } from './io/lottie-export'
import { serializeSvgFile } from './io/svg-file'
import { createDefaultProject } from './model/factories'
import type { Project } from './model/types'

function animated(): Project {
  const project = { ...createDefaultProject(), name: 'Logo spin' }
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

function json(bytes: Uint8Array | undefined): unknown {
  expect(bytes).toBeDefined()
  return JSON.parse(strFromU8(bytes!))
}

describe('dotLottie', () => {
  it('a dotLottie file holds the manifest, the animation and its images', () => {
    const lottie = exportLottie(animated()).lottie
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const files = unzipSync(
      toDotLottie([{ id: 'logo', json: lottie }], [{ path: 'img_0.png', bytes: png }]),
    )
    expect(Object.keys(files).sort()).toEqual([
      'animations/logo.json',
      'images/img_0.png',
      'manifest.json',
    ])
    expect(json(files['manifest.json'])).toEqual({
      version: '1',
      generator: 'GladOffice',
      animations: [{ id: 'logo' }],
    })
    expect(files['images/img_0.png']).toEqual(png)
  })

  it('toDotLottie round-trips the Lottie JSON', () => {
    const one = exportLottie(animated()).lottie
    const two = { ...one, nm: 'second' }
    const bytes = toDotLottie([
      { id: 'one', json: one },
      { id: 'two', json: two },
    ])
    const files = unzipSync(bytes)
    expect(json(files['animations/one.json'])).toEqual(one)
    expect(json(files['animations/two.json'])).toEqual(two)
    expect(json(files['manifest.json'])).toMatchObject({
      animations: [{ id: 'one' }, { id: 'two' }],
    })
    // read back: the manifest's first animation
    expect(dotLottieAnimation(bytes)).toEqual(one)
    expect(() => toDotLottie([])).toThrow()
    expect(() => toDotLottie([{ id: '../x', json: one }])).toThrow()
  })

  it('dotLottieAnimation reads a version 2 container and rejects other files', () => {
    const lottie = exportLottie(animated()).lottie
    const v2 = zipSync({
      'manifest.json': strToU8(JSON.stringify({ version: '2', animations: [{ id: 'b' }] })),
      'a/a.json': strToU8(JSON.stringify({ ...lottie, nm: 'a' })),
      'a/b.json': strToU8(JSON.stringify({ ...lottie, nm: 'b' })),
    })
    expect(dotLottieAnimation(v2)).toMatchObject({ nm: 'b' })
    // no manifest: the first animation file
    const bare = zipSync({ 'animations/x.json': strToU8(JSON.stringify(lottie)) })
    expect(dotLottieAnimation(bare)).toEqual(lottie)
    expect(() => dotLottieAnimation(zipSync({ 'readme.txt': strToU8('hi') }))).toThrow()
    expect(() => dotLottieAnimation(strToU8('{"v":"5.7.0"}'))).toThrow()
  })

  it("a dotLottie's image files are read into the animation", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const animation = {
      v: '5.7.4',
      assets: [
        { id: 'one', u: '/images/', p: 'one.png' },
        { id: 'two', u: 'https://example.com/', p: 'two.jpg' },
      ],
    }
    for (const folder of ['images/', 'i/']) {
      const zip = zipSync({
        'manifest.json': strToU8('{"animations":[{"id":"a"}]}'),
        'animations/a.json': strToU8(JSON.stringify(animation)),
        [`${folder}one.png`]: png,
      })
      const assets = dotLottieAnimation(zip).assets as Array<Record<string, unknown>>
      expect(assets[0]).toEqual({ id: 'one', u: '', p: 'data:image/png;base64,iVBORw==', e: 1 })
      // a picture the container does not hold stays as it is; the importer leaves it out
      expect(assets[1]).toEqual(animation.assets[1])
    }
  })

  it('the dotLottie manifest says whether the animation loops', () => {
    const lottie = exportLottie(animated()).lottie
    const manifest = (bytes: Uint8Array | null) => json(unzipSync(bytes!)['manifest.json'])
    expect(manifest(toDotLottie([{ id: 'a', json: lottie, loop: false }]))).toMatchObject({
      animations: [{ id: 'a', loop: false }],
    })
    expect(manifest(artworkToDotLottie(serializeSvgFile(animated())))).toMatchObject({
      animations: [{ id: 'Logo-spin', loop: true }],
    })
    expect(
      manifest(artworkToDotLottie(serializeSvgFile({ ...animated(), loop: false }))),
    ).toMatchObject({ animations: [{ id: 'Logo-spin', loop: false }] })
  })

  it('the id is the name in letters, digits, - and _', () => {
    expect(dotLottieId('Logo spin')).toBe('Logo-spin')
    expect(dotLottieId('标志')).toBe('animation')
    expect(dotLottieId('')).toBe('animation')
  })

  it("artworkToDotLottie writes an SVG editor file's animation", () => {
    const project = animated()
    const bytes = artworkToDotLottie(serializeSvgFile(project))
    expect(bytes).not.toBeNull()
    const files = unzipSync(bytes!)
    expect(json(files['manifest.json'])).toMatchObject({ animations: [{ id: 'Logo-spin' }] })
    expect(json(files['animations/Logo-spin.json'])).toEqual(
      JSON.parse(JSON.stringify(exportLottie(project).lottie)),
    )
  })

  it("artworkToDotLottie is null for an svg without the editor's metadata", () => {
    expect(
      artworkToDotLottie(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
      ),
    ).toBeNull()
    expect(artworkToDotLottie('not an svg')).toBeNull()
  })

  it('the dotlottie entry imports neither Svelte nor the artboard', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const seen = new Set<string>()
    const bare = new Set<string>()
    const pending = [resolve(here, 'dotlottie.ts')]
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
    expect(seen.size).toBeGreaterThan(1)
    expect([...seen].filter((file) => /\.svelte(\.[jt]s)?$/.test(file))).toEqual([])
    expect(
      // the suite's colour parser imports nothing and is allowed (@gladoffice/ui/color), as are
      // the standard rigs
      [...bare].filter(
        (name) =>
          /^svelte(\/|$)|^@gladoffice\/(artboard|ui)(\/|$)/.test(name) &&
          name !== '@gladoffice/ui/color' &&
          // the standard rigs and their posing maths: data and plain functions, no imports
          // (packages/artboard/src/rig; the continuous stage poses its hero with them)
          !/^@gladoffice\/artboard\/rig(\/library)?$/.test(name),
      ),
    ).toEqual([])
  })
})

describe('dotLottie limits', () => {
  it('a dotLottie whose entries declare more than the caps is refused before it is unpacked', () => {
    const zip = zipSync({
      'manifest.json': strToU8('{"animations":[{"id":"a"}]}'),
      'animations/a.json': strToU8('{"v":"5.7.4","layers":[]}'),
    })
    expect(dotLottieAnimation(zip)).toMatchObject({ v: '5.7.4' })
    // every entry declaring 1 GB: fflate would allocate it from a 300-byte file
    const lying = zip.slice()
    const view = new DataView(lying.buffer)
    for (let at = 0; at + 4 <= lying.length; at++) {
      if (view.getUint32(at, true) === 0x04034b50) view.setUint32(at + 22, 1 << 30, true)
      if (view.getUint32(at, true) === 0x02014b50) view.setUint32(at + 24, 1 << 30, true)
    }
    expect(() => dotLottieAnimation(lying)).toThrow(/zip rejected/)
  })
})
