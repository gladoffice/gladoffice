// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FONT_CATALOG } from '../src/catalog'
import { HOSTED, MATH_FAMILY, type HostedFaces } from '../src/hosted'
import { fontSite } from '../src/sites.mjs'
import { woff2ToSfnt } from '../src/woff2'

const FONTS = fileURLToPath(new URL('../hosted', import.meta.url))
const PACKAGES = fileURLToPath(new URL('../..', import.meta.url))
const MiB = 1024 * 1024

// the line before each licence bundled after a family's own (fonts.md, The pixel Chinese family)
const SEPARATOR = /\n\n=== (.+) ===\n\n/

const facesOf = (slug: string) =>
  JSON.parse(readFileSync(join(FONTS, slug, 'faces.json'), 'utf8')) as HostedFaces

describe('self-hosted fonts', () => {
  it('Simplified Chinese families have pinned sources and complete Noto SC slices', () => {
    const reference = facesOf('notosanssc').ranges
    for (const [profileName, version] of [
      ['wenkai-gb', 'v1.530'],
      ['joy-sans', 'v2.0.1'],
      ['zhuque-fangsong', 'v0.212'],
      ['resource-han-rounded', 'v0.990'],
      ['fusion-pixel', '2026.11.10'],
    ]) {
      const profile = JSON.parse(
        readFileSync(join(FONTS, '..', 'tools', `${profileName}.json`), 'utf8'),
      )
      expect(profile.version).toBe(version)
      expect(profile.downloadBase).toBe(`${profile.source}/releases/download/${version}/`)
      expect(profile.licenseUrl).toContain(`/${version}/${profile.licenseFile}`)
      if (profile.archive) expect(profile.archive.sha256).toMatch(/^[a-f0-9]{64}$/)
      for (const family of profile.families) {
        const info = HOSTED[family.name]!
        expect(info, family.name).toBeDefined()
        expect(info).toMatchObject({
          category: family.category,
          weights: family.fonts.map((font: { weight: number }) => font.weight),
          license: 'OFL-1.1',
          source: { url: profile.source, version: profile.version, files: family.fonts },
        })
        expect(info.subsets).toContain('chinese-simplified')
        expect(info.subsets).toEqual([...family.subsets].sort())
        for (const font of family.fonts) expect(font.sha256).toMatch(/^[a-f0-9]{64}$/)
        // the pinned license first; a font made from other fonts appends theirs (below)
        const license = readFileSync(join(FONTS, info.slug, info.licenseFile))
        const own = profile.bundledLicenses
          ? license.subarray(0, license.indexOf('\n\n=== '))
          : license
        expect(createHash('sha256').update(own).digest('hex')).toBe(profile.licenseSha256)
        const { ranges, faces } = facesOf(info.slug)
        expect(ranges.slice(0, reference.length)).toEqual(reference)
        expect(new Set(faces.map((face) => face.weight[0]))).toEqual(new Set(info.weights))
        expect(faces.every((face) => face.r !== undefined)).toBe(true)
        expect(faces.length).toBe(info.files)
        expect(readdirSync(join(FONTS, info.slug)).sort()).toEqual(
          [...new Set(faces.map((face) => face.file)), 'faces.json', info.licenseFile].sort(),
        )
        expect(
          faces.reduce((sum, face) => sum + statSync(join(FONTS, info.slug, face.file)).size, 0),
        ).toBe(info.bytes)
      }
    }
  })

  it('the pixel Chinese family is on font1 with its component licences', () => {
    const profile = JSON.parse(
      readFileSync(join(FONTS, '..', 'tools', 'fusion-pixel.json'), 'utf8'),
    )
    const info = HOSTED['Fusion Pixel 12px']!
    expect(info.slug).toBe('font1-fusionpixel12px')
    expect(fontSite(info.slug)).toBe(1)
    expect(info.subsets).toEqual(expect.arrayContaining(['chinese-simplified', 'chinese-traditional']))
    expect(info.source!.files.map((font) => font.file)).toEqual([
      'fusion-pixel-12px-proportional-zh_hans.ttf',
    ])
    // the bundled licences follow the pinned one verbatim, each under its archive path
    // (split with a capturing group: own text, then path and text for each bundled one)
    const [, ...parts] = readFileSync(join(FONTS, info.slug, info.licenseFile), 'utf8').split(
      SEPARATOR,
    )
    const bundled = profile.bundledLicenses as { file: string; sha256: string }[]
    expect(parts.filter((_, i) => i % 2 === 0)).toEqual(bundled.map((asset) => asset.file))
    bundled.forEach((asset, i) => {
      const text = parts[2 * i + 1]!
      expect(createHash('sha256').update(text).digest('hex'), asset.file).toBe(asset.sha256)
    })
    // a font site holds at most 20,000 files (docs/spec/architecture.md, Fonts site)
    const onFont1 = Object.values(HOSTED).filter((family) => fontSite(family.slug) === 1)
    expect(onFont1.reduce((sum, family) => sum + family.files + 2, 0)).toBeLessThan(18_000)
  })

  it('Xiaolai families have pinned sources and Noto SC ranges with complete script slices', () => {
    const reference = facesOf('notosanssc').ranges
    for (const [family, category] of [
      ['Xiaolai SC', 'handwriting'],
      ['Xiaolai Mono SC', 'mono'],
    ]) {
      const info = HOSTED[family!]
      expect(info, family).toBeDefined()
      expect(info).toMatchObject({
        category,
        weights: [400],
        license: 'OFL-1.1',
        source: { version: 'v3.126' },
      })
      expect(info!.subsets).toEqual(
        expect.arrayContaining(['chinese-simplified', 'latin', 'japanese', 'korean']),
      )
      const { ranges, faces } = facesOf(info!.slug)
      expect(ranges.slice(0, reference.length)).toEqual(reference)
      expect(ranges.length).toBeGreaterThan(reference.length)
      expect(
        faces.every((f) => f.r !== undefined && f.file === `${f.sha256.slice(0, 16)}.woff2`),
      ).toBe(true)
    }
  })

  it('every hosted CJK family has unicode ranges instead of whole files', () => {
    for (const [family, info] of Object.entries(HOSTED)) {
      if (!info.subsets.some((s) => /^(chinese|japanese|korean)/.test(s))) continue
      expect(info.whole, family).toBeUndefined()
      const { faces, ranges } = facesOf(info.slug)
      expect(ranges.length, family).toBeGreaterThan(1)
      expect(
        faces.every((face) => face.r !== undefined && ranges[face.r]),
        family,
      ).toBe(true)
    }
  })

  it('every family has its files, with the recorded sha256, and its license', () => {
    const problems: string[] = []
    for (const [family, info] of Object.entries(HOSTED)) {
      if (!existsSync(join(FONTS, info.slug, info.licenseFile)))
        problems.push(`${family}: no ${info.licenseFile}`)
      const { faces, ranges } = facesOf(info.slug)
      if (!faces.length) problems.push(`${family}: no faces`)
      for (const face of faces) {
        const path = join(FONTS, info.slug, face.file)
        if (!existsSync(path)) {
          problems.push(`${family}: missing ${face.file}`)
          continue
        }
        const sha = createHash('sha256').update(readFileSync(path)).digest('hex')
        if (sha !== face.sha256) problems.push(`${family}: ${face.file} does not match its sha256`)
        if (face.r !== undefined && !ranges[face.r]) problems.push(`${family}: bad range index`)
      }
    }
    expect(problems).toEqual([])
  }, 30_000) // hashes every font file; slow on a loaded machine

  it('stays inside the hosting limits (25 MiB per file)', () => {
    const big: string[] = []
    for (const dir of readdirSync(FONTS)) {
      const path = join(FONTS, dir)
      if (!statSync(path).isDirectory()) continue
      for (const file of readdirSync(path))
        if (statSync(join(path, file)).size > 25 * MiB) big.push(`${dir}/${file}`)
    }
    expect(big).toEqual([])
  })

  it('the catalogue lists every GladOffice family, and only those', () => {
    const offered = Object.entries(HOSTED).filter(([, info]) => !info.math)
    expect(FONT_CATALOG.length).toBe(offered.length)
    expect(FONT_CATALOG.every((f) => HOSTED[f.f] && !HOSTED[f.f]!.math)).toBe(true)
  })

  // docs/spec/fonts.md, The math font
  it('the math font is hosted whole with its MATH table and kept out of the picker', async () => {
    expect(MATH_FAMILY).toBe('STIX Two Math')
    const info = HOSTED[MATH_FAMILY]!
    expect(info).toMatchObject({ slug: 'stixtwomath', math: true, license: 'OFL-1.1' })
    expect(info.source).toMatchObject({
      url: 'https://github.com/stipub/stixfonts',
      version: 'v2.13b171',
    })
    expect(Object.values(HOSTED).filter((f) => f.math)).toEqual([info])
    expect(FONT_CATALOG.some((f) => f.f === MATH_FAMILY)).toBe(false)
    // one whole face: slicing would cut the glyph variants the MATH table reaches by id
    const { faces, ranges } = facesOf(info.slug)
    expect(ranges).toEqual([])
    expect(faces).toHaveLength(1)
    expect(faces[0]).toMatchObject({ weight: [400, 400], sha256: info.source!.files[0]!.sha256 })
    expect(faces[0]!.r).toBeUndefined()
    const font = await woff2ToSfnt(readFileSync(join(FONTS, info.slug, faces[0]!.file)))
    const view = new DataView(font.buffer, font.byteOffset, font.byteLength)
    const tags = Array.from({ length: view.getUint16(4) }, (_, i) =>
      String.fromCharCode(...font.subarray(12 + 16 * i, 16 + 16 * i)),
    )
    expect(tags).toEqual(expect.arrayContaining(['MATH', 'GSUB', 'cmap']))
    expect(readFileSync(join(FONTS, info.slug, info.licenseFile), 'utf8')).toContain(
      'SIL Open Font License, Version 1.1',
    )
  })

  it('fonts load only from our origin', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(ts|svelte|css)$/.test(name) && !name.includes('.test.')) {
          const text = readFileSync(p, 'utf8')
          if (/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(text))
            offenders.push(p.slice(PACKAGES.length))
        }
      }
    }
    // the font code and the design editor, which loads and exports fonts
    walk(join(PACKAGES, 'fonts', 'src'))
    walk(join(PACKAGES, 'artboard', 'src'))
    expect(offenders).toEqual([])
  })
})
