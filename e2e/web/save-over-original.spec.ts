// SPDX-License-Identifier: Apache-2.0
// Save over the opened file never writes less than it held (docs/spec/audio.md, Recovery;
// docs/spec/conversions.md, 6): the pickers answer with real handles of the origin private
// file system, so the tests read what Save left on the disk.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { encodeFlacFile } from '../../packages/audio-core/src/flac'
import { readFlac } from '../../packages/audio-core/src/flac-decode'
import { mp3Kbps } from '../../packages/audio-core/src/sniff'
import { withTags } from '../../packages/audio-core/src/tags'
import { encodeTiff } from '../../packages/image-editor/src/formats/tiff'
import { exifBlock, THUMBNAIL } from '../../packages/image-editor/tests/file-parts'
import { editor, fileMenuItem, recoveryBytes, repoRoot, SAVE_ITEM } from './helpers'
import { cell } from './sheets-helpers'

test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium has the file pickers')

const enc = (text: string) => new TextEncoder().encode(text)
// our encoder's file (packages/audio-core/tests/mp3-native.test.ts), not made here: its import.meta
// rules out a static import
const monoMp3 = readFileSync(
  join(__dirname, '../../packages/audio-core/tests/fixtures/tone-1s-mono-22050-64.mp3'),
)

/** Opens `name`, holding `bytes`, through the picker; a save picker answers `picked-<name>`. */
async function openOnDisk(page: Page, name: string, bytes: Uint8Array) {
  await page.addInitScript((name) => {
    const handle = async (name: string, create = false) =>
      (await navigator.storage.getDirectory()).getFileHandle(name, { create })
    Object.assign(window, {
      __gladofficeDebugHooks: true, // cell() reads the grid through them
      showOpenFilePicker: async () => [await handle(name)],
      showSaveFilePicker: () => handle(`picked-${name}`, true),
    })
  }, name)
  await page.goto('/')
  await page.evaluate(
    async ({ name, bytes }) => {
      const root = await navigator.storage.getDirectory()
      const out = await (await root.getFileHandle(name, { create: true })).createWritable()
      await out.write(new Uint8Array(bytes))
      await out.close()
    },
    { name, bytes: [...bytes] },
  )
  await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
}

/** The bytes of a file on the disk; null when there is none. */
async function onDisk(page: Page, name: string): Promise<Buffer | null> {
  const bytes = await page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory()
    for (;;) {
      const handle = await root.getFileHandle(name).catch(() => null)
      if (!handle) return null
      try {
        return [...new Uint8Array(await (await handle.getFile()).arrayBuffer())]
      } catch (error) {
        // a file the save replaces between its handle and its read: looks again
        if ((error as Error).name !== 'NotReadableError') throw error
      }
    }
  }, name)
  return bytes && Buffer.from(bytes)
}

// a running Save shows its ring in the dot's place: hidden only once the file is written too
const dirty = (page: Page) =>
  page.locator('.tab[aria-selected="true"]').locator('.dirty-dot, .tab-saving')

/** Reverses the open sound and waits for its recovery copy, a WAV whatever the file is. */
async function reverse(page: Page, copy: string) {
  const opened = await editor(page, 'audio')
  await opened.locator('[data-au-effects]').click()
  await opened.getByRole('menuitem', { name: 'Reverse', exact: true }).click()
  await opened.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(dirty(page)).toBeVisible()
  await expect.poll(() => recoveryBytes(page, copy)).not.toBeNull()
}

/** A FLAC PICTURE block (RFC 9639, 8.8): a browser refuses a file whose picture does not parse. */
function pictureBlock(png: Buffer): Uint8Array {
  const u32 = (...values: number[]) => {
    const out = Buffer.alloc(values.length * 4)
    values.forEach((value, i) => out.writeUInt32BE(value, i * 4))
    return out
  }
  const mime = Buffer.from('image/png')
  // front cover, no description, 1 × 1 px at 32 bits, no palette
  return Buffer.concat([u32(3, mime.length), mime, u32(0, 1, 1, 32, 0, png.length), png])
}

test('a FLAC tab restored after a reload saves over the file with its cover and comments', async ({
  page,
}) => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  )
  const tone = Float32Array.from({ length: 48_000 }, (_, i) => Math.sin(i / 20) / 3)
  const flac = withTags(
    encodeFlacFile([tone], 48_000, 16),
    {
      title: 'Talk',
      authors: [
        { name: 'Cy', role: 'composer' },
        { name: 'Ana', role: 'artist' },
      ],
    },
    {
      items: [Uint8Array.of(10, 0, 0, 0, ...enc('GENRE=Folk'))],
      blocks: [{ type: 6, body: pictureBlock(png) }],
    },
  )
  await openOnDisk(page, 'talk.flac', flac)
  await reverse(page, 'talk.wav')

  await page.reload()
  await editor(page, 'audio')
  await expect(dirty(page)).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('talk.flac')
  await fileMenuItem(page, SAVE_ITEM)
  await expect
    .poll(async () => (await onDisk(page, 'talk.flac'))!.equals(Buffer.from(flac)))
    .toBe(false)

  const saved = (await onDisk(page, 'talk.flac'))!
  expect(readFlac(saved).channels[0]![0], 'the reversed sound').toBeCloseTo(tone.at(-1)!, 3)
  for (const tag of ['TITLE=Talk', 'COMPOSER=Cy', 'ARTIST=Ana', 'GENRE=Folk'])
    expect(saved.includes(tag), tag).toBe(true)
  expect(saved.includes(png), 'the cover').toBe(true)
  expect(await onDisk(page, 'picked-talk.flac'), 'no save picker').toBeNull()
})

