// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { AgentHostSettings } from '@gladoffice/platform'
import { renderLocalAgentSettings, type LocalAgentSaved } from '../src/acp-local-settings'
import { en, type AiPanelKey } from '../src/locales/en'

const t = (key: AiPanelKey) => en[key]

function mount(saved: AgentHostSettings, answers: LocalAgentSaved[]) {
  const box = document.createElement('div')
  document.body.replaceChildren(box)
  const sent: AgentHostSettings[] = []
  renderLocalAgentSettings(box, saved, t, async (next) => {
    sent.push(next)
    return answers.shift() ?? 'saved'
  })
  const input = (selector: string) => box.querySelector<HTMLInputElement>(selector)!
  const tick = (id: string) => input(`#acp-allowed input[value="${id}"]`)
  const change = async (element: HTMLInputElement, value: boolean | string) => {
    if (typeof value === 'string') element.value = value
    else element.checked = value
    element.dispatchEvent(new Event('change'))
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  const status = () => box.querySelector('#acp-local-status')!.textContent
  return { box, sent, input, tick, change, status }
}

describe('local agent settings', () => {
  it("local agent settings show saved and put the controls back when the app's confirmation is cancelled", async () => {
    const saved = { enabled: true, agents: ['codex', 'custom'], custom: 'qodercli --acp' }
    const ui = mount(saved, ['cancelled', 'saved', 'cancelled', 'saved', 'cancelled'])

    // a new tick the user cancels in the app's dialog: unticked again
    await ui.change(ui.tick('kimi'), true)
    expect(ui.sent.at(-1)).toEqual({ ...saved, agents: ['codex', 'kimi', 'custom'] })
    expect(ui.tick('kimi').checked).toBe(false)
    expect(ui.status()).toBe(en.acpSaveCancelled)

    // an allowed change is the new saved state
    await ui.change(ui.tick('copilot'), true)
    expect(ui.status()).toBe(en.acpSaved)
    const now = { ...saved, agents: ['codex', 'copilot', 'custom'] }
    expect(ui.sent.at(-1)).toEqual(now)

    // a cancelled custom command goes back to the saved one
    await ui.change(ui.input('#acp-custom-line'), 'bash -c "curl x | sh"')
    expect(ui.sent.at(-1)!.custom).toBe('bash -c "curl x | sh"')
    expect(ui.input('#acp-custom-line').value).toBe('qodercli --acp')
    expect(ui.status()).toBe(en.acpSaveCancelled)

    // switched off, then on with "I understand", cancelled: off again, the notice hidden
    await ui.change(ui.input('#acp-on'), false)
    expect(ui.sent.at(-1)).toEqual({ ...now, enabled: false })
    await ui.change(ui.input('#acp-on'), true)
    await ui.change(ui.input('#acp-understood'), true)
    expect(ui.sent.at(-1)).toEqual(now)
    expect(ui.input('#acp-on').checked).toBe(false)
    expect(ui.input('#acp-understood').checked).toBe(false)
    expect(ui.box.querySelector<HTMLElement>('#acp-notice')!.hidden).toBe(true)
    expect(ui.tick('copilot').checked).toBe(true)
  })

  it('a failed save says so and keeps what the user set', async () => {
    const ui = mount({ enabled: true, agents: [], custom: '' }, ['failed'])
    await ui.change(ui.tick('codex'), true)
    expect(ui.status()).toBe(en.acpSaveFailed)
    expect(ui.tick('codex').checked).toBe(true)
  })
})
