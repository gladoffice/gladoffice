// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The AI settings at the top of the agent dock (docs/spec/shell.md, Agent dock): collapsed to
// their summary line once a provider is configured, saying provider · model · whether the key
// is remembered, and expanded on request.
import { afterEach, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import { forgetConfiguration, setConfiguration } from '../src/settings'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
let dispose: (() => void) | undefined
afterEach(async () => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
  await forgetConfiguration()
})

async function mount(open?: boolean) {
  const container = document.createElement('div')
  document.body.append(container)
  const handle = await mountAiPanel(container, open === undefined ? {} : { open })
  dispose = handle.dispose
  return { handle, root: container.firstElementChild!.shadowRoot! }
}

it('the collapsed AI settings say provider, model and whether the key is remembered', async () => {
  store.get.mockResolvedValue(null)
  // no provider: expanded by default, the summary says nothing more
  const first = await mount()
  expect(first.handle.open).toBe(true)
  expect(first.root.getElementById('summary-status')!.textContent).toBe('')
  dispose!()
  await setConfiguration({ provider: 'openai', apiKey: 'k', model: 'gpt-x', remember: false })
  const { handle, root } = await mount(false)
  const details = root.getElementById('settings-details') as HTMLDetailsElement
  const status = root.getElementById('summary-status')!
  expect(details.open).toBe(false)
  expect(handle.open).toBe(false)
  expect(status.textContent).toBe('OpenAI · gpt-x · key for this session only')
  // the line follows a configuration change
  await setConfiguration({
    provider: 'custom',
    baseUrl: 'https://api.deepseek.com',
    apiKey: 'k',
    model: 'deepseek-flash',
    remember: false,
  })
  await vi.waitFor(() =>
    expect(status.textContent).toBe('DeepSeek · deepseek-flash · key for this session only'),
  )
  await setConfiguration({ provider: 'prompt', apiKey: '', model: '', remember: false })
  await vi.waitFor(() =>
    expect(status.textContent).toBe(
      'Copy the prompt to my own AI tool (connected to GladOffice through MCP)',
    ),
  )
  // expanding shows the whole form, the focus on the provider menu
  handle.setOpen(true)
  expect(details.open).toBe(true)
  handle.focus()
  expect(root.activeElement?.id).toBe('provider')
  await forgetConfiguration()
  await vi.waitFor(() => expect(status.textContent).toBe(''))
})

it('a remembered key says so', async () => {
  store.get.mockResolvedValue(null)
  store.set.mockResolvedValue(undefined)
  await setConfiguration({ provider: 'anthropic', apiKey: 'k', model: 'claude-x', remember: true })
  const { root } = await mount(false)
  expect(root.getElementById('summary-status')!.textContent).toBe(
    'Anthropic · claude-x · key remembered',
  )
})
