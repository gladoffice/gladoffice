// SPDX-License-Identifier: Apache-2.0
// A lossless WebP stays lossless on the command line (docs/spec/image-editor.md, AI → CLI and
// MCP, Out), with a stand-in for the local browser, which decodes WebP and writes lossy WebP.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { webpLossless } from '@gladoffice/image-editor/formats/webp-lossless'
import { run, tempDir } from './helpers'

const picture = {
  width: 2,
  height: 2,
  data: Uint8ClampedArray.from({ length: 16 }, (_, i) => (i % 4 === 3 ? 255 : i * 9)),
}
/** a WebP with one empty lossy chunk */
const lossyWebp = () => new Uint8Array(Buffer.from('RIFF\x0c\0\0\0WEBPVP8 \0\0\0\0', 'latin1'))

vi.mock('../src/formats/image-browser', async (original) => ({
  ...(await original<object>()),
  pictureBrowser: () => ({
    decode: async () => ({ ...picture, data: picture.data.slice() }),
    encode: async () => lossyWebp(),
    close: async () => {},
  }),
}))

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }

it('image apply keeps a lossless WebP lossless, unless --quality asks for a lossy one', async () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'exact.webp'), webpLossless(picture))
  writeFileSync(join(dir, 'lossy.webp'), lossyWebp())
  const written = async (name: string, ...flags: string[]) => {
    const out = join(dir, `${name}${flags.join('')}-out.webp`)
    const argv = ['image', 'apply', join(dir, `${name}.webp`), '--out', out, ...flags, '--json']
    const r = await run(argv, { cwd: dir, env })
    expect(r.code, r.stdout).toBe(0)
    return [readFileSync(out).toString('latin1', 12, 16), JSON.parse(r.stdout).detail.saved]
  }
  expect(await written('exact')).toEqual(['VP8L', { format: 'WebP', lossless: true }])
  expect(await written('exact', '--quality', '80')).toEqual([
    'VP8 ',
    { format: 'WebP', quality: 80 },
  ])
  expect(await written('lossy')).toEqual(['VP8 ', { format: 'WebP', quality: 90 }])
})
