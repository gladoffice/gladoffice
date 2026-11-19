// SPDX-License-Identifier: Apache-2.0
// `gladoffice design pictures` on the command line (docs/spec/ai.md, Outside agents, Library
// pictures): its options, which design_pictures passes through over MCP.
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pictureLibrary } from '../src/resources'
import { run } from './helpers'

interface Hit {
  id: string
  path: string
  aspect: number
  kind: string
}
const T = 60_000
const pictures = async (...argv: string[]) => {
  const r = await run(['design', 'pictures', ...argv, '--json'])
  return { code: r.code, json: r.json() }
}
const mean = (hits: Hit[]) => hits.reduce((a, h) => a + h.aspect, 0) / hits.length

describe.skipIf(!pictureLibrary())('design pictures', () => {
  it(
    'lists library pictures with their paths, at most --limit, and --previews adds the thumbnails',
    async () => {
      const r = await pictures('coffee', 'cup', '--limit', '4', '--previews')
      expect(r.code).toBe(0)
      const hits: Hit[] = r.json.detail.pictures
      expect(hits).toHaveLength(4)
      for (const h of hits) expect(existsSync(h.path), h.path).toBe(true)
      const previews: { id: string; path: string }[] = r.json.detail.previews
      expect(previews.length).toBeGreaterThan(0)
      expect(previews.every((p) => hits.some((h) => h.id === p.id) && existsSync(p.path))).toBe(
        true,
      )
      const plain = await pictures('coffee', 'cup', '--limit', '4')
      expect(plain.json.detail.previews).toBeUndefined()
    },
    T,
  )

  it(
    '--aspect ranks pictures that fit the frame first, --orientation keeps only that shape',
    async () => {
      const tall: Hit[] = (await pictures('flowers', '--aspect', '9:16', '--limit', '6')).json
        .detail.pictures
      const wide: Hit[] = (await pictures('flowers', '--aspect', '3', '--limit', '6')).json.detail
        .pictures
      expect(tall.length).toBeGreaterThan(0)
      expect(wide.length).toBeGreaterThan(0)
      expect(mean(tall)).toBeLessThan(mean(wide))
      const portrait: Hit[] = (
        await pictures('flowers', '--orientation', 'portrait', '--limit', '6')
      ).json.detail.pictures
      expect(portrait.length).toBeGreaterThan(0)
      expect(portrait.every((h) => h.aspect < 0.9)).toBe(true)
      const textures: Hit[] = (await pictures('paper', '--kind', 'texture', '--limit', '3')).json
        .detail.pictures
      expect(textures.every((h) => h.kind === 'texture')).toBe(true)
    },
    T,
  )

  it(
    'refuses a bad aspect, limit, orientation or kind, and an empty query',
    async () => {
      for (const argv of [
        ['coffee', '--aspect', 'wide'],
        ['coffee', '--limit', '50'],
        ['coffee', '--orientation', 'round'],
        ['coffee', '--kind', 'poster'],
        [],
      ]) {
        const r = await pictures(...argv)
        expect(r.code, argv.join(' ')).toBe(1)
        expect(r.json.status).toBe('error')
      }
    },
    T,
  )
})
