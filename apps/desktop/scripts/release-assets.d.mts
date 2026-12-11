// SPDX-License-Identifier: Apache-2.0
// What e2e/desktop/updates.spec.ts signs its test packages with.
import type { KeyObject } from 'node:crypto'

export interface UpdaterKey {
  keyId: Buffer
  privateKey: KeyObject
}

export function publicKeyOf(key: UpdaterKey): string
export function minisign(
  bytes: Uint8Array,
  name: string,
  version: string,
  key: UpdaterKey,
  now?: Date,
): string
