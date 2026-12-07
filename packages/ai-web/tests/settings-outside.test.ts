// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// One AI at a time (docs/spec/ai.md): while an outside AI is in use the agent access every
// session checks is closed, so the panel sends nothing.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  forgetConfiguration,
  gateProvider,
  getAgentAccess,
  onAgentAccessChange,
  setConfiguration,
} from '../src/settings'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

afterEach(async () => {
  gateProvider(() => true)
  vi.unstubAllGlobals()
  await forgetConfiguration()
})

describe('one AI at a time', () => {
  it('the agent access every session checks is closed while the gate is, and its change reaches them', async () => {
    const saved = {
      provider: 'openai' as const,
      apiKey: 'sk-remembered',
      model: 'm',
      remember: true,
      verified: true,
    }
    store.get.mockImplementation(async () => saved)
    await setConfiguration(saved)
    let open = true
    const changed = gateProvider(() => open)
    expect(getAgentAccess().available).toBe(true)
    const heard = vi.fn()
    const stop = onAgentAccessChange((access) => heard(access.available))
    open = false
    changed()
    expect(getAgentAccess().available).toBe(false)
    expect(heard).toHaveBeenLastCalledWith(false)
    stop()
  })
})
