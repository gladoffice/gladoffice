// SPDX-License-Identifier: Apache-2.0
// What the Batch convert page offers (docs/spec/conversions.md, 10.2).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  PDF_PICTURE_START,
  choiceFor,
  firstTarget,
  listFile,
  startMode,
  startTarget,
  targetsOf,
} from '../src/convert-plan'

it("pictures to PDF start from the PDF editor's Add files values", () => {
  const model = readFileSync(
    new URL('../../pdf/src/app/add-files/model.ts', import.meta.url),
    'utf8',
  )
  expect(model).toContain(
    `DEFAULT_OPTIONS: AddFilesOptions = { imagePage: '${PDF_PICTURE_START.pageSize}', imageMargin: ${PDF_PICTURE_START.margin},`,
  )
})

it('a list of two categories starts per type, unless the route chose a target', () => {
  const files = [listFile(new File([], 'a.docx')), listFile(new File([], 'b.png'))]
  expect(startMode(files.slice(0, 1))).toBe('all')
  expect(startMode(files)).toBe('per-type')
  expect(startMode(files, 'pdf')).toBe('all')
  // a menu starts at the first target that is not the files' own format
  const sheets = [listFile(new File([], 'c.xlsx'))]
  expect(firstTarget(sheets, targetsOf(sheets))).not.toBe('xlsx')
  // a file no kind opens reaches nothing
  expect(listFile(new File([], 'd.bin'))).toMatchObject({ choices: [] })
  expect(listFile(new File([], 'd.bin')).category).toBeUndefined()
})

it('each type starts at its most useful common target', () => {
  const start = (...names: string[]) => {
    const files = names.map((name) => listFile(new File([], name)))
    return startTarget(files, targetsOf(files))
  }
  expect(start('a.docx')).toBe('pdf')
  expect(start('a.odt', 'b.docx')).toBe('pdf')
  expect(start('a.pptx')).toBe('pdf')
  expect(start('a.glad')).toBe('pdf')
  expect(start('a.csv')).toBe('xlsx')
  expect(start('a.ods')).toBe('xlsx')
  expect(start('a.xls')).toBe('xlsx')
  expect(start('a.xlsx')).toBe('pdf')
  expect(start('a.csv', 'b.xlsx')).toBe('xlsx')
  expect(start('a.heic')).toBe('png')
  expect(start('a.png')).toBe('jpg')
  expect(start('a.png', 'b.jpg')).toBe('png')
  expect(start('a.wav')).toBe('mp3')
  expect(start('a.mp3')).toBe('wav')
  expect(start('a.mid')).toBe('mp3')
  expect(start('a.mobi')).toBe('epub')
  expect(start('a.epub')).toBe('pdf')
  expect(start('a.pdf')).toBe('docx')
  expect(start('a.md')).toBe('pdf')
  expect(start('a.mov')).toBe('mp4')
  expect(start('a.ttf')).toBe('woff2')
  // no preference applies: the first real target that is not the files' own format
  expect(start('a.stl')).toBe('glb')
  expect(start('a.zip')).toBe('zip')
  // never an editor-dialog-only target
  expect(start('a.svg')).toBe('png')
})

it('a design reaches APNG, animated WebP and HyperFrames, a Video document and a deck also Remotion', () => {
  const reach = (docKind: string) => {
    const listed = listFile(new File([], 'a.glad'), docKind)
    return Object.fromEntries(
      ['apng', 'webp', 'hyperframes', 'remotion', 'png', 'zip'].map((ext) => [
        ext,
        choiceFor(listed, ext)?.target.id,
      ]),
    )
  }
  // the still page and the page pictures keep their own extensions
  expect(reach('design')).toEqual({
    apng: 'apng',
    webp: 'webp',
    hyperframes: 'hyperframes',
    remotion: undefined,
    png: 'png',
    zip: 'zip',
  })
  expect(reach('video')).toMatchObject({ hyperframes: 'hyperframes', remotion: 'remotion' })
  expect(reach('deck')).toMatchObject({ hyperframes: 'hyperframes', remotion: 'remotion' })
  // a website plays as no video
  expect(reach('site')).toMatchObject({ apng: undefined, webp: undefined, hyperframes: undefined })
  // a deck opened from PowerPoint reaches them too; an animated picture takes the GIF settings
  const deck = listFile(new File([], 'a.pptx'))
  expect(choiceFor(deck, 'apng')?.target).toMatchObject({ via: 'export', options: 'gif' })
  expect(choiceFor(deck, 'webp')?.target).toMatchObject({ needs: 'webp', options: 'gif' })
  expect(choiceFor(deck, 'hyperframes')?.target.via).toBe('export')
  // a PowerPoint file opens as a deck: the Remotion project too
  expect(choiceFor(deck, 'remotion')?.target.via).toBe('export')
})

it.each(['astro', 'hugo'])('a website or app reaches the %s project as a ZIP export', (id) => {
  const file = new File([], 'a.glad')
  for (const kind of ['site', 'app']) {
    expect(choiceFor(listFile(file, kind), id)?.target).toMatchObject({
      id,
      file: 'zip',
      via: 'export',
    })
  }
  for (const kind of ['design', 'deck', 'video']) {
    expect(choiceFor(listFile(file, kind), id)).toBeUndefined()
  }
})
