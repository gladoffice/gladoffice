// SPDX-License-Identifier: Apache-2.0
// The Docs AI ribbon/Review/context-menu actions through the shell dock path:
// controller action -> mount launch -> trusted preset launcher -> shared session
// -> real Docs editor operations, against a mocked provider.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { loadDocsAgentPresets } from '@gladoffice/docs-core/ai/agent-presets'
import type { AgentHostPort, AgentLaunchRequest, EditorContext } from '@gladoffice/platform'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { createDocumentController } from '../src/renderer/document-controller.svelte'
import { createDocsAgentMount } from '../src/renderer/ai/mount-controller.svelte'
import { createAgentSession } from '../../../packages/ai-web/src/agent-session'
import { createAgentPanelModel } from '../../../packages/ai-web/src/agent-panel'
import { createAgentPanelLauncher } from '../../../packages/ai-web/src/agent-panel-launch'
import { forgetConfiguration, setConfiguration } from '../../../packages/ai-web/src/settings'
vi.mock('@gladoffice/agent-core', () => import('../../../packages/agent-core/src/index'))
const settings = vi.hoisted(() => ({ get: vi.fn(async () => null), set: vi.fn(async () => {}) }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings } }))

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }
const t = (key: StringKey, params?: Record<string, string>) => translate('en', key, params)
const disposals: Array<() => void | Promise<void>> = []
beforeEach(() => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null))
afterEach(async () => {
  for (const dispose of disposals.splice(0).reverse()) await dispose()
  await forgetConfiguration()
  vi.restoreAllMocks()
})

