// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { crc32, deflateSync } from 'node:zlib'
import { test } from 'node:test'
import {
  alignTokens,
  fileScores,
  inkF1,
  matchSize,
  paperLevel,
  parseBbox,
  readPngGray,
  scorePage,
  layoutScore,
  ssimGray,
  textScores,
} from '../score.mjs'

/** A PNG of `width` x `height` with `channels` interleaved bytes per pixel, one filter type per row. */
function png(width, height, channels, pixel, filterOf = () => 0) {
  const type = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels]
  const stride = width * channels
  const rows = []
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const line = Buffer.alloc(stride)
    for (let x = 0; x < width; x++)
      for (let c = 0; c < channels; c++) line[x * channels + c] = pixel(x, y, c)
    const filter = filterOf(y)
    const out = Buffer.alloc(stride + 1)
    out[0] = filter
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0
      const b = prev[i]
      const c = i >= channels ? prev[i - channels] : 0
      let predictor = 0
      if (filter === 1) predictor = a
      else if (filter === 2) predictor = b
      else if (filter === 3) predictor = (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      out[i + 1] = (line[i] - predictor) & 255
    }
    rows.push(out)
    prev = line
  }
  const chunk = (name, data) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(name, 4, 'latin1')
    const tail = Buffer.alloc(4)
    tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
    return Buffer.concat([head, data, tail])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = type
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** a grey page of `width` x `height`: white, with the given dark rectangles */
function page(width, height, boxes = []) {
  const gray = new Uint8Array(width * height).fill(255)
  for (const [x0, y0, x1, y1] of boxes)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) gray[y * width + x] = 0
  return { width, height, gray }
}

test('readPngGray reads every filter type and the colour types', () => {
  const value = (x, y) => (x * 7 + y * 13) % 256
  for (const channels of [1, 3, 4]) {
    const buf = png(
      9,
      7,
      channels,
      (x, y, c) => (channels === 4 && c === 3 ? 255 : value(x, y)),
      (y) => y % 5,
    )
    const { width, height, gray } = readPngGray(buf)
    assert.equal(width, 9)
    assert.equal(height, 7)
    for (let y = 0; y < 7; y++)
      for (let x = 0; x < 9; x++)
        assert.ok(Math.abs(gray[y * 9 + x] - value(x, y)) <= 1, `${channels} channels at ${x},${y}`)
  }
})

test('readPngGray lays transparency on white and refuses what it cannot read', () => {
  const half = png(2, 2, 4, (x, y, c) => (c === 3 ? 0 : 0))
  assert.deepEqual([...readPngGray(half).gray], [255, 255, 255, 255])
  assert.throws(
    () => readPngGray(Buffer.from('not a png at all, not a png at all....')),
    /not a PNG/,
  )
})

test('ssimGray: equal pages score 1 and a moved line less', () => {
  const a = page(64, 64, [[8, 8, 56, 12]])
  assert.equal(ssimGray(a.gray, a.gray, 64, 64), 1)
  const b = page(64, 64, [[8, 24, 56, 28]])
  const ssim = ssimGray(a.gray, b.gray, 64, 64)
  assert.ok(ssim < 0.95 && ssim > 0.5, String(ssim))
})

test('layoutScore: same places 1, nearby high, elsewhere or missing low, blank pages 1', () => {
  const lines = [
    [16, 20, 144, 28],
    [16, 40, 144, 48],
  ]
  const a = page(160, 200, lines)
  assert.equal(layoutScore(a.gray, a.gray, 160, 200), 1)
  const nearby = layoutScore(
    a.gray,
    page(160, 200, [
      [16, 24, 144, 32],
      [16, 44, 144, 52],
    ]).gray,
    160,
    200,
  )
  const elsewhere = layoutScore(
    a.gray,
    page(160, 200, [
      [16, 140, 144, 148],
      [16, 160, 144, 168],
    ]).gray,
    160,
    200,
  )
  assert.ok(nearby > 0.6 && nearby < 1, String(nearby))
  assert.ok(elsewhere < 0.1, String(elsewhere))
  const blank = page(160, 200)
  assert.equal(layoutScore(blank.gray, blank.gray, 160, 200), 1)
  assert.equal(layoutScore(a.gray, blank.gray, 160, 200), 0)
})

test('inkF1 forgives a small shift and not a large one', () => {
  const a = page(100, 100, [[10, 40, 90, 44]])
  assert.ok(inkF1(a.gray, page(100, 100, [[10, 42, 90, 46]]).gray, 100, 100).f1 > 0.99)
  assert.ok(inkF1(a.gray, page(100, 100, [[10, 60, 90, 64]]).gray, 100, 100).f1 < 0.1)
  const blank = page(100, 100)
  assert.equal(inkF1(blank.gray, blank.gray, 100, 100).f1, 1)
  assert.equal(inkF1(a.gray, blank.gray, 100, 100).f1, 0)
})

