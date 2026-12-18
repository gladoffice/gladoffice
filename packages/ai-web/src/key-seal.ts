// SPDX-License-Identifier: Apache-2.0
// The API key sealed with a passphrase (docs/spec/ai.md, Encrypt the API key with a
// passphrase): WebCrypto only. Neither the passphrase nor the derived key is ever stored.
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'

/** What the remembered configuration holds instead of the key. Bytes as base64. */
export interface SealedKey {
  v: 1
  salt: string
  iv: string
  iterations: number
  data: string
}
/** The derived key with the salt and count it was derived for: only that seal opens with it. */
export interface UnlockKey {
  key: CryptoKey
  salt: string
  iterations: number
}

/** OWASP's current recommendation for PBKDF2-HMAC-SHA-256 (Password Storage Cheat Sheet). */
export const SEAL_ITERATIONS = 600_000
const MIN_ITERATIONS = 100_000
const MAX_ITERATIONS = 10_000_000

export function isSealedKey(value: unknown): value is SealedKey {
  const sealed = value as SealedKey | null
  return (
    typeof sealed === 'object' &&
    sealed !== null &&
    sealed.v === 1 &&
    typeof sealed.salt === 'string' &&
    typeof sealed.iv === 'string' &&
    typeof sealed.data === 'string' &&
    Number.isSafeInteger(sealed.iterations) &&
    // a stored count outside these bounds would weaken the seal or hang the dialog
    sealed.iterations >= MIN_ITERATIONS &&
    sealed.iterations <= MAX_ITERATIONS
  )
}

/** Derives the AES-GCM key of a passphrase: a new random salt, or the given one's. */
export async function deriveUnlockKey(
  passphrase: string,
  salt: string = toBase64(crypto.getRandomValues(new Uint8Array(16))),
  iterations = SEAL_ITERATIONS,
): Promise<UnlockKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    // one form of each character, whatever input method typed it
    new TextEncoder().encode(passphrase.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt), iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
  return { key, salt, iterations }
}

/** Seals `apiKey` with a fresh IV. */
export async function sealKey(apiKey: string, unlock: UnlockKey): Promise<SealedKey> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    unlock.key,
    new TextEncoder().encode(apiKey),
  )
  return {
    v: 1,
    salt: unlock.salt,
    iv: toBase64(iv),
    iterations: unlock.iterations,
    data: toBase64(new Uint8Array(data)),
  }
}

/** Whether `unlock` was derived for this seal's salt and count. */
export const fits = (unlock: UnlockKey | null, sealed: SealedKey): unlock is UnlockKey =>
  !!unlock && unlock.salt === sealed.salt && unlock.iterations === sealed.iterations

/** The key, or null when the passphrase was wrong (AES-GCM's tag check fails). */
export async function openSealed(sealed: SealedKey, unlock: UnlockKey): Promise<string | null> {
  if (!fits(unlock, sealed)) return null
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(sealed.iv) },
      unlock.key,
      fromBase64(sealed.data),
    )
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}
