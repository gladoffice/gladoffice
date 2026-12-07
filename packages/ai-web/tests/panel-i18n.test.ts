// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LANGS } from '@gladoffice/i18n'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import zh from '../src/locales/zh'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
})

async function mount(lang?: string) {
  store.get.mockResolvedValue(null)
  const container = document.createElement('div')
  document.body.append(container)
  dispose = (await mountAiPanel(container, { lang })).dispose
  return container.firstElementChild!.shadowRoot!
}

describe('AI panel languages', () => {
  it('ships a dictionary for every interface language', () => {
    // jsdom swaps the module URL scheme; the test file path is still on disk.
    const here = dirname(fileURLToPath(`file://${new URL(import.meta.url).pathname}`))
    const files = readdirSync(join(here, '../src/locales')).map((name) => name.replace(/\.ts$/, ''))
    expect(files.sort()).toEqual([...LANGS].sort())
  })

  it('shows the panel and validation errors in the requested language', async () => {
    const root = await mount('zh')
    expect(root.querySelector('button[type=submit]')!.textContent).toBe(zh.useSettings)
    root.getElementById('settings')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() =>
      expect(root.getElementById('settings-status')!.textContent).toBe('请输入你自己的API密钥。'),
    )
  })

  it('falls back to English for unknown languages', async () => {
    const root = await mount('xx-unknown')
    expect(root.querySelector('button[type=submit]')!.textContent).toBe(en.useSettings)
  })
})
