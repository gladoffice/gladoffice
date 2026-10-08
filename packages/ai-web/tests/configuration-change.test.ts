// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  forgetConfiguration,
  getConfiguration,
  onConfigurationChange,
  setConfiguration,
} from '../src/settings'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const config = {
  provider: 'anthropic' as const,
  apiKey: 'fake-change-test-key',
  model: 'test-model',
  remember: false,
}

afterEach(async () => {
  store.set.mockReset()
  store.get.mockReset()
  await forgetConfiguration()
})

describe('configuration change notifications', () => {
  it('tells listeners when a key is saved and when it is forgotten', async () => {
    store.set.mockResolvedValue(undefined)
    const seen: boolean[] = []
    const stop = onConfigurationChange(() => void getConfiguration().then((c) => seen.push(!!c)))
    await setConfiguration(config)
    await vi.waitFor(() => expect(seen).toEqual([true]))
    await forgetConfiguration()
    await vi.waitFor(() => expect(seen).toEqual([true, false]))
    stop()
    await setConfiguration(config)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(seen).toEqual([true, false])
  })

  it('still notifies when a memory-only key is kept despite a storage failure', async () => {
    store.set.mockRejectedValue(new Error('Storage denied'))
    const listener = vi.fn()
    const stop = onConfigurationChange(listener)
    const result = await setConfiguration(config)
    expect(result.warning).toBeTruthy()
    expect(listener).toHaveBeenCalledTimes(1)
    stop()
  })

  it('one failing listener does not stop the others', async () => {
    store.set.mockResolvedValue(undefined)
    const after = vi.fn()
    const stopA = onConfigurationChange(() => {
      throw new Error('broken frame')
    })
    const stopB = onConfigurationChange(after)
    await setConfiguration(config)
    expect(after).toHaveBeenCalledTimes(1)
    stopA()
    stopB()
  })
})
