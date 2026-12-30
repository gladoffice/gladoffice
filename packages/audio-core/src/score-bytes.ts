// SPDX-License-Identifier: Apache-2.0
/** Whether bytes are a `.gladmusic`, by its first ones, as every sound is told (project-media.ts). */
import { storedMimetype } from '@gladoffice/platform/zip-head'

export const isScoreBytes = (bytes: Uint8Array): boolean =>
  bytes[0] === 0x50
    ? storedMimetype(bytes) === 'application/vnd.gladoffice.music+zip'
    : /^\uFEFF?\s*\{[^]*?"format"\s*:\s*"gladmusic"/.test(
        new TextDecoder().decode(bytes.subarray(0, 1024)),
      )
