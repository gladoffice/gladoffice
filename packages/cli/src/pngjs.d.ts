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
      write(png: PNG): Buffer
    }
  }
}