for (const reloaded of [false, true])
  test(`a mono 22.05 kHz MP3 saves over its file as one, unasked, ${reloaded ? 'after a reload' : 'once it has a recovery copy'}`, async ({
    page,
  }) => {
    await openOnDisk(page, 'memo.mp3', monoMp3)
    await reverse(page, 'memo.wav')
    if (reloaded) {
      await page.reload()
      await editor(page, 'audio')
      await expect(dirty(page)).toBeVisible()
    }
    await fileMenuItem(page, SAVE_ITEM)
    await expect.poll(async () => (await onDisk(page, 'memo.mp3'))!.equals(monoMp3)).toBe(false)
    const saved = (await onDisk(page, 'memo.mp3'))!
    // the first frame's header: MPEG 2, 22.05 kHz, one channel
    expect([saved[1]! & 0x18, saved[2]! & 0x0c, saved[3]! >> 6]).toEqual([0x10, 0, 3])
    expect(mp3Kbps(saved)).toBe(64)
    expect(await onDisk(page, 'picked-memo.mp3'), 'no save picker').toBeNull()
  })

async function rotateAndSave(page: Page) {
  const image = await editor(page, 'image')
  await image.locator('[data-pe-image-menu]').click()
  await image.locator('[data-pe-image-rotation]').hover()
  await image.getByRole('menuitem', { name: 'Rotate 90° right' }).click()
  await expect(dirty(page)).toBeVisible()
  await fileMenuItem(page, SAVE_ITEM)
}

test('a two-page TIFF saves elsewhere and stays as it was', async ({ page }) => {
  const one = encodeTiff({ width: 4, height: 2, data: new Uint8ClampedArray(32).fill(200) })
  // its directory (our writer's files are big-endian) once more at the end, as the next page's
  const read = new DataView(one.buffer, one.byteOffset)
  const first = read.getUint32(4)
  const next = first + 2 + read.getUint16(first) * 12
  const tiff = Buffer.concat([one, one.subarray(first, next + 4)])
  tiff.writeUInt32BE(one.length, next)
  await openOnDisk(page, 'scan.tif', tiff)
  await rotateAndSave(page)
  await expect.poll(async () => (await onDisk(page, 'picked-scan.tif'))?.length ?? 0).not.toBe(0)
  expect((await onDisk(page, 'scan.tif'))!.equals(tiff)).toBe(true)
})

/** A 40 × 20 JPEG whose EXIF turns it by 90° and names its camera, "Kamera". */
async function cameraPhoto(page: Page) {
  await page.goto('/')
  const plain = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(40, 20)
    canvas.getContext('2d')!.fillRect(0, 0, 40, 20)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg' })
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  const exif = Buffer.concat([Buffer.from('Exif\0\0'), exifBlock()])
  const length = Buffer.from([0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255])
  return Buffer.concat([Buffer.from(plain.slice(0, 2)), length, exif, Buffer.from(plain.slice(2))])
}

test('a photo saves over its file with its EXIF, upright', async ({ page }) => {
  const photo = await cameraPhoto(page)
  await openOnDisk(page, 'photo.jpg', photo)
  await rotateAndSave(page)
  await expect.poll(async () => (await onDisk(page, 'photo.jpg'))!.equals(photo)).toBe(false)
  await expect(dirty(page)).toBeHidden()
  const saved = (await onDisk(page, 'photo.jpg'))!
  expect(saved.includes('Kamera')).toBe(true)
  expect(saved.includes(Buffer.from(THUMBNAIL)), 'the old thumbnail').toBe(false)
  expect(await onDisk(page, 'picked-photo.jpg'), 'no save picker').toBeNull()
  // orientation 6 shows the 40 × 20 picture as 20 × 40, and the turn as 40 × 20
  const size = await page.evaluate(
    async (bytes) => {
      const shown = await createImageBitmap(
        new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }),
      )
      return [shown.width, shown.height]
    },
    [...saved],
  )
  expect(size).toEqual([40, 20])
})

