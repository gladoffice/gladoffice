// SPDX-License-Identifier: Apache-2.0
/**
 * The ZP coder (the "Z'-Coder"), DjVu's binary adaptive arithmetic decoder, written from the
 * public DjVu 3 specification (Lizardtech, November 2005), Appendix 3: Figures 1 and 2 and
 * Table 9. Every other DjVu coder (BZZ, JB2, IW44) sits on top of it.
 *
 * Three details differ from the figures as printed; each was settled by decoding streams the
 * reference encoder wrote (docs/spec/viewers.md, DjVu, As built): the MPS is decoded when
 * C >= Z (not C > Z); an MPS moves the context to its next state only when it renormalizes
 * (Z >= 0x8000, the "fence" of the Z-Coder paper by Bottou, Howard and Bengio, 1998) and
 * A >= theta; and BZZ's pass-through split point is 0x8000 + A/2 (IW44's is the printed 0x8000 + 3A/8).
 */

/* Table 9 of the specification: for each probability state k, the interval reduction on an
 * MPS (P), the MPS update threshold (T, zero from state 83 on), the next state after an MPS
 * update (U) and the next state after an LPS (L). The printed table is a transcription with a
 * few unreadable cells; those were restored from the table's MPS/LPS mirror symmetry (state 163
 * has the increment of its mirror, 102: 0x0117) and checked against the reference encoder. */
