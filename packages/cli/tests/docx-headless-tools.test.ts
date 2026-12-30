// SPDX-License-Identifier: Apache-2.0
// The Docs assistant's find_text, insert_break, set_design, replace_picture and crop_picture as docs apply
// ops (docs/spec/agent-editors.md, Headless parity): the in-app tools' own code.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { strFromU8, unzipSync, zlibSync } from 'fflate'
import { PNG } from 'pngjs'
import { concat, pngChunk } from '@gladoffice/platform/png'
import { describe, expect, it } from 'vitest'
import { findBrowser } from '../src/formats/diagrams'
import { pictureBrowser } from '../src/formats/image-browser'
import { run, tempDir } from './helpers'

// the first test also loads the Docs modules, which takes long on a busy machine
const T = 120_000
const PNG_2X2 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg=='
const PNG_2X3 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAADZSiLoAAAAEElEQVR4nGNgYGBgYPj//z8ABf4C/tP4tTUAAAAASUVORK5CYII='

async function docxFrom(dir: string, markdown: string): Promise<string> {
  const md = join(dir, 'd.md')
  writeFileSync(md, markdown)
  const docx = join(dir, 'd.docx')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
  return docx
}

async function apply(dir: string, docx: string, ops: unknown[], ...flags: string[]) {
  const path = join(dir, 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['docs', 'apply', docx, '--ops', path, '--json', ...flags])
}

/** the left half red, the right half blue */
function halves(width = 4, height = 2) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++)
    data.set(i % width < width / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4)
  return { width, height, data }
}

const part = (docx: string, name: string) =>
  strFromU8(unzipSync(new Uint8Array(readFileSync(docx)))[name]!)

