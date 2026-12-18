// SPDX-License-Identifier: Apache-2.0
// The key sealed with a passphrase (docs/spec/ai.md, Encrypt the API key with a passphrase).
import { expect, it, vi } from 'vitest'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { deriveUnlockKey, isSealedKey, openSealed, SEAL_ITERATIONS, sealKey } from '../src/key-seal'

// each passphrase costs a real 600,000-round PBKDF2, slow on a loaded machine
vi.setConfig({ testTimeout: 120_000 })
const KEY = 'sk-fake-sealed-key-1234'

it('a sealed key opens only with its passphrase', async () => {
  const unlock = await deriveUnlockKey('correct horse')
  const sealed = await sealKey(KEY, unlock)
  const again = await deriveUnlockKey('correct horse', sealed.salt, sealed.iterations)
  expect(await openSealed(sealed, again)).toBe(KEY)
  const wrong = await deriveUnlockKey('wrong horse', sealed.salt, sealed.iterations)
  expect(await openSealed(sealed, wrong)).toBeNull()
  // a key derived for another salt never tries this seal
  expect(await openSealed(sealed, await deriveUnlockKey('correct horse'))).toBeNull()
  // the derived key cannot be read out
  expect(again.key.extractable).toBe(false)
  await expect(crypto.subtle.exportKey('raw', again.key)).rejects.toThrow()
  // a changed byte fails the tag check
  const bytes = fromBase64(sealed.data)
  bytes[0] = bytes[0]! ^ 1
  expect(await openSealed({ ...sealed, data: toBase64(bytes) }, again)).toBeNull()
})

it('the sealed record holds no key or passphrase', async () => {
  const sealed = await sealKey(KEY, await deriveUnlockKey('correct horse'))
  expect(Object.keys(sealed).sort()).toEqual(['data', 'iterations', 'iv', 'salt', 'v'])
  expect(sealed.v).toBe(1)
  expect(sealed.iterations).toBe(SEAL_ITERATIONS)
  expect(SEAL_ITERATIONS).toBeGreaterThanOrEqual(600_000)
  expect(fromBase64(sealed.salt)).toHaveLength(16)
  expect(fromBase64(sealed.iv)).toHaveLength(12)
  const text = JSON.stringify(sealed)
  expect(text).not.toContain(KEY)
  expect(text).not.toContain('correct horse')
  expect(isSealedKey(sealed)).toBe(true)
  expect(isSealedKey({ ...sealed, v: 2 })).toBe(false)
  expect(isSealedKey({ ...sealed, iterations: '600000' })).toBe(false)
  expect(isSealedKey({ ...sealed, iterations: 1 })).toBe(false)
  expect(isSealedKey({ ...sealed, iterations: 1e12 })).toBe(false)
})

it('each seal has its own salt and IV', async () => {
  const one = await deriveUnlockKey('same')
  const two = await deriveUnlockKey('same')
  expect(one.salt).not.toBe(two.salt)
  const a = await sealKey(KEY, one)
  const b = await sealKey(KEY, one)
  expect(a.iv).not.toBe(b.iv)
  expect(a.data).not.toBe(b.data)
})
