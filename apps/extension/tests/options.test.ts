// SPDX-License-Identifier: Apache-2.0
// The options page's local agent settings (docs/spec/ai-acp.md, Turning local agents on).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  OPTION_AGENTS,
  formFromSettings,
  optionsView,
  settingsFromForm,
} from '../src/options-model'

const app = join(import.meta.dirname, '..')
const html = readFileSync(join(app, 'src/options.html'), 'utf8')
const en = JSON.parse(readFileSync(join(app, '_locales/en/messages.json'), 'utf8')) as Record<
  string,
  { message: string }
>

describe('options page', () => {
  it('options page turns agents on only after I understand and saves the ticked agents', () => {
    // off by default, nothing ticked
    const first = formFromSettings(undefined)
    expect(first).toEqual({ on: false, understood: false, agents: [], custom: '' })
    expect(optionsView(first)).toEqual({ notice: false, enabled: false, customField: false })

    // the switch shows the notice; it stays off until "I understand"
    const switched = { ...first, on: true }
    expect(optionsView(switched)).toMatchObject({ notice: true, enabled: false })
    expect(settingsFromForm(switched)).toEqual({ enabled: false, agents: [], custom: '' })
    const understood = { ...switched, understood: true }
    expect(settingsFromForm(understood).enabled).toBe(true)

    // the ticked agents and the custom command line are saved as typed (trimmed)
    const ticked = {
      ...understood,
      agents: ['opencode', 'custom'] as const,
      custom: '  qodercli --acp ',
    }
    expect(optionsView({ ...ticked, agents: [...ticked.agents] }).customField).toBe(true)
    const saved = settingsFromForm({ ...ticked, agents: [...ticked.agents] })
    expect(saved).toEqual({
      enabled: true,
      agents: ['opencode', 'custom'],
      custom: 'qodercli --acp',
    })
    // and read back as they were, the switch and "I understand" on
    expect(formFromSettings(saved)).toEqual({
      on: true,
      understood: true,
      agents: ['opencode', 'custom'],
      custom: 'qodercli --acp',
    })
    // turning it off keeps the ticks for next time
    expect(settingsFromForm({ ...formFromSettings(saved), on: false })).toEqual({
      ...saved,
      enabled: false,
    })

    // every agent of the list is offered, names as plain text, custom last
    expect(OPTION_AGENTS.map((a) => a.id)).toEqual([
      'codex',
      'copilot',
      'cursor',
      'opencode',
      'kimi',
      'custom',
    ])
    // the page has the switch, the notice, I understand, the list and the custom line,
    // and its words come from the locale files
    for (const id of ['agents-on', 'notice', 'understood', 'agents', 'custom', 'custom-command'])
      expect(html, id).toContain(`id="${id}"`)
    for (const key of html.matchAll(/data-i18n="([A-Za-z]+)"/g))
      expect(en[key[1]!], key[1]).toBeDefined()
    expect(html).not.toMatch(/<script>|https?:/)
    expect(en.agentsNoticeLead!.message).toBe(
      'When this is on, GladOffice pages can start the AI agents you tick below on this computer, and those agents use your account and subscription to edit your documents.',
    )
  })
})