// docs/spec/image-editor.md, Recovery copies
test('a layered photo comes back with its layers after a reload and saves over its file, unasked', async ({
  page,
}) => {
  const photo = await cameraPhoto(page)
  await openOnDisk(page, 'photo.jpeg', photo)
  await (await editor(page, 'image')).locator('[data-pe-new-layer]').click()
  await expect(dirty(page)).toBeVisible()
  await expect
    .poll(async () =>
      String.fromCharCode(...((await recoveryBytes(page, 'photo.jpeg')) ?? []).slice(0, 4)),
    )
    .toBe('8BPS')

  await page.reload()
  const image = await editor(page, 'image')
  await expect(image.locator('[data-pe-layer]')).toHaveCount(2)
  await expect(dirty(page)).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('photo.jpeg')
  await fileMenuItem(page, SAVE_ITEM)
  await expect(dirty(page)).toBeHidden()
  const saved = (await onDisk(page, 'photo.jpeg'))!
  expect(saved.equals(photo)).toBe(false)
  expect([saved[0], saved[1], saved.includes('Kamera')]).toEqual([0xff, 0xd8, true])
  expect(await onDisk(page, 'picked-photo.jpeg'), 'no save picker').toBeNull()
})

test('a restored picture says once which adjustment layer came back as pixels', async ({
  page,
}) => {
  await openOnDisk(page, 'photo.jpeg', await cameraPhoto(page))
  const opened = await editor(page, 'image')
  await opened.locator('[data-pe-new-adjustment]').click()
  await opened.locator('[data-pe-adjustment-desaturate]').click()
  await expect(opened.locator('[data-pe-layer]')).toHaveCount(2)
  await expect.poll(() => recoveryBytes(page, 'photo.jpeg')).not.toBeNull()

  await page.reload()
  const image = await editor(page, 'image')
  await expect(image.locator('.pe-notice')).toHaveText(
    'Restored from a recovery copy. These adjustment layers are now pixels: Desaturate',
  )
  await expect(image.locator('[data-pe-layer]')).toHaveCount(2)
})

async function editAndSave(page: Page, name: string, json: string) {
  await page.addInitScript(() => localStorage.setItem('gladoffice.shell.openWith:json', 'sheets'))
  await openOnDisk(page, name, enc(json))
  const sheets = await editor(page, 'sheets')
  await expect.poll(() => cell(sheets, 'B2')).toBe('x')
  await sheets.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type('key')
  await page.keyboard.press('Enter')
  await expect.poll(() => cell(sheets, 'A1')).toBe('key')
  await expect(dirty(page)).toBeVisible()
  await fileMenuItem(page, SAVE_ITEM)
}

test('a JSON list opened in Sheets saves over its file', async ({ page }) => {
  await editAndSave(page, 'List.json', '[{"id":1,"n":"x"}]')
  await expect
    .poll(async () => JSON.parse(String(await onDisk(page, 'List.json'))))
    .toEqual([{ key: 1, n: 'x' }])
  expect(await onDisk(page, 'picked-List.json'), 'no save picker').toBeNull()
})

test('a JSON file with more in it than its table saves elsewhere and stays as it was', async ({
  page,
}) => {
  const json = '{"version":3,"items":[{"id":1,"n":"x"}]}'
  await editAndSave(page, 'Page.json', json)
  const why = 'This file holds more than the sheet shows, so Save asks for a new file.'
  await expect((await editor(page, 'sheets')).getByText(why)).toBeVisible()
  await expect.poll(async () => String(await onDisk(page, 'picked-Page.json'))).toContain('"key"')
  expect(String(await onDisk(page, 'Page.json'))).toBe(json)
})

// docs/spec/conversions.md, 11, A signed file
test('an edited signed deck says its signature ends, saves elsewhere without it and stays as it was', async ({
  page,
}) => {
  const parts = unzipSync(readFileSync(join(repoRoot, 'fixtures/blank/blank.pptx')))
  const part = (path: string, end: string, more: string) => {
    parts[path] = strToU8(strFromU8(parts[path]!).replace(end, more + end))
  }
  const package2006 = 'http://schemas.openxmlformats.org/package/2006/relationships'
  part(
    '[Content_Types].xml',
    '</Types>',
    '<Default Extension="sigs" ContentType="application/vnd.openxmlformats-package.digital-signature-origin"/>',
  )
  part(
    '_rels/.rels',
    '</Relationships>',
    `<Relationship Id="rIdSig" Type="${package2006}/digital-signature/origin" Target="_xmlsignatures/origin.sigs"/>`,
  )
  const signed = Buffer.from(zipSync({ ...parts, '_xmlsignatures/origin.sigs': new Uint8Array() }))
  await openOnDisk(page, 'Deck.pptx', signed)
  const slides = await editor(page, 'slides')
  await slides.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await slides.locator('[data-insert-table]').click()
  await expect(dirty(page)).toBeVisible()
  await fileMenuItem(page, SAVE_ITEM)
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).toContainText('Editing this file ends its digital signature.')
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await onDisk(page, 'picked-Deck.pptx'))?.length ?? 0).not.toBe(0)
  const saved = unzipSync((await onDisk(page, 'picked-Deck.pptx'))!)
  expect(Object.keys(saved).filter((name) => name.startsWith('_xmlsignatures/'))).toEqual([])
  expect(strFromU8(saved['_rels/.rels']!)).not.toContain('digital-signature')
  expect(strFromU8(saved['ppt/slides/slide1.xml']!)).toContain('<a:tbl>')
  expect((await onDisk(page, 'Deck.pptx'))!.equals(signed)).toBe(true)
})
