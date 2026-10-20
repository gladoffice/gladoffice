// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FONT_CATALOG } from '../src/catalog'
import { HOSTED, type HostedFaces } from '../src/hosted'

const FONTS = fileURLToPath(new URL('../hosted', import.meta.url))
const PACKAGES = fileURLToPath(new URL('../..', import.meta.url))
const MiB = 1024 * 1024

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
        expect(
          createHash('sha256')
            .update(readFileSync(join(FONTS, info.slug, info.licenseFile)))
            .digest('hex'),
        ).toBe(profile.licenseSha256)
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
    expect(FONT_CATALOG.length).toBe(Object.keys(HOSTED).length)
    expect(FONT_CATALOG.every((f) => HOSTED[f.f])).toBe(true)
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
