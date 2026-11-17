// SPDX-License-Identifier: Apache-2.0
// The Review tab's AI presets (Editor, AI Resolve Comments, AI Revision Summary) and View's AI
// Panel through the shell dock path: controller action -> launch request -> trusted preset
// -> provider request (mocked) -> Docs editor edits that undo (docs/testing/coverage.md).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { loadDocsAgentPresets } from '@gladoffice/docs-core/ai/agent-presets'
import type { AgentHostPort, AgentLaunchRequest, EditorContext } from '@gladoffice/platform'
import { createAgentSession } from '@gladoffice/ai-web/agent-session'
import { createAgentPanelModel } from '@gladoffice/ai-web/agent-panel'
import { createAgentPanelLauncher } from '@gladoffice/ai-web/agent-panel-launch'
import { forgetConfiguration, setConfiguration } from '@gladoffice/ai-web/settings'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { createDocumentController } from '../src/renderer/document-controller.svelte'
import { createDocsAgentMount } from '../src/renderer/ai/mount-controller.svelte'
import { testHost } from './helpers/docs-host'

const settings = vi.hoisted(() => ({ get: vi.fn(async () => null), set: vi.fn(async () => {}) }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings } }))
;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }

const t = (key: StringKey) => translate('en', key)
const disposals: Array<() => void | Promise<void>> = []
beforeEach(() => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null))
afterEach(async () => {
  for (const dispose of disposals.splice(0).reverse()) await dispose()
  await forgetConfiguration()
  vi.restoreAllMocks()
})

type Call = { name: string; input: Record<string, unknown> }
const reply = (calls: Call[] = [], text = '') =>
  new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: text,
            ...(calls.length
              ? {
                  tool_calls: calls.map((call, i) => ({
                    id: `call-${i}`,
                    type: 'function',
                    function: { name: call.name, arguments: JSON.stringify(call.input) },
                  })),
                }
              : {}),
          },
          finish_reason: calls.length ? 'tool_calls' : 'stop',
        },
      ],
    }),
  )

async function dock(replies: Response[] = []) {
  await setConfiguration({ provider: 'openai', apiKey: 'K', model: 'mock', remember: false })
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  const release = runtimeRoot(() => {
    controller = createDocumentController({
      host: testHost(),
      lang: () => 'en',
      root: () => target,
      aiAvailable: () => true,
    })
    controller.editor.unmount()
    controller.editor.mount(target)
  })
  disposals.push(() => {
    release()
    target.remove()
  })
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  controller.editor.setOptions({
    editorProps: { ...controller.editor.options.editorProps, handleScrollToSelection: () => true },
  })
  controller.editor.commands.setContent({
    type: 'doc',
    content: ['Their are two mistake here.', 'Second paragraph stays.'].map((text) => ({
      type: 'docParagraph',
      content: [{ type: 'text', text }],
    })),
  })
  flushSync()
  const launches: AgentLaunchRequest[] = []
  const context = {
    agentSessionId: 'review-dock',
    agentHost: {
      requestAgent: (request: AgentLaunchRequest) => launches.push(request),
    } as unknown as AgentHostPort,
  } as EditorContext
  const mount = createDocsAgentMount(controller, context)!
  const fetch = vi.fn<typeof globalThis.fetch>()
  for (const next of replies) fetch.mockResolvedValueOnce(next)
  fetch.mockResolvedValue(reply([], 'Done.'))
  const session = createAgentSession({ surface: mount.surface, sessionId: 'review-dock', fetch })
  const model = createAgentPanelModel(session)
  const presets = await loadDocsAgentPresets('en')
  const opens = vi.fn()
  const launcher = createAgentPanelLauncher({
    sessionId: 'review-dock',
    session,
    model,
    resolvePreset: (id) => presets.find((preset) => preset.id === id),
    onOpen: opens,
  })
  disposals.push(
    () => mount.dispose(),
    () => model.dispose(),
    () => session.dispose(),
  )
  const dispatch = () => launcher.launch(launches.at(-1)!)
  const userText = () => {
    const body = JSON.parse(String(fetch.mock.calls[0][1]!.body)) as {
      messages: { role: string; content: unknown }[]
    }
    return JSON.stringify(body.messages.filter((message) => message.role === 'user'))
  }
  const texts = () => [0, 1].map((i) => controller.editor.state.doc.child(i).textContent)
  return { controller, launches, dispatch, fetch, session, userText, opens, texts }
}
const quoted = (key: StringKey) => JSON.stringify(t(key)).slice(1, -1)

it('Docs Review Editor proofreads the selection through the dock, and the edit undoes', async () => {
  const f = await dock([
    reply([{ name: 'replace_selection', input: { html: '<p>There are two mistakes</p>' } }]),
  ])
  f.controller.editor.commands.setTextSelection({ from: 1, to: 22 })
  f.controller.ribbonActions.onAiPreset('docs.proofread-selection')
  expect(f.launches.at(-1)).toMatchObject({
    intent: 'send-preset',
    presetId: 'docs.proofread-selection',
    selectionId: expect.any(String),
  })
  const sent = await f.dispatch()
  expect(sent).toMatchObject({ ok: true, value: { kind: 'sent' } })
  expect(f.userText()).toContain(quoted('ribbonEditorSelectionPrompt'))
  expect(f.texts()).toEqual(['There are two mistakes here.', 'Second paragraph stays.'])
  if (!sent.ok || sent.value.kind !== 'sent') throw new Error('not sent')
  expect(await f.session.undo(sent.value.run.runId)).toEqual({ ok: true, value: 'undone' })
  expect(f.texts()).toEqual(['Their are two mistake here.', 'Second paragraph stays.'])
})

it.each([
  ['docs.proofread', 'ribbonEditorPrompt'],
  ['docs.comments', 'ribbonAiCommentsPrompt'],
  ['docs.revisions', 'ribbonAiRevisionsPrompt'],
] as const)(
  'Docs Review AI preset %s sends its instruction with the whole document',
  async (id, prompt) => {
    const f = await dock()
    f.controller.editor.commands.setTextSelection(3)
    f.controller.ribbonActions.onAiPreset(id)
    expect(f.launches.at(-1)).toMatchObject({ intent: 'send-preset', presetId: id })
    expect(f.launches.at(-1)?.selectionId).toBeUndefined()
    expect(await f.dispatch()).toMatchObject({ ok: true, value: { kind: 'sent' } })
    expect(f.fetch).toHaveBeenCalledOnce()
    expect(f.userText()).toContain(quoted(prompt))
    expect(f.userText()).toContain('Their are two mistake here.')
    expect(f.userText()).toContain('Second paragraph stays.')
    expect(f.texts()).toEqual(['Their are two mistake here.', 'Second paragraph stays.'])
  },
)

it('Docs View AI Panel opens the dock for composing without sending anything', async () => {
  const f = await dock()
  f.controller.ribbonActions.onToggleAi()
  expect(f.launches.at(-1)).toMatchObject({ intent: 'compose', sessionId: 'review-dock' })
  expect(await f.dispatch()).toMatchObject({ ok: true })
  expect(f.opens).toHaveBeenCalled()
  expect(f.fetch).not.toHaveBeenCalled()
})
