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
const P = [0x8000, 0x8000, 0x8000, 0x6BBD, 0x6BBD, 0x5D45, 0x5D45, 0x51B9, 0x51B9, 0x4813, 0x4813, 0x3FD5, 0x3FD5, 0x38B1, 0x38B1, 0x3275, 0x3275, 0x2CFD, 0x2CFD, 0x2825, 0x2825, 0x23AB, 0x23AB, 0x1F87, 0x1F87, 0x1BBB, 0x1BBB, 0x1845, 0x1845, 0x1523, 0x1523, 0x1253, 0x1253, 0x0FCF, 0x0FCF, 0x0D95, 0x0D95, 0x0B9D, 0x0B9D, 0x09E3, 0x09E3, 0x0861, 0x0861, 0x0711, 0x0711, 0x05F1, 0x05F1, 0x04F9, 0x04F9, 0x0425, 0x0425, 0x0371, 0x0371, 0x02D9, 0x02D9, 0x0259, 0x0259, 0x01ED, 0x01ED, 0x0193, 0x0193, 0x0149, 0x0149, 0x010B, 0x010B, 0x00D5, 0x00D5, 0x00A5, 0x00A5, 0x007B, 0x007B, 0x0057, 0x0057, 0x003B, 0x003B, 0x0023, 0x0023, 0x0013, 0x0013, 0x0007, 0x0007, 0x0001, 0x0001, 0x5695, 0x24EE, 0x8000, 0x0D30, 0x481A, 0x0481, 0x3579, 0x017A, 0x24EF, 0x007B, 0x1978, 0x0028, 0x10CA, 0x000D, 0x0B5D, 0x0034, 0x078A, 0x00A0, 0x050F, 0x0117, 0x0358, 0x01EA, 0x0234, 0x0144, 0x0173, 0x0234, 0x00F5, 0x0353, 0x00A1, 0x05C5, 0x011A, 0x03CF, 0x01AA, 0x0285, 0x0286, 0x01AB, 0x03D3, 0x011A, 0x05C5, 0x00BA, 0x08AD, 0x007A, 0x0CCC, 0x01EB, 0x1302, 0x02E6, 0x1B81, 0x045E, 0x24EF, 0x0690, 0x2865, 0x09DE, 0x3987, 0x0DC8, 0x2C99, 0x10CA, 0x3B5F, 0x0B5D, 0x5695, 0x078A, 0x8000, 0x050F, 0x24EE, 0x0358, 0x0D30, 0x0234, 0x0481, 0x0173, 0x017A, 0x00F5, 0x007B, 0x00A1, 0x0028, 0x011A, 0x000D, 0x01AA, 0x0034, 0x0286, 0x00A0, 0x03D3, 0x0117, 0x05C5, 0x01EA, 0x08AD, 0x0144, 0x0CCC, 0x0234, 0x1302, 0x0353, 0x1B81, 0x05C5, 0x24EF, 0x03CF, 0x2B74, 0x0285, 0x201D, 0x01AB, 0x1715, 0x011A, 0x0FB7, 0x00BA, 0x0A67, 0x01EB, 0x06E7, 0x02E6, 0x0496, 0x045E, 0x030D, 0x0690, 0x0206, 0x09DE, 0x0155, 0x0DC8, 0x00E1, 0x2B74, 0x0094, 0x201D, 0x0188, 0x1715, 0x0252, 0x0FB7, 0x0383, 0x0A67, 0x0547, 0x06E7, 0x07E2, 0x0496, 0x0BC0, 0x030D, 0x1178, 0x0206, 0x19DA, 0x0155, 0x24EF, 0x00E1, 0x320E, 0x0094, 0x432A, 0x0188, 0x447D, 0x0252, 0x5ECE, 0x0383, 0x8000, 0x0547, 0x481A, 0x07E2, 0x3579, 0x0BC0, 0x24EF, 0x1178, 0x1978, 0x19DA, 0x2865, 0x24EF, 0x3987, 0x320E, 0x2C99, 0x432A, 0x3B5F, 0x447D, 0x5695, 0x5ECE, 0x8000, 0x8000, 0x5695, 0x481A, 0x481A]
const T = [0x0000, 0x0000, 0x0000, 0x10A5, 0x10A5, 0x1F28, 0x1F28, 0x2BD3, 0x2BD3, 0x36E3, 0x36E3, 0x408C, 0x408C, 0x48FD, 0x48FD, 0x505D, 0x505D, 0x56D0, 0x56D0, 0x5C71, 0x5C71, 0x615B, 0x615B, 0x65A5, 0x65A5, 0x6962, 0x6962, 0x6CA2, 0x6CA2, 0x6F74, 0x6F74, 0x71E6, 0x71E6, 0x7404, 0x7404, 0x75D6, 0x75D6, 0x7768, 0x7768, 0x78C2, 0x78C2, 0x79EA, 0x79EA, 0x7AE7, 0x7AE7, 0x7BBE, 0x7BBE, 0x7C75, 0x7C75, 0x7D0F, 0x7D0F, 0x7D91, 0x7D91, 0x7DFE, 0x7DFE, 0x7E5A, 0x7E5A, 0x7EA6, 0x7EA6, 0x7EE6, 0x7EE6, 0x7F1A, 0x7F1A, 0x7F45, 0x7F45, 0x7F6B, 0x7F6B, 0x7F8D, 0x7F8D, 0x7FAA, 0x7FAA, 0x7FC3, 0x7FC3, 0x7FD7, 0x7FD7, 0x7FE7, 0x7FE7, 0x7FF2, 0x7FF2, 0x7FFA, 0x7FFA, 0x7FFF, 0x7FFF]
const U = [84, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 81, 82, 9, 86, 5, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 82, 99, 76, 101, 70, 103, 66, 105, 106, 107, 66, 109, 60, 111, 56, 69, 114, 65, 116, 61, 118, 57, 120, 53, 122, 49, 124, 43, 72, 39, 60, 33, 56, 29, 52, 23, 48, 23, 42, 137, 38, 21, 140, 15, 142, 9, 144, 141, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 70, 157, 66, 81, 62, 75, 58, 69, 54, 65, 50, 167, 44, 65, 40, 59, 34, 55, 30, 175, 24, 177, 178, 179, 180, 181, 182, 183, 184, 69, 186, 59, 188, 55, 190, 51, 192, 47, 194, 41, 196, 37, 198, 199, 72, 201, 62, 203, 58, 205, 54, 207, 50, 209, 46, 211, 40, 213, 36, 215, 30, 217, 26, 219, 20, 71, 14, 61, 14, 57, 8, 53, 228, 49, 230, 45, 232, 39, 234, 35, 138, 29, 24, 25, 240, 19, 22, 13, 16, 13, 10, 7, 244, 249, 10, 89, 230]
const L = [145, 4, 3, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 85, 226, 6, 176, 143, 138, 141, 112, 135, 104, 133, 100, 129, 98, 127, 72, 125, 102, 123, 60, 121, 110, 119, 108, 117, 54, 115, 48, 113, 134, 59, 132, 55, 130, 51, 128, 47, 126, 41, 62, 37, 66, 31, 54, 25, 50, 131, 46, 17, 40, 15, 136, 7, 32, 139, 172, 9, 170, 85, 168, 248, 166, 247, 164, 197, 162, 95, 160, 173, 158, 165, 156, 161, 60, 159, 56, 71, 52, 163, 48, 59, 42, 171, 38, 169, 32, 53, 26, 47, 174, 193, 18, 191, 222, 189, 218, 187, 216, 185, 214, 61, 212, 53, 210, 49, 208, 45, 206, 39, 204, 195, 202, 31, 200, 243, 64, 239, 56, 237, 52, 235, 48, 233, 44, 231, 38, 229, 34, 227, 28, 225, 22, 223, 16, 221, 220, 63, 8, 55, 224, 51, 2, 47, 87, 43, 246, 37, 244, 33, 238, 27, 236, 21, 16, 15, 8, 241, 242, 7, 10, 245, 2, 1, 83, 250, 2, 143, 246]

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
  private byte = 0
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

  private nextBit(): number {
    if (this.bits === 0) {
      this.byte = this.readByte()
      this.bits = 8
    }
    this.bits--
    return (this.byte >> this.bits) & 1
  }

  /** Decodes one decision with the context `ctx[i]` (Figure 1). */
  decode(ctx: Uint8Array, i: number): number {
    const k = ctx[i]!
    let z = this.a + P_TABLE[k]!
    const d = 0x6000 + ((z + this.a) >> 2)
    if (z > d) z = d
    let b: number
    if (this.c >= z) {
      b = k & 1
      // An MPS adapts the state only when it ends behind the fence (it renormalizes).
      if (z >= 0x8000 && this.a >= T_TABLE[k]!) ctx[i] = U_TABLE[k]!
      this.a = z
    } else {
      b = 1 - (k & 1)
      this.a = this.a + 0x10000 - z
      this.c = this.c + 0x10000 - z
      ctx[i] = L_TABLE[k]!
    }
    while (this.a >= 0x8000) {
      this.a = this.a + this.a - 0x10000
      this.c = this.c + this.c - 0x10000 + this.nextBit()
    }
    return b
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
    while (this.a >= 0x8000) {
      this.a = this.a + this.a - 0x10000
      this.c = this.c + this.c - 0x10000 + this.nextBit()
    }
    return b
  }
}
