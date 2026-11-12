// SPDX-License-Identifier: Apache-2.0
// The hex viewer's reader for the agent (docs/spec/viewers.md, AI).
import { expect, test } from 'vitest'
import { hexReader } from '../src/reader'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

test('the reader describes the file and reads each part', async () => {
  // a PNG signature, then 40 bytes of "A": three rows, the last one half full
  const bytes = new Uint8Array([...PNG, ...new Array<number>(40).fill(0x41)])
  const reader = hexReader(bytes)
  expect(await reader.info()).toEqual({ size: 48, type: 'PNG', parts: ['info', 'bytes:<offset>'] })
  expect(await reader.read({ part: 'info', limit: 20_000 })).toEqual({
    data: { size: 48, type: 'PNG' },
  })
  expect(await reader.read({ limit: 20_000 })).toEqual({ data: { size: 48, type: 'PNG' } })

  const all = (await reader.read({ part: 'bytes:0', limit: 20_000 })).text!
  const rows = all.split('\n')
  expect(rows).toHaveLength(3)
  expect(rows[0]).toBe(
    '00000000  89 50 4e 47 0d 0a 1a 0a  41 41 41 41 41 41 41 41  |.PNG....AAAAAAAA|',
  )
  expect(rows[2]!.startsWith('00000020  41 41')).toBe(true)
  expect(all).not.toContain('more:')

  // an offset inside a row starts at that row
  const from = (await reader.read({ part: 'bytes:20', limit: 20_000 })).text!
  expect(from.split('\n')[0]!.startsWith('00000010  ')).toBe(true)
  expect(from.split('\n')).toHaveLength(2)

  // a small limit cuts between rows and says where the rest starts
  const cut = (await reader.read({ part: 'bytes:0', limit: 120 })).text!
  expect(cut.split('\n')[0]!.startsWith('00000000  ')).toBe(true)
  expect(cut.endsWith('… more: bytes:16')).toBe(true)
})

test('an offset past the end or not a number is refused with the parts', async () => {
  const reader = hexReader(new Uint8Array(PNG))
  await expect(reader.read({ part: 'bytes:8', limit: 20_000 })).rejects.toThrow(/past the end/)
  await expect(reader.read({ part: 'bytes:999999', limit: 20_000 })).rejects.toThrow(/8 bytes/)
  for (const part of ['bytes:abc', 'bytes:-1', 'bytes:', 'bytes:0x10', 'rows'])
    await expect(reader.read({ part, limit: 20_000 }), part).rejects.toThrow(
      /the parts are info, bytes:<offset>/,
    )
})
