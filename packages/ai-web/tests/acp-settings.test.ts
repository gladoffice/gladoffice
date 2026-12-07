// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentHost } from '@gladoffice/platform'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import { forgetConfiguration, getConfiguration } from '../src/settings'
import { pickProvider, providerEntries } from './provider-menu'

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
  // every menu here is the shared Select: open it, click the row
  const choose = (id: string, value: string) => pickProvider(get(id), value)
  return { root, get, choose }
}

type Found = Awaited<ReturnType<AgentHost['probe']>>
/** A host whose user ticked these agents (path or null), or turned agents off. */
const hostFinding = (
  found: Record<string, string | null>,
  options: { mcp?: boolean; enabled?: boolean } = {},
) => {
  const probe = vi.fn(async (): Promise<Found> => ({
    enabled: options.enabled ?? true,
    found: Object.entries(found).map(([entry, path]) => ({ entry, path })),
    mcp: options.mcp ?? true,
  }))
  return { probe, start: vi.fn(), openSettings: vi.fn() } as unknown as AgentHost & {
    probe: typeof probe
    openSettings: ReturnType<typeof vi.fn>
  }
}
/** a Select's row labels, opened and closed again */
const optionNames = (trigger: HTMLElement) => providerEntries(trigger).map((o) => o.label)