describe('docs apply runs the assistant tools headless', () => {
  it(
    'findText lists matches and writes nothing back',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Tidal output rises.\n\nThe tide turns.\n')
      const before = readFileSync(docx)
      const r = await apply(dir, docx, [
        { op: 'findText', query: '<tid*>', mode: 'wildcard', matchCase: false },
      ])
      expect(r.code, r.stdout).toBe(0)
      const output = r.json().detail.results[0].output as string
      expect(output).toMatch(/^2 matches:/)
      expect(output).toContain('block 0')
      expect(output).toContain('block 1')
      expect(readFileSync(docx).equals(before)).toBe(true)
      // the quoted text is the document's, never reworded for the command line
      const other = tempDir()
      const quoted = await docxFrom(other, 'Run read_notes daily.\n')
      const named = await apply(other, quoted, [{ op: 'findText', query: 'daily' }])
      expect(named.code, named.stdout).toBe(0)
      expect(named.json().detail.results[0].output).toContain('read_notes')
    },
    T,
  )

  it(
    'insertBreak and setDesign write a page break, the page color and the theme',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'First part. Second part.\n')
      const r = await apply(dir, docx, [
        { op: 'insertBreak', blockIndex: 0, kind: 'page', afterText: 'First part.' },
        { op: 'setDesign', pageColor: '#FFF2CC', theme: 'Facet' },
      ])
      expect(r.code, r.stdout).toBe(0)
      // a page break splits the paragraph: the text after it starts on a new page
      expect(part(docx, 'word/document.xml')).toMatch(
        /First part\.<\/w:t>[\s\S]*?<w:pageBreakBefore\/>[\s\S]*? Second part\./,
      )
      expect(part(docx, 'word/document.xml')).toMatch(/<w:background w:color="FFF2CC"/)
      expect(part(docx, 'word/theme/theme1.xml')).toContain('Trebuchet MS')
      const unknown = await apply(dir, docx, [{ op: 'setDesign', theme: 'Nope' }])
      expect(unknown.code).not.toBe(0)
      expect(unknown.stdout + unknown.stderr).toContain('Facet')
    },
    T,
  )

  it(
    'replacePicture swaps the bytes of a picture and keeps its width',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Intro.\n')
      expect(
        (await apply(dir, docx, [{ op: 'insertPicture', url: PNG_2X2, width: '200px' }])).code,
      ).toBe(0)
      const r = await apply(dir, docx, [{ op: 'replacePicture', blockIndex: 1, url: PNG_2X3 }])
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail.results[0].output).toContain('now 200x300px')
      const files = unzipSync(new Uint8Array(readFileSync(docx)))
      const media = Object.keys(files).filter((name) => name.startsWith('word/media/'))
      const newBytes = Buffer.from(PNG_2X3.split(',')[1]!, 'base64')
      expect(media.some((name) => Buffer.from(files[name]!).equals(newBytes))).toBe(true)
      // 200 x 300 px in EMU
      expect(part(docx, 'word/document.xml')).toContain('cx="1905000" cy="2857500"')
      const notPicture = await apply(dir, docx, [
        { op: 'replacePicture', blockIndex: 0, url: PNG_2X3 },
      ])
      expect(notPicture.code).not.toBe(0)
      expect(notPicture.stdout + notPicture.stderr).toContain('is not a picture')
    },
    T,
  )

  it(
    'cropPicture cuts the picture as the Crop dialog does and keeps its width',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Intro.\n')
      // 4 x 2: the left half red, the right half blue
      const png = new PNG({ width: 4, height: 2 })
      for (let i = 0; i < 8; i++)
        png.data.set(i % 4 < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4)
      const url = `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`
      expect((await apply(dir, docx, [{ op: 'insertPicture', url, width: '200px' }])).code).toBe(0)
      const r = await apply(dir, docx, [{ op: 'cropPicture', blockIndex: 1, right: 0.5 }])
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail.results[0].output).toContain('now 200x200px')
      const files = unzipSync(new Uint8Array(readFileSync(docx)))
      const media = Object.keys(files).filter((name) => /^word\/media\/./.test(name))
      const kept = media.map((name) => PNG.sync.read(Buffer.from(files[name]!)))
      expect(kept.map((p) => [p.width, p.height])).toEqual([[2, 2]])
      expect([...kept[0]!.data.subarray(0, 4)]).toEqual([255, 0, 0, 255])
      const nothing = await apply(dir, docx, [{ op: 'cropPicture', blockIndex: 1 }])
      expect(nothing.stdout + nothing.stderr).toContain('give at least one side to cut')
    },
    T,
  )

  it(
    "cropPicture keeps a PNG's colour space: gAMA, cHRM, sRGB and iCCP",
    async () => {
      // an ICC profile's 128-byte header: its colour space at byte 16 (ICC.1, 7.2.6)
      const profile = (space: 'RGB ' | 'GRAY') => {
        const header = new Uint8Array(128)
        header.set(Buffer.from(space), 16)
        return [...Buffer.from('Profile'), 0, 0, ...zlibSync(header)]
      }
      const pictures = [
        // a Display P3 screenshot: macOS writes iCCP, others cHRM and gAMA
        {
          colorType: 6,
          colour: [
            pngChunk('gAMA', [0, 0, 0xb1, 0x8f]),
            pngChunk('cHRM', new Uint8Array(32).fill(7)),
            pngChunk('iCCP', profile('RGB ')),
          ],
        },
        // a grey scan: a grey profile describes grey samples only, so the crop stays grey
        { colorType: 0, colour: [pngChunk('iCCP', profile('GRAY'))] },
        { colorType: 0, colour: [pngChunk('sRGB', [0])] },
      ]
      for (const { colorType, colour } of pictures) {
        const dir = tempDir()
        const docx = await docxFrom(dir, 'Intro.\n')
        const png = new PNG({ width: 4, height: 2 })
        png.data.fill(128)
        const plain = new Uint8Array(PNG.sync.write(png, { colorType: colorType as 0 | 6 }))
        // right after IHDR (signature 8 bytes, IHDR 25), where PNG wants them
        const source = concat([plain.subarray(0, 33), ...colour, plain.subarray(33)])
        const url = `data:image/png;base64,${Buffer.from(source).toString('base64')}`
        expect((await apply(dir, docx, [{ op: 'insertPicture', url, width: '200px' }])).code).toBe(
          0,
        )
        const r = await apply(dir, docx, [{ op: 'cropPicture', blockIndex: 1, right: 0.5 }])
        expect(r.code, r.stdout).toBe(0)
        const files = unzipSync(new Uint8Array(readFileSync(docx)))
        const media = Object.keys(files).filter((name) => /^word\/media\/./.test(name))
        const kept = Buffer.from(files[media[0]!]!)
        expect(PNG.sync.read(kept).width).toBe(2)
        // grey stays grey (with alpha, for the canvas's transparent edge), colour stays colour
        expect(kept[25]! & 2).toBe(colorType & 2)
        for (const chunk of colour)
          expect(kept.indexOf(chunk), Buffer.from(chunk.subarray(4, 8)).toString()).toBeGreaterThan(
            0,
          )
        // one of each: the source's, not an encoder's own as well
        for (const chunk of colour)
          expect(
            kept.toString('latin1').split(Buffer.from(chunk.subarray(4, 8)).toString()).length,
          ).toBe(2)
      }
    },
    T,
  )

  it(
    'cropPicture refuses a picture over 64 megapixels before decoding it',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Intro.\n')
      const png = Buffer.from(PNG_2X2.split(',')[1]!, 'base64')
      expect((await apply(dir, docx, [{ op: 'insertPicture', url: PNG_2X2 }])).code).toBe(0)
      // the same picture with a 16,000 x 16,000 header: its data would not decode
      const files = unzipSync(new Uint8Array(readFileSync(docx)))
      const media = Object.keys(files).find((name) => /^word\/media\/./.test(name))!
      expect(Buffer.from(files[media]!).equals(png)).toBe(true)
      const huge = Buffer.from(png)
      huge.writeUInt32BE(16_000, 16)
      huge.writeUInt32BE(16_000, 20)
      const url = `data:image/png;base64,${huge.toString('base64')}`
      expect((await apply(dir, docx, [{ op: 'replacePicture', blockIndex: 1, url }])).code).toBe(0)
      const r = await apply(dir, docx, [{ op: 'cropPicture', blockIndex: 1, right: 0.5 }])
      expect(r.stdout + r.stderr).toContain('over 64 megapixels')
    },
    T,
  )

  it(
    'setImageProperties, crop_picture and replace_picture reach run pictures',
    async () => {
      const dir = tempDir()
      const docx = join(dir, 'floating.docx')
      writeFileSync(
        docx,
        readFileSync(resolve(__dirname, '../../../fixtures/docs/07-images-floating.docx')),
      )
      const listed = await run(['docs', 'read', docx, '--json'])
      const blocks = listed.json().detail.items as { index: number; pictures?: number }[]
      expect(blocks.find((b) => b.index === 2)?.pictures).toBe(1)
      const r = await apply(dir, docx, [
        {
          op: 'setImageProperties',
          target: { nodeType: 'image', blockIndexes: [2] },
          widthPx: 110,
        },
        { op: 'cropPicture', blockIndex: 5, pictureIndex: 0, right: 0.5 },
        { op: 'replacePicture', blockIndex: 5, pictureIndex: 0, url: PNG_2X3 },
      ])
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail.results[1].output).toContain('now 110x220px')
      const xml = part(docx, 'word/document.xml')
      // the square picture: 110 px wide, its anchor and wrap as written
      expect(xml).toContain('<wp:extent cx="1047750" cy="704850"/>')
      expect(xml).toContain('<wp:wrapSquare wrapText="bothSides" distB="57150" distL="114300"/>')
      // the logo: the 2 x 3 picture at its 110 px width
      expect(xml).toContain('<wp:extent cx="1047750" cy="1571625"/>')
      const bad = await apply(dir, docx, [
        { op: 'cropPicture', blockIndex: 5, pictureIndex: 3, right: 0.5 },
      ])
      expect(bad.stdout + bad.stderr).toContain('block 5 has no picture 3')
    },
    T,
  )

  it(
    "cropPicture cuts a GIF's first frame into a PNG",
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Intro.\n')
      // 16 x 12, two frames: all red, then all green
      const gif = readFileSync(
        resolve(__dirname, '../../../e2e/fixtures/conversion-matrix/viewers/anim.gif'),
      )
      const url = `data:image/gif;base64,${gif.toString('base64')}`
      expect((await apply(dir, docx, [{ op: 'insertPicture', url, width: '200px' }])).code).toBe(0)
      const r = await apply(dir, docx, [{ op: 'cropPicture', blockIndex: 1, left: 0.5 }])
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail.results[0].output).toContain('now 200x300px')
      const files = unzipSync(new Uint8Array(readFileSync(docx)))
      const media = Object.keys(files).filter((name) => /^word\/media\/./.test(name))
      expect(media.map((name) => name.split('.').pop())).toEqual(['png'])
      const kept = PNG.sync.read(Buffer.from(files[media[0]!]!))
      expect([kept.width, kept.height]).toEqual([8, 12])
      expect([...kept.data.subarray(0, 4)]).toEqual([255, 0, 0, 255])
    },
    T,
  )

  it.skipIf(!findBrowser())(
    'cropPicture cuts a JPEG through the browser and keeps it a JPEG',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Intro.\n')
      const browser = pictureBrowser(process.env)
      try {
        const jpeg = await browser.encode(halves(16, 8), 'image/jpeg', 92)
        const url = `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`
        expect((await apply(dir, docx, [{ op: 'insertPicture', url, width: '200px' }])).code).toBe(
          0,
        )
        const r = await apply(dir, docx, [{ op: 'cropPicture', blockIndex: 1, right: 0.5 }])
        expect(r.code, r.stdout).toBe(0)
        expect(r.json().detail.results[0].output).toContain('now 200x200px')
        const files = unzipSync(new Uint8Array(readFileSync(docx)))
        const media = Object.keys(files).filter((name) => /^word\/media\/./.test(name))
        expect(media.map((name) => name.split('.').pop())).toEqual(['jpg'])
        const kept = await browser.decode(files[media[0]!]!, 'the cropped JPEG')
        expect([kept.width, kept.height]).toEqual([8, 8])
        // JPEG is lossy: the kept half is still red, not the blue cut away
        const [r0, , b0] = kept.data.subarray((4 * kept.width + 4) * 4)
        expect(r0).toBeGreaterThan(200)
        expect(b0).toBeLessThan(60)
      } finally {
        await browser.close()
      }
    },
    T,
  )

  it(
    'replacePicture takes an http(s) URL as insertPicture does, and an unreadable path rejects only that op',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Intro.\n')
      expect((await apply(dir, docx, [{ op: 'insertPicture', url: PNG_2X2 }])).code).toBe(0)
      // downloaded like insertPicture's (owner decision, 2026-12-16); a loopback host never is
      const web = await apply(dir, docx, [
        { op: 'replacePicture', blockIndex: 1, url: 'http://127.0.0.1:9/a.png' },
      ])
      expect(web.code).not.toBe(0)
      expect(web.stdout + web.stderr).toContain('not downloadable: http://127.0.0.1:9/a.png')
      // a folder exists but cannot be read as a file
      const unreadable = await apply(
        dir,
        docx,
        [
          { op: 'replacePicture', blockIndex: 1, url: dir },
          { op: 'setDesign', pageColor: '#FFF2CC' },
        ],
        '--mode',
        'best-effort',
      )
      expect(unreadable.stdout + unreadable.stderr).toContain('cannot read')
      expect(part(docx, 'word/document.xml')).toMatch(/<w:background w:color="FFF2CC"/)
    },
    T,
  )

  it(
    'editComment rewrites a comment and resolveComment reopens a thread',
    async () => {
      const dir = tempDir()
      const docx = await docxFrom(dir, 'Tidal output rises.\n')
      const added = await apply(dir, docx, [
        { op: 'addComment', blockIndex: 0, comment: 'Check the figure.' },
      ])
      expect(added.code, added.stdout).toBe(0)
      const comments = async () =>
        (await run(['docs', 'read', docx, '--comments', '--json'])).json().detail.comments as {
          id: string
          text: string
          done?: boolean
        }[]
      const [first] = await comments()
      const r = await apply(dir, docx, [
        { op: 'editComment', id: first!.id, text: 'Check the 2024 figure.' },
        { op: 'resolveComment', id: first!.id },
      ])
      expect(r.code, r.stdout).toBe(0)
      expect((await comments())[0]).toMatchObject({ text: 'Check the 2024 figure.', done: true })
      const reopened = await apply(dir, docx, [
        { op: 'resolveComment', id: first!.id, reopen: true },
      ])
      expect(reopened.code, reopened.stdout).toBe(0)
      expect((await comments())[0]!.done).toBeFalsy()
      const missing = await apply(dir, docx, [{ op: 'editComment', id: '99', text: 'x' }])
      expect(missing.code).not.toBe(0)
      expect(missing.stdout).toContain('docs read --comments')
      expect(missing.stdout).not.toContain('read_comments')
      // --author names who comments too; an op's own author wins
      const comment = { op: 'addComment', blockIndex: 0, comment: 'Seen.' }
      const reply = { op: 'replyComment', parentId: first!.id, text: 'Done.' }
      const ops = [comment, { ...comment, author: 'Ada' }, reply]
      const by = await apply(dir, docx, ops, '--author', 'Lee')
      expect(by.code, by.stdout).toBe(0)
      expect((await comments()).map((c) => (c as { author?: string }).author).sort()).toEqual([
        'AI Assistant',
        'Ada',
        'Lee',
        'Lee',
      ])
    },
    T,
  )
})
