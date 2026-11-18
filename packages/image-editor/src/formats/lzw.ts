// SPDX-License-Identifier: Apache-2.0
// TIFF's LZW (TIFF 6.0, section 13), our own encoder for TIFF out (docs/spec/image-editor.md,
// Save options): codes of 9 to 12 bits written high bit first, a Clear code first and when
// the table is full, the code width growing one code early as libtiff's encoder does.

const CLEAR = 256
const EOI = 257
/** libtiff's CODE_MAX - 1: the table is full and starts again */
const FULL = 4094

// the table, kept between strips: a string's code is codes[prefix << 8 | byte], valid while
// its stamp is the current table's (a new strip and a Clear start a new one)
let codes: Uint16Array | undefined
let stamps: Uint32Array | undefined
let round = 0

/** one strip, LZW-coded */
export function lzw(input: Uint8Array): Uint8Array {
  codes ??= new Uint16Array(4096 << 8)
  stamps ??= new Uint32Array(4096 << 8)
  const [code, stamp] = [codes, stamps]
  let out = new Uint8Array(Math.max(64, input.length >> 1))
  let length = 0
  let bits = 0
  let held = 0
  let width = 9
  const put = (code: number) => {
    held = (held << width) | code
    bits += width
    while (bits >= 8) {
      bits -= 8
      if (length === out.length) {
        const grown = new Uint8Array(out.length * 2)
        grown.set(out)
        out = grown
      }
      out[length++] = (held >>> bits) & 0xff
    }
    held &= (1 << bits) - 1
  }
  round++
  let next = 258
  /** after a code is added: the width grows, or a full table is cleared */
  const added = () => {
    next++
    if (next === FULL) {
      put(CLEAR)
      width = 9
      next = 258
      round++
    } else if (next > (1 << width) - 1) width++
  }
  put(CLEAR)
  if (input.length) {
    let omega = input[0]!
    for (let i = 1; i < input.length; i++) {
      const k = input[i]!
      const key = (omega << 8) | k
      if (stamp[key] === round) {
        omega = code[key]!
        continue
      }
      put(omega)
      code[key] = next
      stamp[key] = round
      added()
      omega = k
    }
    put(omega)
    added()
  }
  put(EOI)
  const tail = bits ? [(held << (8 - bits)) & 0xff] : []
  const done = new Uint8Array(length + tail.length)
  done.set(out.subarray(0, length))
  done.set(tail, length)
  return done
}