describe('local agent settings', () => {
  it('local agent settings hide model and key and probe the chosen agent', async () => {
    const host = hostFinding({ codex: '/usr/local/bin/codex-acp', opencode: '/opt/oc' })
    const { root, get, choose } = await mount(host)
    const option = providerEntries(get('provider')).find((o) => o.value === 'acp')
    expect(option?.label).toBe('Local agent (ACP)')
    choose('provider', 'acp')
    for (const id of ['model-label', 'key-label', 'thinking-label', 'pictures-label'])
      expect(get(id).hidden).toBe(true)
    await vi.waitFor(() =>
      expect(get('acp-status').textContent).toBe('Found: /usr/local/bin/codex-acp'),
    )
    expect(get('acp-agent-label').hidden).toBe(false)
    // the page names no program: one probe answers for every ticked agent
    expect(host.probe).toHaveBeenLastCalledWith()
    choose('acp-agent', 'opencode')
    await vi.waitFor(() => expect(get('acp-status').textContent).toBe('Found: /opt/oc'))
    // Test only probes; nothing starts
    host.probe.mockClear()
    get<HTMLButtonElement>('test').click()
    await vi.waitFor(() => expect(host.probe).toHaveBeenCalled())
    expect(host.start).not.toHaveBeenCalled()
    // Use these settings stores a key-free configuration
    get<HTMLFormElement>('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(get('settings-status').textContent).toBe(en.savedSession))
    expect(await getConfiguration()).toEqual({
      provider: 'acp',
      apiKey: '',
      model: '',
      agent: 'opencode',
      // its command was found: usable (docs/spec/ai.md, Usable configuration)
      verified: true,
      remember: false,
    })
    expect(root.querySelector('#acp-status a')).toBeNull()
    // no program is typed in the page, and the desktop's section stays hidden on the web
    expect(root.getElementById('acp-command')).toBeNull()
    expect(get('acp-local').hidden).toBe(true)
  })

  it('Use these settings verifies the agent it saves, not the one the menu falls back to', async () => {
    const host = hostFinding({ codex: '/usr/local/bin/codex-acp', opencode: '/opt/oc' })
    const { get, choose } = await mount(host)
    choose('provider', 'acp')
    await vi.waitFor(() => expect(get('acp-status').textContent).toContain('Found'))
    choose('acp-agent', 'opencode')
    // by the time the test probes, the user unticked opencode in the host
    host.probe.mockImplementation(async () => ({
      enabled: true,
      found: [{ entry: 'codex', path: '/usr/local/bin/codex-acp' }],
      mcp: true,
    }))
    get<HTMLFormElement>('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(get('settings-status').textContent).toContain(en.notReady))
    const saved = await getConfiguration()
    expect(saved?.agent).toBe('opencode')
    expect(saved?.verified).toBeUndefined()
  })

  it('Use these settings never verifies an agent from an earlier probe', async () => {
    const host = hostFinding({ codex: '/usr/local/bin/codex-acp' })
    const { get, choose } = await mount(host)
    choose('provider', 'acp')
    await vi.waitFor(() => expect(get('acp-status').textContent).toContain('Found'))
    // the command is gone now; the refreshed probe answers late
    let answer!: (value: Found) => void
    host.probe.mockImplementation(() => new Promise<Found>((done) => (answer = done)))
    get<HTMLFormElement>('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(answer).toBeDefined())
    // the provider menu moves before that answer: the earlier probe must not decide
    choose('provider', 'prompt')
    answer({ enabled: true, found: [{ entry: 'codex', path: null }], mcp: true })
    await new Promise((done) => setTimeout(done, 20))
    expect((await getConfiguration())?.verified).toBeUndefined()
    // the canceled save leaves no "Testing" line behind
    expect(get('settings-status').textContent).not.toBe(en.testing)
  })

  it("a local agent's test ends a key test still running before it", async () => {
    let seen: AbortSignal | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        seen = init?.signal ?? undefined
        return new Promise<Response>(() => {})
      }),
    )
    const { get, choose } = await mount(hostFinding({ codex: '/usr/local/bin/codex-acp' }))
    choose('provider', 'custom')
    get<HTMLInputElement>('endpoint').value = 'https://llm.example/v1'
    get<HTMLInputElement>('model').value = 'm'
    get<HTMLInputElement>('key').value = 'sk-test'
    get<HTMLFormElement>('settings').dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(seen).toBeDefined())
    choose('provider', 'acp')
    get<HTMLButtonElement>('test').click()
    await vi.waitFor(() => expect(seen!.aborted).toBe(true))
    vi.unstubAllGlobals()
  })

  it('the agent menu lists only the ticked agents', async () => {
    const { get, choose } = await mount(hostFinding({ opencode: '/opt/oc', custom: '/bin/q' }))
    choose('provider', 'acp')
    await vi.waitFor(() => expect(get('acp-status').dataset.status).toBe('found'))
    expect(optionNames(get('acp-agent'))).toEqual(['OpenCode', 'Custom agent'])
    // none ticked: an empty menu and where to tick one
    dispose?.()
    const host = hostFinding({})
    const none = await mount(host)
    none.choose('provider', 'acp')
    await vi.waitFor(() => expect(none.get('acp-status').dataset.status).toBe('none-ticked'))
    expect(optionNames(none.get('acp-agent'))).toEqual([])
    expect(none.get('acp-status').textContent).toContain(en.acpNoneTicked)
    none.get('acp-status').querySelector<HTMLButtonElement>('button')!.click()
    expect(host.openSettings).toHaveBeenCalledOnce()
  })

  it('switched off on the web the settings say where to turn it on and open the extension settings', async () => {
    const host = hostFinding({ codex: '/x' }, { enabled: false })
    const { get, choose } = await mount(host)
    choose('provider', 'acp')
    await vi.waitFor(() => expect(get('acp-status').dataset.status).toBe('off'))
    expect(get('acp-status').querySelector('p')!.textContent).toBe(en.acpOff)
    expect(get('acp-agent-label').hidden).toBe(true)
    const open = get('acp-status').querySelector<HTMLButtonElement>('button')!
    expect(open.textContent).toBe(en.acpOpenSettings)
    open.click()
    expect(host.openSettings).toHaveBeenCalledOnce()
    expect(get('acp-local').hidden).toBe(true)
  })

  it('a missing command shows its install and login lines', async () => {
    const { get, choose } = await mount(hostFinding({ codex: '/x', copilot: null }))
    choose('provider', 'acp')
    await vi.waitFor(() => expect(get('acp-status').dataset.status).toBe('found'))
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
    const { get, choose } = await mount(hostFinding({ codex: '/x', custom: '/bin/qodercli' }))
    choose('provider', 'acp')
    await vi.waitFor(() => expect(get('acp-status').dataset.status).toBe('found'))
    expect(get('acp-terms').hidden).toBe(true)
    choose('acp-agent', 'custom')
    await vi.waitFor(() => expect(get('acp-status').textContent).toBe('Found: /bin/qodercli'))
    expect(get('acp-terms').hidden).toBe(false)
    expect(get('acp-terms').textContent).toBe(en.acpTermsNote)
  })

  it('the desktop switch saves only after I understand and shows the notice', async () => {
    env.platform.network = { fetch }
    let stored = { enabled: false, agents: [] as string[], custom: '' }
    const save = vi.fn(async (next: typeof stored) => (stored = next))
    const host = {
      probe: vi.fn(async () => ({
        enabled: stored.enabled,
        found: stored.enabled
          ? stored.agents.map((entry) => ({ entry, path: `/bin/${entry}` }))
          : [],
        mcp: true,
      })),
      start: vi.fn(),
      settings: { read: vi.fn(async () => stored), save },
    } as unknown as AgentHost
    const { get, choose, root } = await mount(host)
    choose('provider', 'acp')
    await vi.waitFor(() => expect(get('acp-local').hidden).toBe(false))
    await vi.waitFor(() => expect(get('acp-status').dataset.status).toBe('off'))
    // the desktop says where it is, with no extension button
    expect(get('acp-status').textContent).toBe(en.acpOffDesktop)
    expect(get('acp-status').querySelector('button')).toBeNull()
    const on = get<HTMLInputElement>('acp-on')
    expect(on.checked).toBe(false)
    expect(get('acp-notice').hidden).toBe(true)
    // the switch shows the notice; nothing is saved before "I understand"
    on.click()
    expect(get('acp-notice').hidden).toBe(false)
    expect(get('acp-notice').textContent).toContain(en.acpNoticeLead)
    expect(get('acp-notice').textContent).toContain(en.acpNoticeTerms)
    expect(save).not.toHaveBeenCalled()
    get<HTMLInputElement>('acp-understood').click()
    await vi.waitFor(() =>
      // the panel's language (none here) words the app's native confirmation
      expect(save).toHaveBeenLastCalledWith({ enabled: true, agents: [], custom: '' }, undefined),
    )
    // ticking an agent saves it, and the agent menu follows
    const tick = (id: string) =>
      root.querySelector<HTMLInputElement>(`#acp-allowed input[value="${id}"]`)!.click()
    tick('opencode')
    await vi.waitFor(() =>
      expect(save).toHaveBeenLastCalledWith(
        { enabled: true, agents: ['opencode'], custom: '' },
        undefined,
      ),
    )
    await vi.waitFor(() => expect(optionNames(get('acp-agent'))).toEqual(['OpenCode']))
    // the custom agent's command line is typed here, with the vendor terms note
    expect(get('acp-custom').hidden).toBe(true)
    tick('custom')
    expect(get('acp-custom').hidden).toBe(false)
    expect(get('acp-custom').textContent).toContain(en.acpTermsNote)
    const line = get<HTMLInputElement>('acp-custom-line')
    line.value = ' qodercli --acp '
    line.dispatchEvent(new Event('change'))
    await vi.waitFor(() =>
      expect(save).toHaveBeenLastCalledWith(
        {
          enabled: true,
          agents: ['opencode', 'custom'],
          custom: 'qodercli --acp',
        },
        undefined,
      ),
    )
    // turning it off saves at once and hides the notice
    on.click()
    await vi.waitFor(() =>
      expect(save).toHaveBeenLastCalledWith({ ...stored, enabled: false }, undefined),
    )
    expect(get('acp-notice').hidden).toBe(true)
    expect(get<HTMLInputElement>('acp-understood').checked).toBe(false)
  })

  it('the desktop without the connector names the setup command, and the phone offers no local agent', async () => {
    env.platform.network = { fetch }
    const { get, choose } = await mount(hostFinding({ codex: '/x' }, { mcp: false }))
    choose('provider', 'acp')
    await vi.waitFor(() => expect(get('acp-status').dataset.status).toBe('no-connector'))
    dispose?.()
    env.platform.app = 'mobile'
    const phone = await mount(hostFinding({}))
    const values = providerEntries(phone.get('provider')).map((o) => o.value)
    expect(values).not.toContain('acp')
  })
})