test('matchSize pads or crops a pixel or two, and resizes another paper', () => {
  const src = page(10, 10, [[0, 0, 10, 10]])
  const padded = matchSize(src, 11, 10)
  assert.equal(padded.resized, false)
  assert.equal(padded.gray[10], 255)
  assert.equal(matchSize(src, 9, 10).resized, false)
  const resized = matchSize(src, 20, 30)
  assert.equal(resized.resized, true)
  assert.equal(resized.gray.length, 600)
})

test('scorePage and fileScores: a missing page costs a whole page', () => {
  const a = page(160, 200, [
    [16, 20, 144, 28],
    [16, 40, 144, 48],
  ])
  assert.equal(scorePage(a, a).layout, 1)
  const moved = scorePage(a, page(160, 200, [[16, 120, 144, 128]]))
  assert.ok(moved.layout < 0.2, String(moved.layout))
  const scores = fileScores([{ ssim: 1, layout: 1, inkF1: 1 }, null])
  assert.equal(scores.score, 0.5)
  assert.equal(scores.worstPage, 2)
  assert.equal(fileScores([]).score, null)
})

test('a tinted paper is whitened for the scores and reported, not scored', () => {
  const text = [
    [16, 20, 144, 28],
    [16, 40, 144, 48],
  ]
  const white = page(160, 200, text)
  const tinted = { ...white, gray: white.gray.map((v) => (v === 255 ? 140 : v)) }
  assert.equal(paperLevel(tinted.gray), 140)
  const scored = scorePage(white, tinted)
  assert.equal(scored.layout, 1)
  assert.deepEqual(scored.paper, [255, 140])
  assert.equal(scorePage(white, white).paper, undefined)
})

test('parseBbox reads pages and words in pixels at the dpi', () => {
  const html = `<doc><page width="612.000000" height="792.000000">
    <word xMin="72.000000" yMin="72.000000" xMax="100.000000" yMax="84.000000">Hello</word>
    <word xMin="110.000000" yMin="72.000000" xMax="140.000000" yMax="84.000000">Ünï&amp;co</word>
  </page><page width="612.000000" height="792.000000"></page></doc>`
  const pages = parseBbox(html, 96)
  assert.equal(pages.length, 2)
  assert.deepEqual([pages[0].width, pages[0].height], [816, 1056])
  assert.deepEqual(
    pages[0].words.map((w) => w.t),
    ['hello', 'ünï&co'],
  )
  assert.equal(pages[0].words[0].x, 96)
  assert.equal(pages[0].words[0].y, 104)
  assert.equal(pages[1].words.length, 0)
})

test('alignTokens matches in order across inserts and deletes, by table and by anchors', () => {
  const a = 'the quick brown fox jumps over the lazy dog'.split(' ')
  const b = 'the quick red brown fox leaps over the the lazy dog'.split(' ')
  for (const limit of [4_000_000, 0]) {
    const pairs = alignTokens(a, b, limit)
    for (const [i, j] of pairs) assert.equal(a[i], b[j])
    for (let k = 1; k < pairs.length; k++)
      assert.ok(pairs[k][0] > pairs[k - 1][0] && pairs[k][1] > pairs[k - 1][1])
    assert.ok(pairs.length >= 7, `limit ${limit}: ${pairs.length}`)
  }
  assert.deepEqual(alignTokens([], ['a']), [])
  assert.equal(alignTokens(['a', 'a', 'a'], ['a', 'a', 'a']).length, 3)
})

test('alignTokens handles a long text with a few edits quickly', () => {
  const a = Array.from({ length: 20_000 }, (_, i) => `w${i % 997}x${i}`)
  const b = a.filter((_, i) => i % 211 !== 0)
  b.splice(5000, 0, 'inserted', 'words')
  const t0 = Date.now()
  const pairs = alignTokens(a, b)
  // Hang guard: a full 20,000 × 20,000 table is 400 million cells
  assert.ok(Date.now() - t0 < 2000)
  assert.ok(pairs.length >= a.length - 100)
})

test('textScores: recall, page agreement and offsets', () => {
  const word = (t, page, x, y) => ({ t, page, x, y })
  const reference = [
    word('a', 0, 100, 100),
    word('b', 0, 150, 100),
    word('c', 1, 100, 100),
    word('d', 1, 150, 100),
  ]
  const ours = [
    word('a', 0, 104, 103),
    word('b', 0, 152, 100),
    word('c', 0, 100, 900),
    word('x', 1, 0, 0),
  ]
  const scores = textScores(reference, ours)
  assert.equal(scores.loWords, 4)
  assert.equal(scores.matched, 3)
  assert.equal(scores.recall, 0.75)
  assert.equal(scores.samePage, 0.6667)
  assert.equal(scores.dxMed, 4)
  assert.equal(scores.dyMed, 3)
  assert.equal(textScores([], []).recall, null)
})
