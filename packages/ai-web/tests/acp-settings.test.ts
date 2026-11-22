// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentHost } from '@gladoffice/platform'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import { forgetConfiguration, getConfiguration } from '../src/settings'

const env = vi.hoisted(() => ({
  store: { get: vi.fn(async () => null), set: vi.fn(async () => {}) },
  platform: {} as Record<string, unknown>,
}))
vi.mock('@gladoffice/platform', () => ({
  platform: new Proxy(env.platform, {
    get: (target, key) => (key === 'settings' ? env.store : target[key as string]),
  }),
}))

let dispose: (() => void) | undefined
afterEach(async () => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
  for (const key of Object.keys(env.platform)) delete env.platform[key]
  await forgetConfiguration()
})
async function mount(agentHost?: AgentHost) {
  const container = document.createElement('div')
  document.body.append(container)
  dispose = (await mountAiPanel(container, { agentHost: () => agentHost })).dispose
  const root = container.firstElementChild!.shadowRoot!
  const get = <T extends HTMLElement>(id: string) => root.getElementById(id) as T
  const choose = (id: string, value: string) => {
    const select = get<HTMLSelectElement>(id)
    select.value = value
    select.dispatchEvent(new Event('change'))
  }
  return { root, get, choose }
}
const hostFinding = (found: Record<string, string>, mcp = true) => {
  const probe = vi.fn(async (commands: string[]) => ({
    found: commands.map((c) => found[c] ?? null),
    mcp,
  }))
  return { probe, start: vi.fn() } as unknown as AgentHost & { probe: typeof probe }
}

describe('local agent settings', () => {
  it('local agent settings hide model and key and probe the chosen command', async () => {
    const host = hostFinding({ 'codex-acp': '/usr/local/bin/codex-acp', opencode: '/opt/oc' })
    const { root, get, choose } = await mount(host)
    const option = [...get<HTMLSelectElement>('provider').options].find((o) => o.value === 'acp')
    expect(option?.textContent).toBe('Local agent (ACP)')
    choose('provider', 'acp')
    for (const id of ['model-label', 'key-label', 'thinking-label', 'pictures-label'])
      expect(get(id).hidden).toBe(true)
    expect(get('acp-agent-label').hidden).toBe(false)
    expect(get('acp-command-label').hidden).toBe(true)
    expect([...get<HTMLSelectElement>('acp-agent').options].map((o) => o.textContent)).toEqual([
      'Codex',
      'GitHub Copilot CLI',
      'Cursor CLI',
      'OpenCode',
      'Kimi Code',
      'Custom agent',
    ])
    await vi.waitFor(() =>
      expect(get('acp-status').textContent).toBe('Found: /usr/local/bin/codex-acp'),
    )
    expect(host.probe).toHaveBeenLastCalledWith(['codex-acp'])
    choose('acp-agent', 'opencode')
    await vi.waitFor(() => expect(get('acp-status').textContent).toBe('Found: /opt/oc'))
    // Test only probes; nothing starts
    host.probe.mockClear()
    get<HTMLButtonElement>('test').click()
    await vi.waitFor(() => expect(host.probe).toHaveBeenCalledWith(['opencode']))
    expect(host.start).not.toHaveBeenCalled()
    // Use these settings stores a key-free configuration
    get<HTMLFormElement>('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(get('settings-status').textContent).toBe(en.savedSession))
    expect(await getConfiguration()).toEqual({
      provider: 'acp',
      apiKey: '',
      model: '',
      agent: 'opencode',
      remember: false,
    })
    expect(root.querySelector('#acp-status a')).toBeNull()
  })

  it('a missing command shows its install and login lines', async () => {
    const { get, choose } = await mount(hostFinding({}))
    choose('provider', 'acp')
    choose('acp-agent', 'copilot')
    await vi.waitFor(() => expect(get('acp-status').dataset.status).toBe('missing'))
    const box = get('acp-status')
    expect(box.querySelector('p')!.textContent).toBe(en.acpNotFound)
    const lines = [...box.querySelectorAll('.acp-line code')].map((c) => c.textContent)
    expect(lines).toEqual(['npm install -g @github/copilot', 'copilot → /login'])
    expect(box.querySelectorAll('.acp-line button.acp-copy')).toHaveLength(2)
    // the commands are their own text, never inside a translated string
    for (const value of Object.values(en)) expect(value).not.toContain('npm install')
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    box.querySelectorAll<HTMLButtonElement>('.acp-copy')[1]!.click()
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('copilot'))
  })

  it('the web without the extension links the connector page in a new tab', async () => {
    const { get, choose } = await mount(undefined)
    choose('provider', 'acp')
    await vi.waitFor(() => expect(get('acp-status').dataset.status).toBe('no-extension'))
    const link = get('acp-status').querySelector('a')!
    expect(link.href).toBe('https://gladoffice.com/connector')
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe('noopener noreferrer')
    expect(get('acp-status').querySelector('.acp-line code')!.textContent).toBe(
      'npx gladoffice setup',
    )
  })

  it('a custom agent shows the vendor terms note', async () => {
    const host = hostFinding({ qodercli: '/bin/qodercli' })
    const { get, choose } = await mount(host)
    choose('provider', 'acp')
    choose('acp-agent', 'custom')
    expect(get('acp-command-label').hidden).toBe(false)
    expect(get('acp-command-label').textContent).toContain(en.acpTermsNote)
    const command = get<HTMLInputElement>('acp-command')
    command.value = 'qodercli --acp'
    command.dispatchEvent(new Event('change'))
    await vi.waitFor(() => expect(get('acp-status').textContent).toBe('Found: /bin/qodercli'))
    expect(host.probe).toHaveBeenLastCalledWith(['qodercli'])
  })

  it('the desktop without the connector names the setup command, and the phone offers no local agent', async () => {
    env.platform.network = { fetch }
    const { get, choose } = await mount(hostFinding({ 'codex-acp': '/x' }, false))
    choose('provider', 'acp')
    await vi.waitFor(() => expect(get('acp-status').dataset.status).toBe('no-connector'))
    dispose?.()
    env.platform.app = 'mobile'
    const phone = await mount(hostFinding({}))
    const values = [...phone.get<HTMLSelectElement>('provider').options].map((o) => o.value)
    expect(values).not.toContain('acp')
  })
})
