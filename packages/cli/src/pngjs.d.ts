// SPDX-License-Identifier: Apache-2.0
/** Minimal surface of pngjs used by src/formats/png.ts (the package ships no types). */
declare module 'pngjs' {
  export class PNG {
    constructor(options?: { width?: number; height?: number })
    width: number
    height: number
    data: Buffer
    static sync: {
      read(buffer: Buffer): PNG
      /** colorType: 0 grey, 2 colour, 4 grey and alpha, 6 colour and alpha (the default) */
      write(png: PNG, options?: { colorType?: 0 | 2 | 4 | 6 }): Buffer
    }
  }
}
