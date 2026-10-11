// SPDX-License-Identifier: Apache-2.0
/** Shared bounds for untrusted embedded-font data. */
export const MTX_MAX_BYTES = 32 * 1024 * 1024

export function requireMtx(condition: boolean): asserts condition {
  if (!condition) throw new Error('Invalid or unsupported MicroType Express font')
}

export class MtxReader {
  position = 0
  readonly view: DataView

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  take(length: number): Uint8Array {
    requireMtx(Number.isInteger(length) && length >= 0 && length <= this.remaining)
    const start = this.position
    this.position += length
    return this.bytes.subarray(start, this.position)
  }

  get remaining(): number {
    return this.bytes.length - this.position
  }

  u8(): number {
    requireMtx(this.remaining >= 1)
    return this.bytes[this.position++]
  }

  u16(): number {
    requireMtx(this.remaining >= 2)
    const value = this.view.getUint16(this.position)
    this.position += 2
    return value
  }

  i16(): number {
    const value = this.u16()
    return value >= 0x8000 ? value - 0x10000 : value
  }

  u32(): number {
    requireMtx(this.remaining >= 4)
    const value = this.view.getUint32(this.position)
    this.position += 4
    return value
  }

  ushort255(): number {
    const code = this.u8()
    if (code === 253) return this.u16()
    if (code === 254) return this.u8() + 506
    if (code === 255) return this.u8() + 253
    return code
  }

  short255(): number {
    let code = this.u8()
    if (code === 253) return this.i16()
    const sign = code === 250 ? -1 : 1
    if (sign < 0) code = this.u8()
    requireMtx(code < 250 || code === 254 || code === 255)
    const value = code === 254 ? this.u8() + 500 : code === 255 ? this.u8() + 250 : code
    return sign * value
  }
}

export class MtxWriter {
  private bytes = new Uint8Array(256)
  length = 0

  private reserve(extra: number): void {
    requireMtx(extra >= 0 && extra <= MTX_MAX_BYTES - this.length)
    if (this.length + extra <= this.bytes.length) return
    const replacement = new Uint8Array(
      Math.min(MTX_MAX_BYTES, Math.max(this.bytes.length * 2, this.length + extra)),
    )
    replacement.set(this.bytes)
    this.bytes = replacement
  }

  u8(value: number): void {
    requireMtx(Number.isInteger(value) && value >= 0 && value <= 255)
    this.reserve(1)
    this.bytes[this.length++] = value
  }

  u16(value: number): void {
    requireMtx(Number.isInteger(value) && value >= 0 && value <= 0xffff)
    this.reserve(2)
    this.bytes[this.length++] = value >>> 8
    this.bytes[this.length++] = value & 255
  }

  i16(value: number): void {
    requireMtx(Number.isInteger(value) && value >= -32768 && value <= 32767)
    this.u16(value & 0xffff)
  }

  u32(value: number): void {
    requireMtx(Number.isInteger(value) && value >= 0 && value <= 0xffffffff)
    this.u16(value >>> 16)
    this.u16(value & 0xffff)
  }

  append(bytes: Uint8Array): void {
    this.reserve(bytes.length)
    this.bytes.set(bytes, this.length)
    this.length += bytes.length
  }

  align(alignment: number): void {
    while (this.length % alignment) this.u8(0)
  }

  finish(): Uint8Array {
    return this.bytes.slice(0, this.length)
  }
}

export class MtxBits {
  position = 0

  constructor(
    readonly bytes: Uint8Array,
    readonly leastSignificantFirst = false,
  ) {}

  bit(): number {
    requireMtx(this.position < this.bytes.length * 8)
    const shift = this.leastSignificantFirst ? this.position % 8 : 7 - (this.position % 8)
    return (this.bytes[this.position++ >>> 3] >>> shift) & 1
  }

  value(count: number): number {
    let value = 0
    for (let i = 0; i < count; i++) value = value * 2 + this.bit()
    return value
  }

  magnitude(): number {
    let magnitude = 0
    while (this.bit()) {
      magnitude++
      requireMtx(magnitude <= 0xffff)
    }
    return magnitude === 0 || this.bit() === 0 ? magnitude : -magnitude
  }

  finish(): void {
    requireMtx(this.bytes.length * 8 - this.position < 8)
    while (this.position < this.bytes.length * 8) requireMtx(this.bit() === 0)
  }
}
