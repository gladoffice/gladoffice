// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'

vi.mock('../src/settings', async (original) => ({
  ...(await original<object>()),
  getConfiguration: vi.fn(async () => null),
  setConfiguration: vi.fn(async () => {
    throw new Error('Internal storage engine failure')
  }),
}))

it('an unexpected settings failure is shown in the panel language, never as host text', async () => {
  // Use these settings tests the key first: answered here, never by a real provider
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 200 })),
  )
  const { mountAiPanel } = await import('../src/panel')
  const container = document.createElement('div')
  document.body.append(container)
  const { dispose } = await mountAiPanel(container, { lang: 'de' })
  const root = container.firstElementChild!.shadowRoot!
  const { default: de } = await import('../src/locales/de')
  ;(root.getElementById('key') as HTMLInputElement).value = 'fake-key'
  ;(root.getElementById('model') as HTMLInputElement).value = 'model'
  root.getElementById('settings')!.dispatchEvent(new Event('submit', { cancelable: true }))
  await vi.waitFor(() =>
    expect(root.getElementById('settings-status')!.textContent).toBe(de.saveFailed),
  )
  dispose()
})