const P = [
  0x8000, 0x8000, 0x8000, 0x6bbd, 0x6bbd, 0x5d45, 0x5d45, 0x51b9, 0x51b9, 0x4813, 0x4813, 0x3fd5,
  0x3fd5, 0x38b1, 0x38b1, 0x3275, 0x3275, 0x2cfd, 0x2cfd, 0x2825, 0x2825, 0x23ab, 0x23ab, 0x1f87,
  0x1f87, 0x1bbb, 0x1bbb, 0x1845, 0x1845, 0x1523, 0x1523, 0x1253, 0x1253, 0x0fcf, 0x0fcf, 0x0d95,
  0x0d95, 0x0b9d, 0x0b9d, 0x09e3, 0x09e3, 0x0861, 0x0861, 0x0711, 0x0711, 0x05f1, 0x05f1, 0x04f9,
  0x04f9, 0x0425, 0x0425, 0x0371, 0x0371, 0x02d9, 0x02d9, 0x0259, 0x0259, 0x01ed, 0x01ed, 0x0193,
  0x0193, 0x0149, 0x0149, 0x010b, 0x010b, 0x00d5, 0x00d5, 0x00a5, 0x00a5, 0x007b, 0x007b, 0x0057,
  0x0057, 0x003b, 0x003b, 0x0023, 0x0023, 0x0013, 0x0013, 0x0007, 0x0007, 0x0001, 0x0001, 0x5695,
  0x24ee, 0x8000, 0x0d30, 0x481a, 0x0481, 0x3579, 0x017a, 0x24ef, 0x007b, 0x1978, 0x0028, 0x10ca,
  0x000d, 0x0b5d, 0x0034, 0x078a, 0x00a0, 0x050f, 0x0117, 0x0358, 0x01ea, 0x0234, 0x0144, 0x0173,
  0x0234, 0x00f5, 0x0353, 0x00a1, 0x05c5, 0x011a, 0x03cf, 0x01aa, 0x0285, 0x0286, 0x01ab, 0x03d3,
  0x011a, 0x05c5, 0x00ba, 0x08ad, 0x007a, 0x0ccc, 0x01eb, 0x1302, 0x02e6, 0x1b81, 0x045e, 0x24ef,
  0x0690, 0x2865, 0x09de, 0x3987, 0x0dc8, 0x2c99, 0x10ca, 0x3b5f, 0x0b5d, 0x5695, 0x078a, 0x8000,
  0x050f, 0x24ee, 0x0358, 0x0d30, 0x0234, 0x0481, 0x0173, 0x017a, 0x00f5, 0x007b, 0x00a1, 0x0028,
  0x011a, 0x000d, 0x01aa, 0x0034, 0x0286, 0x00a0, 0x03d3, 0x0117, 0x05c5, 0x01ea, 0x08ad, 0x0144,
  0x0ccc, 0x0234, 0x1302, 0x0353, 0x1b81, 0x05c5, 0x24ef, 0x03cf, 0x2b74, 0x0285, 0x201d, 0x01ab,
  0x1715, 0x011a, 0x0fb7, 0x00ba, 0x0a67, 0x01eb, 0x06e7, 0x02e6, 0x0496, 0x045e, 0x030d, 0x0690,
  0x0206, 0x09de, 0x0155, 0x0dc8, 0x00e1, 0x2b74, 0x0094, 0x201d, 0x0188, 0x1715, 0x0252, 0x0fb7,
  0x0383, 0x0a67, 0x0547, 0x06e7, 0x07e2, 0x0496, 0x0bc0, 0x030d, 0x1178, 0x0206, 0x19da, 0x0155,
  0x24ef, 0x00e1, 0x320e, 0x0094, 0x432a, 0x0188, 0x447d, 0x0252, 0x5ece, 0x0383, 0x8000, 0x0547,
  0x481a, 0x07e2, 0x3579, 0x0bc0, 0x24ef, 0x1178, 0x1978, 0x19da, 0x2865, 0x24ef, 0x3987, 0x320e,
  0x2c99, 0x432a, 0x3b5f, 0x447d, 0x5695, 0x5ece, 0x8000, 0x8000, 0x5695, 0x481a, 0x481a,
]
const T = [
  0x0000, 0x0000, 0x0000, 0x10a5, 0x10a5, 0x1f28, 0x1f28, 0x2bd3, 0x2bd3, 0x36e3, 0x36e3, 0x408c,
  0x408c, 0x48fd, 0x48fd, 0x505d, 0x505d, 0x56d0, 0x56d0, 0x5c71, 0x5c71, 0x615b, 0x615b, 0x65a5,
  0x65a5, 0x6962, 0x6962, 0x6ca2, 0x6ca2, 0x6f74, 0x6f74, 0x71e6, 0x71e6, 0x7404, 0x7404, 0x75d6,
  0x75d6, 0x7768, 0x7768, 0x78c2, 0x78c2, 0x79ea, 0x79ea, 0x7ae7, 0x7ae7, 0x7bbe, 0x7bbe, 0x7c75,
  0x7c75, 0x7d0f, 0x7d0f, 0x7d91, 0x7d91, 0x7dfe, 0x7dfe, 0x7e5a, 0x7e5a, 0x7ea6, 0x7ea6, 0x7ee6,
  0x7ee6, 0x7f1a, 0x7f1a, 0x7f45, 0x7f45, 0x7f6b, 0x7f6b, 0x7f8d, 0x7f8d, 0x7faa, 0x7faa, 0x7fc3,
  0x7fc3, 0x7fd7, 0x7fd7, 0x7fe7, 0x7fe7, 0x7ff2, 0x7ff2, 0x7ffa, 0x7ffa, 0x7fff, 0x7fff,
]
const U = [
  84, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27,
  28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51,
  52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75,
  76, 77, 78, 79, 80, 81, 82, 81, 82, 9, 86, 5, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 82, 99, 76,
  101, 70, 103, 66, 105, 106, 107, 66, 109, 60, 111, 56, 69, 114, 65, 116, 61, 118, 57, 120, 53,
  122, 49, 124, 43, 72, 39, 60, 33, 56, 29, 52, 23, 48, 23, 42, 137, 38, 21, 140, 15, 142, 9, 144,
  141, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 70, 157, 66, 81, 62, 75, 58, 69, 54, 65,
  50, 167, 44, 65, 40, 59, 34, 55, 30, 175, 24, 177, 178, 179, 180, 181, 182, 183, 184, 69, 186, 59,
  188, 55, 190, 51, 192, 47, 194, 41, 196, 37, 198, 199, 72, 201, 62, 203, 58, 205, 54, 207, 50,
  209, 46, 211, 40, 213, 36, 215, 30, 217, 26, 219, 20, 71, 14, 61, 14, 57, 8, 53, 228, 49, 230, 45,
  232, 39, 234, 35, 138, 29, 24, 25, 240, 19, 22, 13, 16, 13, 10, 7, 244, 249, 10, 89, 230,
]
const L = [
  145, 4, 3, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
  25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48,
  49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72,
  73, 74, 75, 76, 77, 78, 79, 80, 85, 226, 6, 176, 143, 138, 141, 112, 135, 104, 133, 100, 129, 98,
  127, 72, 125, 102, 123, 60, 121, 110, 119, 108, 117, 54, 115, 48, 113, 134, 59, 132, 55, 130, 51,
  128, 47, 126, 41, 62, 37, 66, 31, 54, 25, 50, 131, 46, 17, 40, 15, 136, 7, 32, 139, 172, 9, 170,
  85, 168, 248, 166, 247, 164, 197, 162, 95, 160, 173, 158, 165, 156, 161, 60, 159, 56, 71, 52, 163,
  48, 59, 42, 171, 38, 169, 32, 53, 26, 47, 174, 193, 18, 191, 222, 189, 218, 187, 216, 185, 214,
  61, 212, 53, 210, 49, 208, 45, 206, 39, 204, 195, 202, 31, 200, 243, 64, 239, 56, 237, 52, 235,
  48, 233, 44, 231, 38, 229, 34, 227, 28, 225, 22, 223, 16, 221, 220, 63, 8, 55, 224, 51, 2, 47, 87,
  43, 246, 37, 244, 33, 238, 27, 236, 21, 16, 15, 8, 241, 242, 7, 10, 245, 2, 1, 83, 250, 2, 143,
  246,
]

