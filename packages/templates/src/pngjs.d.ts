// SPDX-License-Identifier: MIT
/** Minimal surface of pngjs the tests use to read fixture images (the package ships no types). */
declare module 'pngjs' {
  export class PNG {
    width: number
    height: number
    data: Buffer
    static sync: { read(buffer: Buffer): PNG }
  }
}
