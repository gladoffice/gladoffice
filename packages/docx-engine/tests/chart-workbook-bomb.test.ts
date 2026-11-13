// SPDX-License-Identifier: Apache-2.0
// The chart workbook embedded in a docx passes the zip-bomb gate (security review
// 2026-11-13). Its own file, so the process's peak memory is this test's.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { patchChartWorkbookXlsxBase64 } from '../src/index'

describe('the chart workbook passes the zip-bomb gate', () => {
  it('a chart workbook whose sheet inflates past its declared size is left alone', async () => {
    // 300 MB of spaces (300 KB packed) declaring 64 bytes, in an otherwise ordinary workbook
    const { createDeflateRaw } = await import('node:zlib')
    const zip = new JSZip()
    zip.file('xl/worksheets/sheet1.xml', 'x', { compression: 'DEFLATE', createFolders: false })
    const small = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
    // swap the one entry's data for the bomb's, keeping the headers' sizes at 64
    // deflated a megabyte at a time, so the test itself never holds 300 MB
    const deflate = createDeflateRaw({ level: 9 })
    const parts: Buffer[] = []
    deflate.on('data', (chunk: Buffer) => parts.push(chunk))
    const done = new Promise((resolve) => deflate.on('end', resolve))
    const block = Buffer.alloc(1 << 20, 0x20)
    for (let i = 0; i < 300; i++)
      if (!deflate.write(block)) await new Promise((r) => deflate.once('drain', r))
    deflate.end()
    await done
    const packed = new Uint8Array(Buffer.concat(parts))
    const bytes = rezip(small, packed)
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    // the process's peak resident memory (this file runs in its own process)
    const before = process.resourceUsage().maxRSS * 1024
    const result = await patchChartWorkbookXlsxBase64(
      btoa(binary),
      ['A'],
      [{ name: 'S', values: [1] }],
    )
    expect(result).toBeNull()
    expect(process.resourceUsage().maxRSS * 1024 - before).toBeLessThan(150 * 1024 * 1024)
  }, 60_000)
})

/** a one-entry zip `small` with its entry's data replaced by `data` (sizes declared 64) */
function rezip(small: Uint8Array, data: Uint8Array): Uint8Array {
  const view = new DataView(small.buffer, small.byteOffset, small.byteLength)
  const nameLen = view.getUint16(26, true)
  const extraLen = view.getUint16(28, true)
  const oldSize = view.getUint32(18, true)
  const head = small.slice(0, 30 + nameLen + extraLen)
  const tail = small.slice(30 + nameLen + extraLen + oldSize)
  const out = new Uint8Array(head.length + data.length + tail.length)
  out.set(head)
  out.set(data, head.length)
  out.set(tail, head.length + data.length)
  const v = new DataView(out.buffer)
  v.setUint32(18, data.length, true)
  v.setUint32(22, 64, true)
  const cd = head.length + data.length
  v.setUint32(cd + 20, data.length, true)
  v.setUint32(cd + 24, 64, true)
  // the end record: the directory starts later now
  v.setUint32(out.length - 22 + 16, cd, true)
  return out
}
