// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, ZIP gate: Sheets writes no workbook a fresh open would refuse.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { assertReopens } from '../src/web/reopen-check'

async function declaring(bytes: number) {
  const zip = new JSZip()
  zip.file('xl/workbook.xml', '<workbook/>')
  zip.file('xl/media/big.bin', new Uint8Array(1))
  const view = Buffer.from(await zip.generateAsync({ type: 'uint8array', compression: 'STORE' }))
  const name = Buffer.from('xl/media/big.bin')
  for (let at = 0; at < view.length - 46; at++)
    if (view.readUInt32LE(at) === 0x02014b50 && view.subarray(at + 46).indexOf(name) === 0)
      view.writeUInt32LE(bytes, at + 24)
  return new Uint8Array(view)
}

describe('assertReopens', () => {
  it('refuses a package above the 10,000-part limit', async () => {
    const zip = new JSZip()
    for (let i = 0; i <= 10_000; i++) zip.file(`p/${i}.xml`, '')
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' })
    expect(() => assertReopens(bytes)).toThrow(/10,000-part limit/)
  })

  it('checks only the length of a file that is not a ZIP (.xls)', () => {
    expect(() => assertReopens(new Uint8Array(16), false)).not.toThrow()
  })

  it('refuses a workbook above the 128 MiB file limit', () => {
    expect(() => assertReopens(new Uint8Array(128 * 1024 * 1024 + 1))).toThrow(
      /saved workbook would exceed the browser's 128 MiB input limit/,
    )
  })

  it('refuses a workbook that declares more than 256 MiB expanded', async () => {
    // with the 11 bytes of xl/workbook.xml the total is just at, then just over, the limit
    expect(() => assertReopens(new Uint8Array(0))).not.toThrow()
    const at = await declaring(256 * 1024 * 1024 - 11)
    expect(() => assertReopens(at)).not.toThrow()
    const over = await declaring(256 * 1024 * 1024 - 10)
    expect(() => assertReopens(over)).toThrow(
      /saved workbook would exceed the browser's 256 MiB expanded limit/,
    )
  })
})
