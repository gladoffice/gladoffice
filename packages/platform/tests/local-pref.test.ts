// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { localPrefs, readLocalPref, removeLocalPref, writeLocalPref } from '../src/local-pref'

const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'localStorage', original)
  else delete (globalThis as { localStorage?: Storage }).localStorage
})

const install = (get: () => Storage | null) =>
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get })

const memory = (refuseWrites = false) => {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (refuseWrites) throw new DOMException('Quota exceeded', 'QuotaExceededError')
      map.set(key, value)
    },
    removeItem: (key: string) => void map.delete(key),
    map,
  } as unknown as Storage & { map: Map<string, string> }
}

describe('local preferences', () => {
  it('blocked or missing localStorage reads as unset and a write is no error', () => {
    for (const get of [
      () => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      },
      () => null,
    ]) {
      install(get)
      expect(readLocalPref('unset')).toBeNull()
      expect(localPrefs.getItem('unset')).toBeNull()
      expect(() => writeLocalPref('k1', 'v')).not.toThrow()
      expect(() => removeLocalPref('k1')).not.toThrow()
    }
  })

  it('with localStorage blocked a write and a removal last for the visit', () => {
    install(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    })
    writeLocalPref('k2', 'merge')
    expect(readLocalPref('k2')).toBe('merge')
    localPrefs.setItem('k3', '[1]')
    expect(localPrefs.getItem('k3')).toBe('[1]')
    removeLocalPref('k2')
    expect(readLocalPref('k2')).toBeNull()
  })

  it('a write the storage refuses is kept for the visit, and a later stored write wins', () => {
    const full = memory(true)
    full.map.set('k4', 'old')
    install(() => full)
    writeLocalPref('k4', 'new')
    expect(readLocalPref('k4')).toBe('new')
    const working = memory()
    install(() => working)
    writeLocalPref('k4', 'stored')
    working.map.set('k4', 'changed elsewhere')
    expect(readLocalPref('k4')).toBe('changed elsewhere')
  })

  it('what another tab or a settings import stores wins over the visit’s copy', () => {
    const full = memory(true)
    full.map.set('k5', 'off')
    install(() => full)
    removeLocalPref('k5')
    expect(readLocalPref('k5')).toBeNull()
    full.map.set('k5', 'reduced')
    expect(readLocalPref('k5')).toBe('reduced')
    // storage unblocked: what it holds counts again
    install(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    })
    writeLocalPref('k6', 'kept')
    install(() => memory())
    expect(readLocalPref('k6')).toBeNull()
  })
})
