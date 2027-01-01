// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Pictures site: what the build writes for the picture sites.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterAll } from 'vitest'
import { allowPictureSite, writePictureSites } from '../config/picture-site'
import { headersForPath, parseStaticHeaders } from '../config/static-headers'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

/** The template package's picture folder with `names` in it. */
function pictures(root: string, names: string[]): string {
  const dir = join(root, 'img')
  mkdirSync(dir, { recursive: true })
  for (const name of names) writeFileSync(join(dir, name), name)
  return dir
}

describe('picture site build', () => {
  it('writes the picture site with public headers', () => {
    const root = tempDir('gladoffice-picture-site-')
    const out = join(root, 'dist-img')
    expect(writePictureSites(pictures(root, ['sea.webp', 'leaf.svg', '.gitkeep']), [out])).toEqual([
      3,
    ])
    expect(readdirSync(out).sort()).toEqual(['_headers', 'leaf.svg', 'sea.webp'])
    const rules = parseStaticHeaders(readFileSync(join(out, '_headers'), 'utf8'))
    for (const path of ['/sea.webp', '/leaf.svg']) {
      const headers = headersForPath(rules, path)
      expect(headers['Access-Control-Allow-Origin'], path).toBe('*')
      expect(headers['Cross-Origin-Resource-Policy'], path).toBe('cross-origin')
      expect(headers['X-Content-Type-Options'], path).toBe('nosniff')
      // picture names are not content hashes: revalidate, never keep unasked
      expect(headers['Cache-Control'], path).toBe('no-cache')
      expect(
        rules.filter((rule) => rule.path.test(path) && 'Cache-Control' in rule.headers).length,
      ).toBe(1)
    }
  })

  it('puts each picture on the site its name gives', () => {
    const root = tempDir('gladoffice-picture-site-')
    const dir = pictures(root, ['sea.webp', 'img1-dune.webp'])
    const sites = [join(root, 'dist-img'), join(root, 'dist-img1')]
    expect(writePictureSites(dir, sites)).toEqual([2, 2])
    expect(readdirSync(sites[0]!).sort()).toEqual(['_headers', 'sea.webp'])
    expect(readdirSync(sites[1]!).sort()).toEqual(['_headers', 'img1-dune.webp'])
    // a picture whose site the build does not list fails the build
    expect(() => writePictureSites(dir, [join(root, 'only')])).toThrow(/img1-dune\.webp/)
  })

  it("writes each thumbnail to its picture's site", () => {
    const root = tempDir('gladoffice-picture-site-')
    const dir = pictures(root, ['sea.webp', 'img1-dune.webp'])
    mkdirSync(join(dir, 'thumb'))
    for (const name of ['sea.webp', 'img1-dune.webp', '.gitkeep'])
      writeFileSync(join(dir, 'thumb', name), `thumb ${name}`)
    const sites = [join(root, 'dist-img'), join(root, 'dist-img1')]
    expect(writePictureSites(dir, sites)).toEqual([3, 3])
    expect(readdirSync(sites[0]!).sort()).toEqual(['_headers', 'sea.webp', 'thumb'])
    expect(readdirSync(join(sites[0]!, 'thumb'))).toEqual(['sea.webp'])
    expect(readFileSync(join(sites[1]!, 'thumb', 'img1-dune.webp'), 'utf8')).toBe(
      'thumb img1-dune.webp',
    )
    const rules = parseStaticHeaders(readFileSync(join(sites[0]!, '_headers'), 'utf8'))
    const headers = headersForPath(rules, '/thumb/sea.webp')
    expect(headers['Access-Control-Allow-Origin']).toBe('*')
    expect(headers['Cache-Control']).toBe('no-cache')
  })

  it('writes the offline thumbnails to their own site, once the build lists it', () => {
    const root = tempDir('gladoffice-picture-site-')
    const dir = pictures(root, ['sea.webp', 'img1-dune.webp'])
    mkdirSync(join(dir, 'offline-thumb'))
    writeFileSync(join(dir, 'offline-thumb', 'img1-dune.webp'), 'small dune')
    const sites = [0, 1, 2, 3].map((n) => join(root, `dist-img${n}`))
    expect(writePictureSites(dir, sites.slice(0, 3))).toEqual([2, 2, 1])
    expect(writePictureSites(dir, sites)).toEqual([2, 2, 1, 2])
    expect(readFileSync(join(sites[3]!, 'thumb', 'img1-dune.webp'), 'utf8')).toBe('small dune')
  })

  it("allows the picture site in the main site's CSP", () => {
    const csp =
      "default-src 'self'; img-src 'self' data: blob:; connect-src 'self' blob: https:; font-src 'self'"
    expect(allowPictureSite(csp, 'https://img0.gladoffice.com/')).toBe(
      "default-src 'self'; img-src 'self' data: blob: https://img0.gladoffice.com; connect-src 'self' blob: https: https://img0.gladoffice.com; font-src 'self'",
    )
    expect(() => allowPictureSite("default-src 'self'", 'https://img0.gladoffice.com/')).toThrow()
  })
})
