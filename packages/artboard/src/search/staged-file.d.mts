// SPDX-License-Identifier: Apache-2.0
import type { StagedCjk, StagedWords } from './stage-core.mjs'

interface WordsHeader {
  docs: number
  styles: string[]
  ids: string
}
export function idsFingerprint(ids: string[]): string
export function encodeStaged(part: StagedWords, metadata: WordsHeader): Uint8Array<ArrayBuffer>
export function encodeStaged(
  part: StagedCjk,
  metadata: { docs: number; ids?: string },
): Uint8Array<ArrayBuffer>
export function decodeWords(bytes: Uint8Array): StagedWords & WordsHeader
export function decodeCjk(bytes: Uint8Array): StagedCjk & { docs: number; ids?: string }
