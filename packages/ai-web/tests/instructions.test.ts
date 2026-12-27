// SPDX-License-Identifier: Apache-2.0
// Per-editor instructions (docs/spec/ai.md, Instructions): stored like the other
// settings, shown in the settings dialog and sent in that editor's system prompt.
// @vitest-environment jsdom
import { tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import { pickProvider as pick, providerEntries as entries } from './provider-menu'
import { en } from '../src/locales/en'
import {
  forgetConfiguration,
  gateProvider,
  getInstructions,
  instructionsPrompt,
  setConfiguration,
  setInstructions,
} from '../src/settings'
import { createAgentSession, type AgentSession } from '../src/agent-session'

const saved = vi.hoisted(() => new Map<string, unknown>())
vi.mock('@gladoffice/platform', () => ({
  platform: {
    settings: {
      get: vi.fn(async (key: string, fallback: unknown) =>
        saved.has(key) ? structuredClone(saved.get(key)) : fallback,
      ),
      set: vi.fn(async (key: string, value: unknown) => {
        saved.set(key, structuredClone(value))
      }),
    },
  },
}))
import { config, editor, response } from './agent-session-fixtures'

const disposers: (() => unknown)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
  await forgetConfiguration()
  saved.clear()
})

it('instructions are stored per editor apart from the key and empty text removes them', async () => {
  await setInstructions('sheets', '  Use ISO dates.  ')
  await setInstructions('slides', 'Brand blue is #0055AA.')
  expect(await getInstructions()).toEqual({
    sheets: 'Use ISO dates.',
    slides: 'Brand blue is #0055AA.',
  })
  // the stored settings never hold the key, remembered or not
  await setConfiguration({ ...config, remember: true })
  expect(JSON.stringify(saved.get('gladoffice.ai.instructions.v1'))).not.toContain(config.apiKey)
  await setInstructions('sheets', '')
  expect(await getInstructions()).toEqual({ slides: 'Brand blue is #0055AA.' })
  expect(await instructionsPrompt('slides')).toContain('Brand blue is #0055AA.')
  expect(await instructionsPrompt('docs')).toBe('')
  expect(await instructionsPrompt('anything')).toBe('')
})

it('the Instructions follow the agent access: they come back when this app’s AI is in use again', async () => {
  await setConfiguration(config)
  let open = false
  const changed = gateProvider(() => open)
  const container = document.body.appendChild(document.createElement('div'))
  const panel = await mountAiPanel(container, { editor: 'pdf' })
  disposers.push(() => {
    panel.dispose()
    gateProvider(() => true)
  })
  const section = container.firstElementChild!.shadowRoot!.getElementById('instructions')!
  expect(section.hidden).toBe(true)
  open = true
  changed()
  expect(section.hidden).toBe(false)
})

it("the settings dialog edits the active editor's instructions", async () => {
  await setConfiguration(config)
  await setInstructions('pdf', 'Never redact names.')
  const container = document.body.appendChild(document.createElement('div'))
  const panel = await mountAiPanel(container, { editor: 'pdf' })
  disposers.push(() => panel.dispose())
  const root = container.firstElementChild!.shadowRoot!
  const select = root.getElementById('instructions-editor') as HTMLButtonElement
  const text = root.getElementById('instructions-text') as HTMLTextAreaElement
  expect(root.getElementById('instructions')!.hidden).toBe(false)
  expect(select.value).toBe('pdf')
  expect(text.value).toBe('Never redact names.')
  pick(select, 'docs')
  expect(text.value).toBe('')
  text.value = 'Write in British English.'
  ;(root.getElementById('instructions-save') as HTMLButtonElement).click()
  await vi.waitFor(() =>
    expect(root.getElementById('instructions-status')!.textContent).toBe(en.instructionsSaved),
  )
  expect(await getInstructions()).toEqual({
    pdf: 'Never redact names.',
    docs: 'Write in British English.',
  })
})

it('the Instructions follow the active editor in the open dock, the rest of the form kept', async () => {
  await setConfiguration(config)
  await setInstructions('sheets', 'Use ISO dates.')
  const container = document.body.appendChild(document.createElement('div'))
  const panel = await mountAiPanel(container, { editor: 'docs' })
  disposers.push(() => panel.dispose())
  const root = container.firstElementChild!.shadowRoot!
  const select = root.getElementById('instructions-editor') as HTMLButtonElement
  const text = root.getElementById('instructions-text') as HTMLTextAreaElement
  const model = root.getElementById('model') as HTMLInputElement
  model.value = 'typed-but-unsaved'
  expect(select.value).toBe('docs')
  // the user switches to a Sheets tab with the dock open
  panel.setEditor('sheets')
  await tick()
  expect(select.value).toBe('sheets')
  expect(text.value).toBe('Use ISO dates.')
  expect(model.value).toBe('typed-but-unsaved')
  // Home (no editor) and an editor without instructions leave the choice alone
  panel.setEditor(undefined)
  panel.setEditor('not-an-editor')
  await tick()
  expect(select.value).toBe('sheets')
})

it("each Send carries the editor's instructions in its system prompt", async () => {
  await setConfiguration(config)
  await setInstructions('docs', 'Write in British English.')
  const state = editor()
  const fetch = vi.fn(async () => response('Done'))
  const agent: AgentSession = createAgentSession({
    surface: state.surface,
    sessionId: 'instructions',
    fetch,
    instructions: () => instructionsPrompt('docs'),
  })
  disposers.push(() => agent.dispose())
  await agent.send({ text: 'Hello' })
  const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
  const body = JSON.parse(String(init.body)) as { messages: { role: string; content: string }[] }
  const system = body.messages.find((message) => message.role === 'system')!.content
  expect(system.indexOf('Trusted application')).toBeLessThan(
    system.indexOf('Write in British English.'),
  )
  // the date stays last, after the instructions
  expect(system.trimEnd().endsWith('Write in British English.')).toBe(false)
})

it('the SVG editor keeps its own instructions, listed in the settings dialog', async () => {
  await setConfiguration(config)
  await setInstructions('svg', 'Name every layer.')
  expect(await instructionsPrompt('svg')).toContain('Name every layer.')
  const container = document.body.appendChild(document.createElement('div'))
  const panel = await mountAiPanel(container, { editor: 'svg' })
  disposers.push(() => panel.dispose())
  const root = container.firstElementChild!.shadowRoot!
  const select = root.getElementById('instructions-editor') as HTMLButtonElement
  expect(select.value).toBe('svg')
  expect(entries(select).find((option) => option.value === 'svg')?.label).toBe(en.editor_svg)
  expect((root.getElementById('instructions-text') as HTMLTextAreaElement).value).toBe(
    'Name every layer.',
  )
})

it('the 3D editor keeps its own instructions, listed in the settings dialog and sent by its dock', async () => {
  await setConfiguration(config)
  await setInstructions('scene3d', 'Model in metres; Y is up.')
  expect(await instructionsPrompt('scene3d')).toContain('Model in metres; Y is up.')
  const container = document.body.appendChild(document.createElement('div'))
  const panel = await mountAiPanel(container, { editor: 'scene3d' })
  disposers.push(() => panel.dispose())
  const root = container.firstElementChild!.shadowRoot!
  const select = root.getElementById('instructions-editor') as HTMLButtonElement
  expect(select.value).toBe('scene3d')
  expect(entries(select).find((option) => option.value === 'scene3d')?.label).toBe(
    en.editor_scene3d,
  )
  expect((root.getElementById('instructions-text') as HTMLTextAreaElement).value).toBe(
    'Model in metres; Y is up.',
  )
})
