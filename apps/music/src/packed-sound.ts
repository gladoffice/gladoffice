// SPDX-License-Identifier: Apache-2.0

const BLOCK = 1024
const STEPS = 32_767

/**
 * One channel in 16 bits a sample, for a long piece (docs/spec/music/editor.md, Progressive
 * playback), with the part of a `Float32Array` the player uses. Each block of 1,024 samples is
 * scaled by its own peak: soft passages keep their detail and nothing clips.
 */
export class PackedSound {
  private readonly data: Int16Array
  private readonly peaks: Float32Array

  constructor(readonly length: number) {
    this.data = new Int16Array(length)
    this.peaks = new Float32Array(Math.ceil(length / BLOCK))
  }

  set(samples: Float32Array, from = 0): void {
    const to = from + samples.length
    for (let a = from - (from % BLOCK); a < to; a += BLOCK) {
      const b = Math.min(a + BLOCK, this.length)
      let block = samples.subarray(Math.max(0, a - from), b - from)
      if (a < from || b > to) {
        // the rest of a block written in part is scaled again with it
        const whole = this.slice(a, b)
        whole.set(block, Math.max(0, from - a))
        block = whole
      }
      let peak = 0
      for (const x of block) if (Math.abs(x) > peak) peak = Math.abs(x)
      this.peaks[a / BLOCK] = peak
      const scale = peak ? STEPS / peak : 0
      for (let i = 0; i < block.length; i++) this.data[a + i] = Math.round(block[i]! * scale)
    }
  }

  slice(from = 0, to = this.length): Float32Array {
    const out = new Float32Array(to - from)
    for (let i = 0; i < out.length; i++)
      out[i] = (this.data[from + i]! * this.peaks[Math.floor((from + i) / BLOCK)]!) / STEPS
    return out
  }
}
