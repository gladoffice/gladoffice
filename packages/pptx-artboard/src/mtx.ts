// SPDX-License-Identifier: Apache-2.0
import { MTX_MAX_BYTES, requireMtx } from './mtx-binary'
import { decodeCtf } from './mtx-ctf'
import { decodeLzcomp } from './mtx-lzcomp'

/** Decode an EOT's already de-obfuscated MTX payload without browser or network access. */
export function decodeMtx(bytes: Uint8Array): Uint8Array | null {
  try {
    requireMtx(bytes.length >= 10 && bytes.length <= MTX_MAX_BYTES && bytes[0] === 3)
    const u24 = (offset: number) =>
      bytes[offset] * 0x10000 + bytes[offset + 1] * 256 + bytes[offset + 2]
    const copyLimit = u24(1)
    const second = u24(4)
    const third = u24(7)
    requireMtx(second > 10 && third > second && third < bytes.length)
    const font = decodeLzcomp(bytes.subarray(10, second), copyLimit)
    const push = decodeLzcomp(bytes.subarray(second, third), copyLimit, MTX_MAX_BYTES - font.length)
    const code = decodeLzcomp(
      bytes.subarray(third),
      copyLimit,
      MTX_MAX_BYTES - font.length - push.length,
    )
    return decodeCtf(font, push, code)
  } catch {
    return null
  }
}
