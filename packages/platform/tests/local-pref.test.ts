// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { localStore, readLocalPref, removeLocalPref, writeLocalPref } from '../src/local-pref'

const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'localStorage', original)
  else delete (globalThis as { localStorage?: Storage }).localStorage
})

const block = (get: () => Storage | null) =>
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get })

describe('local preferences', () => {
  it('blocked or missing localStorage reads as unset and a write is no error', () => {
    for (const get of [
      () => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      },
      () => null,
    ]) {
      block(get)
      expect(localStore()).toBeUndefined()
      expect(readLocalPref('k')).toBeNull()
      expect(() => writeLocalPref('k', 'v')).not.toThrow()
      expect(() => removeLocalPref('k')).not.toThrow()
    }
  })

  it('localStore gives the storage where it can be reached', () => {
    const map = new Map<string, string>()
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
    } as Storage
    block(() => storage)
    expect(localStore()).toBe(storage)
    writeLocalPref('k', 'v')
    expect(readLocalPref('k')).toBe('v')
  })
})
