// SPDX-License-Identifier: Apache-2.0
/** Whether bytes are a `.gladmusic`, by its first ones, as every sound is told (project-media.ts). */
import { storedMimetype } from '@gladoffice/platform/zip-head'

export const isScoreBytes = (bytes: Uint8Array): boolean =>
  bytes[0] === 0x50
    ? storedMimetype(bytes) === 'application/vnd.gladoffice.music+zip' ||
      // zipped again by another program: named in the ZIP's directory, at its end
      new TextDecoder('latin1').decode(bytes.subarray(-65536)).includes('score.gladmusic')
    : /^\uFEFF?\s*\{[^]*?"format"\s*:\s*"gladmusic"/.test(
        new TextDecoder().decode(bytes.subarray(0, 1024)),
      )
