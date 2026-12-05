// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Suggestion chips and composer tool buttons (docs/spec/ai-panel-runtime-ui.md).
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import PanelHost from './agent-panel-host/PanelHost.svelte'
import { createAgentPanelModel, type AgentPanelAction } from '../src/agent-panel'
import type { AgentSession, AgentSessionSnapshot } from '../src/agent-session'
import { agentPanelEnglish } from '../src/agent-panel-strings'
import { agentPanelQueueEnglish } from '../src/agent-panel-queue-strings'

const mounted: ReturnType<typeof mount>[] = []
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
})

function setup(
  displayMessages: AgentSessionSnapshot['displayMessages'],
  actions: readonly AgentPanelAction[] = [],
) {
  const snapshot: AgentSessionSnapshot = {
    status: 'idle',
    access: { available: true, generation: 1 },
    context: null,
    messages: [],
    ...(displayMessages ? { displayMessages } : {}),
    runs: [],
    runId: null,
    text: '',
    error: null,
    tools: [],
  }
  const session = {
    snapshot,
    subscribe(listener: (value: AgentSessionSnapshot) => void) {
      listener(snapshot)
      return () => {}
    },
    send: vi.fn(),
  }
  const model = createAgentPanelModel(session as unknown as AgentSession)
  const target = document.body.appendChild(document.createElement('div'))
  const presets = [{ id: 'pdf.summarize', label: 'Summarize', prompt: 'Summarize the PDF.' }]
  mounted.push(
    mount(PanelHost, {
      target,
      props: {
        initial: {
          model,
          lang: 'en',
          theme: 'light',
          strings: agentPanelEnglish,
          queueStrings: agentPanelQueueEnglish,
          presets,
          actions,
        },
      },
    }),
  )
  flushSync()
  return { model, session, ui: within(target), target }
}

it('suggestion chips show in the empty state and above the composer once there is a message', () => {
  const empty = setup(undefined)
  const log = empty.ui.getByRole('log', { name: agentPanelEnglish.conversation })
  const chip = within(log).getByRole('button', { name: 'Summarize' })
  fireEvent.click(chip)
  flushSync()
  expect(empty.model.snapshot.draft).toBe('Summarize the PDF.')
  expect(empty.session.send).not.toHaveBeenCalled()
  document.body.replaceChildren()

  const talking = setup([{ role: 'user', text: 'Hello', runId: 'run' }])
  const again = talking.ui.getByRole('button', { name: 'Summarize' })
  expect(talking.ui.getByRole('log').contains(again)).toBe(false)
  expect(again.closest('.presets')).not.toBeNull()
})

it('composer tool buttons run their action, show their pressed state and never send', () => {
  const run = vi.fn()
  const { ui, session, target } = setup(undefined, [
    {
      id: 'annotate',
      label: 'Annotate',
      title: 'Mark up this page for the AI',
      icon: '<svg data-icon="annotate"></svg>',
      pressed: true,
      run,
    },
  ])
  const button = ui.getByRole('button', { name: 'Annotate' })
  expect(button).toHaveProperty('title', 'Mark up this page for the AI')
  expect(button.getAttribute('aria-pressed')).toBe('true')
  expect(button.querySelector('svg[data-icon="annotate"]')).not.toBeNull()
  // after Attach-less composer controls, before Send
  const send = ui.getByRole('button', { name: agentPanelEnglish.send })
  expect(button.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(button)
  expect(run).toHaveBeenCalledTimes(1)
  expect(session.send).not.toHaveBeenCalled()
  expect(target.querySelector('[data-agent-action="annotate"]')).toBe(button)
})
