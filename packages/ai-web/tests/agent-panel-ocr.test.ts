// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import PanelHost from './agent-panel-host/PanelHost.svelte'
import { createAgentPanelModel, type AgentPanelModelOptions } from '../src/agent-panel'
import type { AgentSession, AgentSessionSnapshot } from '../src/agent-session'
import { agentPanelEnglish } from '../src/agent-panel-strings'
import { agentPanelQueueEnglish } from '../src/agent-panel-queue-strings'
import { agentAttachmentEnglish } from '../src/agent-attachments-strings'
import { AgentAttachmentError } from '../src/agent-attachments'

const mounted: ReturnType<typeof mount>[] = []
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
})

function setup(options: AgentPanelModelOptions, attachmentStrings = true) {
  const snapshot: AgentSessionSnapshot = {
    status: 'idle',
    access: { available: true, generation: 1 },
    context: null,
    messages: [],
    receipts: [],
    current: null,
    runId: null,
    text: '',
    error: null,
    tools: [],
    undoneReceiptIds: [],
  }
  const session = {
    snapshot,
    subscribe(listener: (value: AgentSessionSnapshot) => void) {
      listener(snapshot)
      return () => {}
    },
    send: vi.fn(),
  }
  const model = createAgentPanelModel(session as unknown as AgentSession, options)
  const target = document.body.appendChild(document.createElement('div'))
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
          ...(attachmentStrings
            ? {
                attachmentStrings: {
                  ...agentAttachmentEnglish,
                  ocrToggle: 'en:ocrToggle',
                  needsOcr: 'en:needsOcr',
                },
              }
            : {}),
        },
      },
    }),
  )
  flushSync()
  return { model, session, ui: within(target), target }
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flushSync()
}

it('the OCR toggle is off by default and forwards the per-session choice', async () => {
  const set = vi.fn()
  const { model, ui, session } = setup({
    prepareAttachments: async () => [],
    ocr: { set },
  })
  const toggle = ui.getByRole('checkbox', { name: 'en:ocrToggle' }) as HTMLInputElement
  expect(toggle.checked).toBe(false)
  expect(model.snapshot.ocrEnabled).toBe(false)
  fireEvent.click(toggle)
  flushSync()
  expect(set).toHaveBeenLastCalledWith(true)
  expect(model.snapshot.ocrEnabled).toBe(true)
  expect(toggle.checked).toBe(true)
  fireEvent.click(toggle)
  flushSync()
  expect(set).toHaveBeenLastCalledWith(false)
  expect(session.send).not.toHaveBeenCalled()
})

it('a panel without an OCR port shows no toggle', () => {
  const { ui } = setup({ prepareAttachments: async () => [] })
  expect(ui.queryByRole('checkbox')).toBeNull()
})

it('attachment failures show the localized reason for their code', async () => {
  let fail: unknown = new AgentAttachmentError('needsOcr', 'Images need OCR.')
  const { model, ui, target } = setup({
    prepareAttachments: async () => {
      throw fail
    },
    ocr: { set: vi.fn() },
  })
  const input = target.querySelector<HTMLInputElement>('input[type="file"]')!
  fireEvent.change(input, {
    target: { files: [new File(['x'], 'photo.png', { type: 'image/png' })] },
  })
  await settle()
  expect(model.snapshot.attachmentError).toBe('needsOcr')
  expect(ui.getByText('en:needsOcr')).toBeTruthy()
  // Anything else keeps the generic message.
  fail = new Error('boom')
  fireEvent.change(input, {
    target: { files: [new File(['x'], 'other.txt', { type: 'text/plain' })] },
  })
  await settle()
  expect(model.snapshot.attachmentError).toBeNull()
  expect(ui.getByText(agentPanelEnglish.attachmentFailed)).toBeTruthy()
})

it('without localized attachment strings the English reason is shown', async () => {
  const { ui, target } = setup(
    {
      prepareAttachments: async () => {
        throw new AgentAttachmentError('tooMany', 'Too many.')
      },
    },
    false,
  )
  fireEvent.change(target.querySelector<HTMLInputElement>('input[type="file"]')!, {
    target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] },
  })
  await settle()
  expect(ui.getByText(agentAttachmentEnglish.tooMany)).toBeTruthy()
})
