// SPDX-License-Identifier: Apache-2.0
// `asset:<file>` pictures on the command line (docs/spec/ai.md, Outside agents, Template
// pictures): a template file outside the library and a .glad that still names its pictures
// that way get them from the checkout's image library.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { docFromTemplate } from '@gladoffice/artboard/utils/factory'
import { openDesign } from '../src/formats/design-render'
import { pictureLibrary } from '../src/resources'
import { readGladFile, run, tempDir, writeGladFile } from './helpers'

// a presentation whose two pictures, `scene` and `detail`, are asset: sources
const ID = 'presentation-a-balcony-for-one-pot-g12009'
const SCENE = 'b165-g12009-scene.webp'
const DETAIL = 'b165-g12009-detail.webp'
const library = fileURLToPath(new URL('../../templates/', import.meta.url))
const templateJson = () => readFileSync(join(library, 'templates', `${ID}.json`), 'utf8')
const base64 = (name: string) =>
  readFileSync(join(library, 'assets', 'img', name)).toString('base64')
const T = 60_000

describe.skipIf(!pictureLibrary())('asset: pictures', () => {
  it(
    "design create inlines a template file's asset: pictures from the image library when none sit beside it",
    async () => {
      // a template file in a folder of its own, with no assets/img next to it
      const dir = tempDir()
      writeFileSync(join(dir, 'deck.json'), templateJson())
      const out = join(dir, 'deck.glad')
      const r = await run([
        'design',
        'create',
        '--template',
        join(dir, 'deck.json'),
        '--out',
        out,
        '--json',
      ])
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail.missingAssets).toBeUndefined()
      expect(r.json().warnings ?? []).toEqual([])
      const text = JSON.stringify(await readGladFile(out))
      expect(text.includes('"asset:'), 'asset: left').toBe(false)
      expect(text.includes('"src":""'), 'empty frame').toBe(false)
      expect(text.includes(`data:image/webp;base64,${base64(SCENE)}`), 'scene').toBe(true)
      expect(text.includes(`data:image/webp;base64,${base64(DETAIL)}`), 'detail').toBe(true)
    },
    T,
  )

  it(
    "a template file's own pictures beside it win over the library's",
    async () => {
      const root = tempDir()
      mkdirSync(join(root, 'templates'))
      mkdirSync(join(root, 'assets', 'img'), { recursive: true })
      writeFileSync(join(root, 'templates', 't.json'), templateJson())
      // the template's `scene` is the library's detail picture, the one beside the file
      writeFileSync(
        join(root, 'assets', 'img', SCENE),
        readFileSync(join(library, 'assets', 'img', DETAIL)),
      )
      const out = join(root, 'out.glad')
      const r = await run([
        'design',
        'create',
        '--template',
        join(root, 'templates', 't.json'),
        '--out',
        out,
        '--json',
      ])
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail.missingAssets).toBeUndefined()
      const text = JSON.stringify(await readGladFile(out))
      expect(text.includes(base64(SCENE)), 'the library scene').toBe(false)
      // both pictures are the detail one: `scene` from beside the file, `detail` from the library
      expect(text.split(`data:image/webp;base64,${base64(DETAIL)}`)).toHaveLength(3)
    },
    T,
  )

  it(
    "render and convert open a .glad's asset: pictures from the image library",
    async () => {
      // a deck written from a template's pages, pictures still named asset:<file>
      const doc = docFromTemplate(JSON.parse(templateJson()))
      expect(JSON.stringify(doc).includes(`"asset:${SCENE}"`)).toBe(true)
      const file = await writeGladFile(join(tempDir(), 'deck.glad'), doc)
      const before = readFileSync(file)
      const opened = JSON.stringify(await openDesign(file))
      expect(opened.includes('"asset:'), 'asset: left').toBe(false)
      expect(opened.includes('"src":""'), 'empty frame').toBe(false)
      expect(opened.includes(`data:image/webp;base64,${base64(SCENE)}`), 'scene').toBe(true)
      expect(opened.includes(`data:image/webp;base64,${base64(DETAIL)}`), 'detail').toBe(true)
      // the file on disk is not changed by reading it
      expect(readFileSync(file).equals(before)).toBe(true)
    },
    T,
  )

  it(
    "design apply reads a .glad's asset: pictures from the image library",
    async () => {
      const doc = docFromTemplate(JSON.parse(templateJson()))
      const dir = tempDir()
      const file = await writeGladFile(join(dir, 'deck.glad'), doc)
      // the reader keeps only data URLs: without the library each would be an empty frame
      const out = join(dir, 'out.glad')
      const ops = join(dir, 'ops.json')
      writeFileSync(ops, JSON.stringify([{ op: 'addPage' }]))
      const r = await run(['design', 'apply', file, '--ops', ops, '--out', out, '--json'])
      expect(r.code, r.stdout).toBe(0)
      const text = JSON.stringify(await readGladFile(out))
      expect(text.includes('"asset:'), 'asset: left').toBe(false)
      expect(text.includes(`data:image/webp;base64,${base64(SCENE)}`), 'scene').toBe(true)
    },
    T,
  )

  it(
    "design pack and unpack keep a .glad's asset: references as written",
    async () => {
      const doc = docFromTemplate(JSON.parse(templateJson()))
      const dir = tempDir()
      const file = await writeGladFile(join(dir, 'deck.glad'), doc)
      const folder = join(dir, 'deck')
      expect((await run(['design', 'unpack', file, folder, '--json'])).code).toBe(0)
      const pages = readdirSync(join(folder, 'pages'))
      const page = (name: string) => readFileSync(join(folder, 'pages', name), 'utf8')
      expect(
        pages.some((name) => page(name).includes(`"asset:${SCENE}"`)),
        'unpacked',
      ).toBe(true)
      const packed = join(dir, 'again.glad')
      expect((await run(['design', 'pack', folder, packed, '--json'])).code).toBe(0)
      const unpacked = unzipSync(new Uint8Array(readFileSync(packed)))
      const text = Object.entries(unpacked)
        .filter(([name]) => name.endsWith('.json'))
        .map(([, bytes]) => strFromU8(bytes))
        .join('\n')
      expect(text.includes(`"asset:${SCENE}"`), 'packed').toBe(true)
    },
    T,
  )
})
