// SPDX-License-Identifier: Apache-2.0
// The options page's local agent settings (docs/spec/ai-acp.md, Turning local agents on).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OPTION_AGENTS, applyChange, formFromSettings, optionsView } from '../src/options-model'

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
    const none = { enabled: false, agents: [], custom: '' }
    const switched = { ...first, on: true }
    expect(optionsView(switched)).toMatchObject({ notice: true, enabled: false })
    expect(optionsView({ ...switched, understood: true }).enabled).toBe(true)
    const on = applyChange(undefined, none, { kind: 'understood' })!
    expect(on).toEqual({ ...none, enabled: true })

    // the ticked agents and the custom command line are saved as typed (trimmed)
    const opencode = applyChange(on, on, { kind: 'agent', id: 'opencode', ticked: true })!
    const ticked = applyChange(opencode, opencode, { kind: 'agent', id: 'custom', ticked: true })!
    expect(optionsView(formFromSettings(ticked)).customField).toBe(true)
    const saved = applyChange(ticked, ticked, { kind: 'custom', custom: '  qodercli --acp ' })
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
    expect(applyChange(saved, saved!, { kind: 'off' })).toEqual({ ...saved, enabled: false })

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

  it('options page saves one field over the stored settings and a stale tab never turns agents on', () => {
    const on = { enabled: true, agents: ['opencode' as const], custom: 'qodercli --acp' }
    const off = { ...on, enabled: false }
    // a tab that still shows "on" edits the command line after another tab turned agents off
    expect(applyChange(off, on, { kind: 'custom', custom: ' other-agent ' })).toEqual({
      ...off,
      custom: 'other-agent',
    })
    // a tick adds or removes that one agent, keeping the others and the switch as stored
    expect(
      applyChange({ ...off, agents: ['opencode', 'kimi'] }, on, {
        kind: 'agent',
        id: 'codex',
        ticked: true,
      }),
    ).toEqual({
      ...off,
      agents: ['codex', 'opencode', 'kimi'],
    })
    expect(
      applyChange({ ...off, agents: ['opencode', 'kimi'] }, on, {
        kind: 'agent',
        id: 'kimi',
        ticked: false,
      }),
    ).toEqual({
      ...off,
      agents: ['opencode'],
    })
    // the switch off always applies
    expect(applyChange(on, off, { kind: 'off' })).toEqual(off)
    // "I understand" turns agents on only when the stored settings are what the tab showed
    expect(applyChange(off, off, { kind: 'understood' })).toEqual(on)
    expect(applyChange(off, on, { kind: 'understood' })).toBeNull()
    expect(applyChange({ ...off, custom: 'changed' }, off, { kind: 'understood' })).toBeNull()
    // never saved is off and nothing ticked
    const none = { enabled: false, agents: [], custom: '' }
    expect(applyChange(undefined, none, { kind: 'understood' })).toEqual({ ...none, enabled: true })
  })
})