type Call = { name: string; input: Record<string, unknown> }
function response(calls: Call[] = [], text = '') {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: text,
            ...(calls.length
              ? {
                  tool_calls: calls.map((call, i) => ({
                    id: `provider-${i}`,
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
}

async function fixture(replies: Response[]) {
  await setConfiguration({
    provider: 'openai',
    apiKey: 'DOCS_DOCK_TEST_KEY',
    model: 'mock-model',
    remember: false,
  })
  const api = new Proxy(
    {
      consumePendingOpenDocx: async () => null,
      consumeNewBlankDoc: async () => true,
      consumeAiDocContent: async () => null,
      getSystemLocale: async () => 'en',
    } as unknown as DesktopApi,
    {
      get(target, key) {
        return key in target
          ? Reflect.get(target, key)
          : String(key).startsWith('on')
            ? () => () => {}
            : vi.fn(async () => null)
      },
    },
  )
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  const release = runtimeRoot(() => {
    controller = createDocumentController({
      host: api,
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
    content: ['Original selected words remain.', 'Another paragraph stays intact.'].map((text) => ({
      type: 'docParagraph',
      content: [{ type: 'text', text }],
    })),
  })
  flushSync()
  const launches: AgentLaunchRequest[] = []
  const host = { requestAgent: (request: AgentLaunchRequest) => launches.push(request) }
  const context = {
    agentSessionId: 'dock-session',
    agentHost: host as unknown as AgentHostPort,
  } as EditorContext
  const mount = createDocsAgentMount(controller, context)!
  const fetch = vi.fn<typeof globalThis.fetch>()
  for (const reply of replies) fetch.mockResolvedValueOnce(reply)
  fetch.mockResolvedValue(response([], 'Done.'))
  const session = createAgentSession({ surface: mount.surface, sessionId: 'dock-session', fetch })
  const model = createAgentPanelModel(session)
  const presets = await loadDocsAgentPresets('en')
  const inspected = await session.inspect()
  if (!inspected.ok) throw new Error(inspected.message)
  const launcher = createAgentPanelLauncher({
    sessionId: 'dock-session',
    sourceGeneration: inspected.value.stamp.sourceGeneration,
    session,
    model,
    resolvePreset: (id) => presets.find((preset) => preset.id === id),
    onOpen: () => {},
  })
  disposals.push(
    () => mount.dispose(),
    () => model.dispose(),
    () => session.dispose(),
  )
  /** What the shell dock does with the editor's launch: route it to the launcher. */
  const dispatch = async () => {
    const request = launches.at(-1)
    if (!request) throw new Error('The editor did not launch')
    return launcher.launch(request)
  }
  const userText = (call = 0) => {
    const body = JSON.parse(String(fetch.mock.calls[call][1]!.body)) as {
      messages: { role: string; content: unknown }[]
    }
    return JSON.stringify(body.messages.filter((message) => message.role === 'user'))
  }
  return { controller, launches, dispatch, fetch, session, userText }
}
const texts = (f: Awaited<ReturnType<typeof fixture>>) =>
  [0, 1].map((i) => f.controller.editor.state.doc.child(i).textContent)

it.each([
  ['docs.summarize', 'aiSummarizePrompt'],
  ['docs.polish', 'aiPolishPrompt'],
] as const)(
  'Docs ribbon, review and context menu AI actions launch trusted presets: %s sends the original instruction and document context',
  async (id, prompt) => {
    const f = await fixture([])
    f.controller.editor.commands.setTextSelection(3)
    f.controller.ribbonActions.onAiPreset(id)
    expect(f.launches.at(-1)).toEqual({
      requestId: expect.any(String),
      sessionId: 'dock-session',
      intent: 'send-preset',
      presetId: id,
    })
    expect(await f.dispatch()).toMatchObject({ ok: true, value: { kind: 'sent' } })
    expect(f.fetch).toHaveBeenCalledOnce()
    expect(f.userText()).toContain(JSON.stringify(t(prompt)).slice(1, -1))
    expect(f.userText()).toContain('Original selected words remain.')
    expect(f.userText()).toContain('Another paragraph stays intact.')
    expect(texts(f)).toEqual(['Original selected words remain.', 'Another paragraph stays intact.'])
  },
)

it('Docs ribbon, review and context menu AI actions launch trusted presets: Polish edits only the frozen selection and undoes', async () => {
  const f = await fixture([
    response([{ name: 'replace_selection', input: { html: '<p>polished words</p>' } }]),
  ])
  f.controller.editor.commands.setTextSelection({ from: 10, to: 24 })
  f.controller.ribbonActions.onAiPreset('docs.polish-selection')
  expect(f.launches.at(-1)?.selectionId).toEqual(expect.any(String))
  // The live selection moves before the run starts; the capture stays frozen.
  f.controller.editor.commands.setTextSelection(f.controller.editor.state.doc.content.size - 2)
  const reply = await f.dispatch()
  expect(reply).toMatchObject({ ok: true, value: { kind: 'sent' } })
  expect(f.userText()).toContain(JSON.stringify(t('aiPolishSelectionPrompt')).slice(1, -1))
  expect(f.userText()).toContain('selected words')
  expect(texts(f)).toEqual(['Original polished words remain.', 'Another paragraph stays intact.'])
  if (!reply.ok || reply.value.kind !== 'sent') throw new Error('not sent')
  expect(await f.session.undo({ runId: reply.value.run.runId })).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
  expect(texts(f)).toEqual(['Original selected words remain.', 'Another paragraph stays intact.'])
})

it('Docs ribbon, review and context menu AI actions launch trusted presets: Tidy formats without rewriting and undoes', async () => {
  const f = await fixture([
    response([
      {
        name: 'apply_ops',
        input: {
          ops: [
            {
              op: 'setParagraphFormat',
              target: { nodeType: 'docParagraph', scope: 'document' },
              align: 'center',
            },
          ],
        },
      },
    ]),
  ])
  f.controller.ribbonActions.onAiPreset('docs.tidy')
  const reply = await f.dispatch()
  expect(reply).toMatchObject({ ok: true, value: { kind: 'sent' } })
  expect(f.userText()).toContain(JSON.stringify(t('aiTidyPrompt')).slice(1, -1))
  expect(texts(f)).toEqual(['Original selected words remain.', 'Another paragraph stays intact.'])
  f.controller.editor.state.doc.forEach((node) => expect(node.attrs.align).toBe('center'))
  if (!reply.ok || reply.value.kind !== 'sent') throw new Error('not sent')
  await f.session.undo({ runId: reply.value.run.runId })
  f.controller.editor.state.doc.forEach((node) => expect(node.attrs.align).not.toBe('center'))
})

it('Docs ribbon, review and context menu AI actions launch trusted presets: Synonyms quotes the captured word', async () => {
  const f = await fixture([])
  f.controller.editor.commands.setTextSelection({ from: 10, to: 18 })
  f.controller.ribbonActions.onAiPreset('docs.synonyms')
  expect(await f.dispatch()).toMatchObject({ ok: true, value: { kind: 'sent' } })
  expect(f.userText()).toContain(
    JSON.stringify(t('appSynonymsPrompt', { text: 'selected' })).slice(1, -1),
  )
  expect(texts(f)[0]).toBe('Original selected words remain.')
})

it('Docs Ask AI Send now sends the typed instruction with the selection through the dock', async () => {
  const f = await fixture([])
  f.controller.editor.commands.setTextSelection({ from: 10, to: 24 })
  f.controller.askSendNow('Make it formal')
  expect(f.launches.at(-1)).toMatchObject({ intent: 'send', instruction: 'Make it formal' })
  expect(f.launches.at(-1)?.selectionId).toEqual(expect.any(String))
  expect(await f.dispatch()).toMatchObject({ ok: true, value: { kind: 'sent' } })
  expect(f.userText()).toContain('Make it formal')
  expect(f.userText()).toContain('selected words')
})