const P_TABLE = Uint16Array.from(P)
const T_TABLE = new Uint16Array(P.length)
T_TABLE.set(T)
const U_TABLE = Uint8Array.from(U)
const L_TABLE = Uint8Array.from(L)

/** Decodes binary decisions from one chunk's bytes; contexts are bytes the caller owns. */
export class ZpDecoder {
  private a = 0
  private c = 0
  private pos: number
  /** Bits read ahead, most significant first, and how many of them are left. */
  private buffer = 0
  private bits = 0

  constructor(
    private readonly data: Uint8Array,
    start = 0,
    private readonly end = data.length,
  ) {
    this.pos = start
    this.c = (this.readByte() << 8) | this.readByte()
  }

  /** Past the end of the chunk every byte reads as 0xff (the specification: missing bits are 1). */
  private readByte(): number {
    return this.pos < this.end ? this.data[this.pos++]! : 0xff
  }

  /** Doubles A and C until A is below 0x8000, feeding C the next code bits. */
  private renormalize(): void {
    // The number of leading one bits of A (16 bits) is the number of doublings.
    const n = Math.clz32(~(this.a << 16))
    if (this.bits < n) {
      this.buffer = ((this.buffer << 8) | this.readByte()) & 0xffffff
      this.bits += 8
      if (this.bits < n) {
        this.buffer = ((this.buffer << 8) | this.readByte()) & 0xffffff
        this.bits += 8
      }
    }
    this.bits -= n
    this.a = (this.a << n) & 0xffff
    this.c = ((this.c << n) | ((this.buffer >>> this.bits) & ((1 << n) - 1))) & 0xffff
  }

  /** Decodes one decision with the context `ctx[i]` (Figure 1). */
  decode(ctx: Uint8Array, i: number): number {
    const k = ctx[i]!
    let z = this.a + P_TABLE[k]!
    const d = 0x6000 + ((z + this.a) >> 2)
    if (z > d) z = d
    if (this.c >= z) {
      // An MPS adapts the state only when it ends behind the fence (it renormalizes).
      if (z >= 0x8000) {
        if (this.a >= T_TABLE[k]!) ctx[i] = U_TABLE[k]!
        this.a = z
        this.renormalize()
      } else this.a = z
      return k & 1
    }
    this.a = this.a + 0x10000 - z
    this.c = this.c + 0x10000 - z
    ctx[i] = L_TABLE[k]!
    this.renormalize()
    return 1 - (k & 1)
  }

  /** Decodes one decision in pass-through mode, with no context (Figure 2; IW44 signs). */
  passThrough(): number {
    return this.split(0x8000 + ((this.a + this.a + this.a) >> 3))
  }

  /**
   * The pass-through mode as BZZ uses it: the same as Figure 2 but with the interval split
   * in the middle (0x8000 + A/2), which is what the reference encoder writes for BZZ.
   */
  passThroughHalf(): number {
    return this.split(0x8000 + (this.a >> 1))
  }

  private split(z: number): number {
    let b: number
    if (this.c >= z) {
      b = 0
      this.a = z
    } else {
      b = 1
      this.a = this.a + 0x10000 - z
      this.c = this.c + 0x10000 - z
    }
    if (this.a >= 0x8000) this.renormalize()
    return b
  }
}

/** The probability tables, for the fixture encoder in tools/ (not for decoding). */
export const ZP_TABLES = { P: P_TABLE, T: T_TABLE, U: U_TABLE, L: L_TABLE }
