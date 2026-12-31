// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import PanelHost from './agent-panel-host/PanelHost.svelte'
import { createAgentPanelModel } from '../src/agent-panel'
import { agentInlines } from '../src/agent-panel-markdown'
import type {
  AgentSession,
  AgentSessionSnapshot,
  AgentSessionRunResult,
} from '../src/agent-session'
import type { AgentRunRecord } from '../src/agent-session'
import { agentPanelEnglish } from '../src/agent-panel-strings'
import { LANGS } from '@gladoffice/i18n'
import {
  createAgentPanelLocale,
  loadAgentPanelQueueStrings,
  loadAgentPanelStrings,
} from '../src/agent-panel-locale'
import { agentPanelQueueEnglish } from '../src/agent-panel-queue-strings'

const mounted: ReturnType<typeof mount>[] = []
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
})

function fakeSession() {
  let snapshot: AgentSessionSnapshot = {
    status: 'idle',
    access: { available: true, generation: 1 },
    context: null,
    messages: [],
    runs: [],
    runId: null,
    text: '',
    error: null,
    tools: [],
  }
  const listeners = new Set<(value: typeof snapshot) => void>()
  return {
    get snapshot() {
      return snapshot
    },
    subscribe(listener: (value: typeof snapshot) => void) {
      listeners.add(listener)
      listener(snapshot)
      return () => listeners.delete(listener)
    },
    emit(next: Partial<typeof snapshot>) {
      snapshot = { ...snapshot, ...next }
      for (const listener of listeners) listener(snapshot)
    },
    inspect: vi.fn(),
    send: vi.fn<AgentSession['send']>(async () => ({
      accepted: false,
      runId: '',
      outcome: 'error',
      text: '',
      changes: [],
      error: 'Rejected',
    })),
    stop: vi.fn(async () => {}),
    undo: vi.fn<AgentSession['undo']>(async () => ({ ok: true, value: 'undone' })),
    confirm: vi.fn<AgentSession['confirm']>(),
    deactivate: vi.fn(async () => {}),
    dispose: vi.fn(async () => {}),
  }
}

function setup(options: Parameters<typeof createAgentPanelModel>[1] = {}) {
  const session = fakeSession()
  const model = createAgentPanelModel(session as unknown as AgentSession, options)
  const target = document.createElement('div')
  document.body.append(target)
  const component = mount(PanelHost, {
    target,
    props: {
      initial: {
        model,
        lang: 'en',
        theme: 'light',
        strings: agentPanelEnglish,
        queueStrings: agentPanelQueueEnglish,
      },
    },
  })
  mounted.push(component)
  flushSync()
  return { session, model, target, component, ui: within(target) }
}

it('mount, context, queue, preset, locale and theme changes never send', () => {
  const { session, model, component } = setup()
  model.enqueue({
    id: 'queue-1',
    selectionId: 'captured-1',
    summary: 'Original selection',
    prompt: 'Summarize this',
  })
  model.selectQueued('queue-1')
  component.update({ lang: 'ar', theme: 'dark' })
  flushSync()
  expect(session.send).not.toHaveBeenCalled()
  expect(session.inspect).not.toHaveBeenCalled()
})

it('explicit Send forwards the captured selection and local image attachments', async () => {
  const { session, model, ui } = setup()
  model.enqueue({
    id: 'queue-1',
    selectionId: 'captured-1',
    summary: 'Original selection',
    prompt: 'Summarize this',
  })
  model.selectQueued('queue-1')
  model.addAttachments([
    { id: 'image-1', name: 'image.png', image: { mime: 'image/png', base64: 'aGVsbG8=' } },
  ])
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Send' }))
  await Promise.resolve()
  expect(session.send).toHaveBeenCalledTimes(1)
  expect(session.send).toHaveBeenCalledWith({
    text: 'Summarize this',
    selectionId: 'captured-1',
    attachments: [
      { id: 'image-1', name: 'image.png', image: { mime: 'image/png', base64: 'aGVsbG8=' } },
    ],
  })
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
async function settle() {
  await Promise.resolve()
  flushSync()
}
function run(runId = 'run-1', changes = ['Change receipt-1']): AgentRunRecord {
  return { runId, changes, undone: false }
}
const finished = (overrides: Partial<AgentSessionRunResult> = {}): AgentSessionRunResult => ({
  accepted: true,
  runId: 'run-1',
  outcome: 'finished',
  text: 'Done',
  changes: [],
  error: null,
  ...overrides,
})

it('rejected Send retains the draft and duplicate Send starts one request', async () => {
  const { session, model, ui } = setup()
  const sending = deferred<AgentSessionRunResult>()
  session.send.mockReturnValueOnce(sending.promise)
  model.setDraft('Keep this draft')
  model.addAttachments([{ id: 'local-1', name: 'notes.txt' }])
  flushSync()
  const send = ui.getByRole('button', { name: 'Send' })
  fireEvent.click(send)
  fireEvent.click(send)
  expect(session.send).toHaveBeenCalledTimes(1)
  sending.resolve(finished({ accepted: false, runId: '', outcome: 'error' }))
  await settle()
  expect((ui.getByLabelText('Your message') as HTMLTextAreaElement).value).toBe('Keep this draft')
  expect(model.snapshot.attachments).toHaveLength(1)
  expect(ui.getByRole('status').textContent).toContain('Your unsent draft is kept')
})

it('streaming updates preserve the next draft and do not duplicate transcript text', async () => {
  const { session, model, ui, target } = setup()
  const sending = deferred<AgentSessionRunResult>()
  session.send.mockReturnValueOnce(sending.promise)
  model.setDraft('First request')
  const task = model.send()
  session.emit({
    status: 'running',
    runId: 'run-1',
    messages: [{ role: 'user', text: 'First request' }],
    text: 'Partial',
  })
  flushSync()
  expect(model.snapshot.draft).toBe('')
  const input = ui.getByLabelText('Your message') as HTMLTextAreaElement
  input.focus()
  fireEvent.input(input, { target: { value: 'Next request' } })
  session.emit({ text: 'Partial answer' })
  flushSync()
  expect(input.value).toBe('Next request')
  expect(document.activeElement).toBe(input)
  expect(target.querySelector('[data-streaming]')?.textContent).toContain('Partial answer')
  session.emit({
    status: 'idle',
    displayMessages: [
      { role: 'user', text: 'First request', runId: 'run-1' },
      { role: 'assistant', text: 'Partial answer', runId: 'run-1' },
    ],
  })
  sending.resolve(finished())
  await task
  flushSync()
  expect(ui.getAllByText('Partial answer')).toHaveLength(1)
  expect(input.value).toBe('Next request')
  fireEvent.click(ui.getByRole('button', { name: 'Use last prompt' }))
  flushSync()
  expect(input.value).toBe('First request')
  expect(session.send).toHaveBeenCalledTimes(1)
})

it('Stop stays pending until the run ends and keeps its changes listed', async () => {
  const { session, ui } = setup()
  const stopped = deferred<void>()
  session.stop.mockImplementationOnce(() => {
    session.emit({ status: 'stopping' })
    return stopped.promise
  })
  session.emit({ status: 'running', runId: 'run-1', runs: [run('run-0')] })
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Stop' }))
  flushSync()
  expect(ui.getByRole('status').textContent).toContain('checking completed changes')
  // Stop keeps its place (and focus) while it waits, but does nothing more
  expect(ui.getByRole('button', { name: 'Stop' }).getAttribute('aria-disabled')).toBe('true')
  expect((ui.getByRole('button', { name: 'Undo run' }) as HTMLButtonElement).disabled).toBe(true)
  session.emit({ status: 'idle' })
  stopped.resolve()
  await settle()
  expect((ui.getByRole('button', { name: 'Undo run' }) as HTMLButtonElement).disabled).toBe(false)
  expect(ui.getByText('Change receipt-1')).toBeTruthy()
})

it('provider removal hides new AI actions but keeps Undo run available', async () => {
  const { session, ui } = setup()
  session.emit({ access: { available: false, generation: 2 }, runs: [run()] })
  flushSync()
  expect(ui.queryByRole('button', { name: 'Send' })).toBeNull()
  expect(ui.queryByRole('textbox')).toBeNull()
  fireEvent.click(ui.getByRole('button', { name: 'Undo run' }))
  await settle()
  expect(session.undo).toHaveBeenCalledWith('run-1')
  expect(session.send).not.toHaveBeenCalled()
})

it.each([
  ['not-latest', agentPanelEnglish.undoConflict],
  ['gone', agentPanelEnglish.undoExpired],
] as const)(
  'Undo run shows not-latest or gone without dropping the run: %s',
  async (status, message) => {
    const { session, ui } = setup()
    session.emit({ runs: [run('run-1', ['Change receipt-1', 'Change receipt-2'])] })
    session.undo.mockResolvedValueOnce({ ok: true, value: status })
    flushSync()
    fireEvent.click(ui.getByRole('button', { name: 'Undo run' }))
    await settle()
    expect(session.undo).toHaveBeenCalledWith('run-1')
    expect(ui.getByRole('status').textContent).toBe(message)
    expect(ui.getByText('Change receipt-2')).toBeTruthy()
    expect(ui.queryByRole('button', { name: 'Undo change' })).toBeNull()
  },
)

it.each([
  ['unauthorized', agentPanelEnglish.providerUnauthorized],
  ['rate-limit', agentPanelEnglish.providerRateLimited],
  ['network', agentPanelEnglish.providerUnreachable],
  ['endpoint', agentPanelEnglish.providerError],
  [null, agentPanelEnglish.actionFailed],
] as const)(
  'provider failures reach the panel as their kind, never as provider text: %s',
  (errorKind, message) => {
    const { session, ui } = setup()
    session.emit({ error: 'English diagnostic <b>not shown</b>', errorKind })
    flushSync()
    expect(ui.getByRole('status').textContent).toBe(message)
  },
)

it('a rate limit says when requests are taken again, in the status line and in the note', () => {
  const { session, ui } = setup()
  session.emit({ status: 'running', runId: 'r1', phase: 'waiting', wait: 20 })
  flushSync()
  expect(ui.getByRole('status').textContent).toBe(
    agentPanelEnglish.phaseWaiting.replace('{seconds}', '20'),
  )
  session.emit({
    status: 'idle',
    phase: null,
    error: 'not shown',
    errorKind: 'rate-limit',
    problem: 'rate-limit',
    wait: 340,
  })
  flushSync()
  expect(ui.getByRole('status').textContent).toBe(
    agentPanelEnglish.rateLimitWait.replace('{minutes}', '6'),
  )
})

it('switching session models isolates drafts, queues, messages and attachments', () => {
  const { session, model, component, ui } = setup()
  model.setDraft('Draft A')
  model.enqueue({ id: 'queue-a', selectionId: 'selection-a', summary: 'Selection A' })
  model.addAttachments([{ id: 'file-a', name: 'File A' }])
  session.emit({ messages: [{ role: 'assistant', text: 'Message A' }] })
  const otherSession = fakeSession()
  const otherModel = createAgentPanelModel(otherSession as unknown as AgentSession)
  otherModel.setDraft('Draft B')
  component.update({ model: otherModel })
  flushSync()
  expect((ui.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Draft B')
  expect(ui.queryByText('Message A')).toBeNull()
  expect(ui.queryByText('File A')).toBeNull()
  session.emit({ messages: [{ role: 'assistant', text: 'Late A' }] })
  flushSync()
  expect(ui.queryByText('Late A')).toBeNull()
  component.update({ model })
  flushSync()
  expect((ui.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Draft A')
  expect(ui.getByText('File A')).toBeTruthy()
  expect(ui.getByRole('button', { name: 'Use Selection A' })).toBeTruthy()
  expect(session.send).not.toHaveBeenCalled()
})

it('Enter sends, Shift+Enter and composition do not, and Escape stops', async () => {
  const { session, model, ui } = setup()
  const input = ui.getByRole('textbox')
  model.setDraft('Keyboard request')
  flushSync()
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
  expect(session.send).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter' })
  await settle()
  expect(session.send).toHaveBeenCalledTimes(1)
  session.emit({ status: 'running' })
  flushSync()
  // an Escape that cancels an input method's candidates is the input method's
  fireEvent.keyDown(input, { key: 'Escape', isComposing: true })
  expect(session.stop).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(session.stop).toHaveBeenCalledTimes(1)
  // focus on the Stop button (or anywhere in the panel) stops too
  fireEvent.keyDown(ui.getByRole('button', { name: 'Stop' }), { key: 'Escape' })
  expect(session.stop).toHaveBeenCalledTimes(2)
})

it('live locale and theme preserve focus and use RTL direction', () => {
  const { session, model, component, ui } = setup()
  model.setDraft('A draft that stays')
  flushSync()
  const input = ui.getByLabelText('Your message') as HTMLTextAreaElement
  input.focus()
  const synthetic = Object.fromEntries(
    Object.entries(agentPanelEnglish).map(([key, value]) => [key, `Updated ${value}`]),
  ) as { [K in keyof typeof agentPanelEnglish]: string }
  for (const lang of ['ar', 'he', 'en']) {
    component.update({ lang, theme: 'dark', strings: synthetic })
    flushSync()
    expect(ui.getByRole('complementary').getAttribute('dir')).toBe(lang === 'en' ? 'ltr' : 'rtl')
    expect(ui.getByRole('complementary').getAttribute('data-theme')).toBe('dark')
    expect(ui.getByLabelText('Updated Your message')).toBe(input)
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('A draft that stays')
  }
  expect(session.send).not.toHaveBeenCalled()
})

it('late attachment preparation after disposal does not populate another session', async () => {
  const preparing = deferred<{ id: string; name: string }[]>()
  const { model } = setup({ prepareAttachments: () => preparing.promise })
  const task = model.prepareAttachments([new File(['local'], 'notes.txt')])
  model.dispose()
  preparing.resolve([{ id: 'local-1', name: 'notes.txt' }])
  await task
  expect(model.snapshot.attachments).toEqual([])
  expect(model.snapshot.disposed).toBe(true)
})

it('panel text escapes model content and never starts resource requests', () => {
  const { session, target, ui } = setup()
  const untrusted = '<img src="https://invalid.example/private" onerror="alert(1)">'
  session.emit({
    displayMessages: [{ role: 'assistant', text: untrusted, runId: 'run-1' }],
    tools: [
      {
        call: { id: 'call-1', name: 'read', input: {} },
        execution: {
          output: untrusted,
          summary: 'Read text',
          display: { kind: 'images', items: [{ url: 'https://invalid.example/image.png' }] },
        },
      },
    ],
  })
  flushSync()
  expect(ui.getAllByText(untrusted)).toHaveLength(2)
  expect(target.querySelector('img,iframe,script,a[href]')).toBeNull()
})

it('unconfigured empty sessions render no AI controls', () => {
  const { session, target } = setup()
  session.emit({ access: { available: false, generation: 2 } })
  flushSync()
  expect(target.querySelector('aside,button,textarea')).toBeNull()
})

it('clipboard and picker files use only the trusted local attachment port', async () => {
  const prepareAttachments = vi.fn(async (files: readonly File[]) =>
    files.map((file) => ({ id: `file-${file.name}`, name: file.name })),
  )
  const { session, ui, target } = setup({ prepareAttachments })
  const pasted = new File(['image'], 'pasted.png', { type: 'image/png' })
  fireEvent.paste(ui.getByRole('textbox'), { clipboardData: { files: [pasted] } })
  await settle()
  expect(prepareAttachments).toHaveBeenCalledWith([pasted])
  expect(ui.getByText('pasted.png')).toBeTruthy()
  const picked = new File(['notes'], 'picked.txt', { type: 'text/plain' })
  fireEvent.change(target.querySelector('input[type="file"]')!, { target: { files: [picked] } })
  await settle()
  expect(prepareAttachments).toHaveBeenLastCalledWith([picked])
  expect(ui.getByText('picked.txt')).toBeTruthy()
  fireEvent.click(ui.getByRole('button', { name: 'Remove pasted.png' }))
  flushSync()
  expect(ui.queryByText('pasted.png')).toBeNull()
  expect(session.send).not.toHaveBeenCalled()
})

it('an explicit focus request cannot steal a newer control focus', async () => {
  const { component, ui } = setup()
  const newer = document.createElement('button')
  document.body.append(newer)
  component.update({ focusRequest: 1 })
  flushSync()
  newer.focus()
  await settle()
  expect(document.activeElement).toBe(newer)
  component.update({ focusRequest: 2 })
  await settle()
  await settle()
  expect(document.activeElement).toBe(ui.getByRole('textbox'))
})

it('a panel mounted with an earlier focus request never takes the focus', async () => {
  // the dock remounts its panel when the conversation changes; the request it carries is old
  const outside = document.createElement('button')
  document.body.append(outside)
  outside.focus()
  const session = fakeSession()
  const model = createAgentPanelModel(session as unknown as AgentSession)
  const target = document.createElement('div')
  document.body.append(target)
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
          focusRequest: 3,
        },
      },
    }),
  )
  flushSync()
  await settle()
  await settle()
  expect(document.activeElement).toBe(outside)
})

it('closing does not override the host focus target', () => {
  const original = document.createElement('button')
  const hostTarget = document.createElement('button')
  document.body.append(original, hostTarget)
  original.focus()
  const { component, ui } = setup()
  component.update({ onClose: () => hostTarget.focus() })
  flushSync()
  ui.getByRole('textbox').focus()
  fireEvent.click(ui.getByRole('button', { name: 'Close AI panel' }))
  expect(document.activeElement).toBe(hostTarget)
})

it('configuring a provider does not revive an unavailable focus request', async () => {
  const { session, component } = setup()
  const settingsInput = document.createElement('input')
  document.body.append(settingsInput)
  session.emit({ access: { available: false, generation: 2 } })
  component.update({ focusRequest: 1 })
  flushSync()
  settingsInput.focus()
  session.emit({ access: { available: true, generation: 3 } })
  await settle()
  await settle()
  expect(document.activeElement).toBe(settingsInput)
})

it('a newer draft typed during preparation keeps its captured scope and attachments', async () => {
  const { session, model } = setup()
  const sending = deferred<AgentSessionRunResult>()
  session.send.mockReturnValueOnce(sending.promise)
  model.enqueue({
    id: 'scope',
    selectionId: 'original-scope',
    summary: 'Captured target',
    prompt: 'First request',
  })
  model.selectQueued('scope')
  model.addAttachments([{ id: 'image', name: 'reference.png' }])
  const task = model.send()
  session.emit({ status: 'preparing', runId: 'run-1' })
  model.setDraft('A newer request using the same target')
  session.emit({ status: 'running' })
  expect(model.snapshot.draft).toBe('A newer request using the same target')
  expect(model.snapshot.activeId).toBe('scope')
  expect(model.snapshot.attachments.map((item) => item.id)).toEqual(['image'])
  sending.resolve(finished())
  await task
})

it('queued selection removal and replacement stay disabled while a run is active', () => {
  const { session, model, ui } = setup()
  model.enqueue({ id: 'a', selectionId: 'selection-a', summary: 'Selection A', prompt: 'Edit A' })
  model.enqueue({ id: 'b', selectionId: 'selection-b', summary: 'Selection B', prompt: 'Edit B' })
  model.selectQueued('a')
  session.emit({ status: 'running', runId: 'run-1' })
  flushSync()
  expect(
    (ui.getByRole('button', { name: 'Remove queued selection Selection B' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
  expect((ui.getByRole('button', { name: 'Use Selection B' }) as HTMLButtonElement).disabled).toBe(
    true,
  )
  model.removeQueued('a')
  model.selectQueued('b')
  expect(model.snapshot.queue).toHaveLength(2)
  expect(model.snapshot.activeId).toBe('a')
})

it('editor-owned batch queue renders Locate, editable instructions, discard and confirmed Clear', async () => {
  const port = {
    snapshot: {
      items: [
        { id: 'live', summary: 'Live passage', instruction: 'Original instruction', live: true },
        {
          id: 'orphan',
          summary: 'Captured orphan label',
          instruction: 'Old instruction',
          live: false,
        },
      ],
      maxItems: 20,
      maxInstructionLength: 200,
    },
    subscribe(listener: (value: any) => void) {
      listener(this.snapshot)
      return () => {}
    },
    locate: vi.fn(),
    editInstruction: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    consume: vi.fn(),
    releaseBatch: vi.fn(),
    prepareBatch: vi.fn(async () => null),
  }
  const confirmClear = vi.fn(async () => false)
  const { ui } = setup({ editQueue: { port, confirmClear } })
  const queue = within(ui.getByRole('region', { name: 'Queued edits' }))
  expect(queue.getByText('The original passage is no longer available.')).toBeTruthy()
  fireEvent.click(queue.getAllByRole('button', { name: 'Locate passage' })[0])
  await settle()
  expect(port.locate).toHaveBeenCalledWith('live')
  expect(
    (queue.getAllByRole('button', { name: 'Locate passage' })[1] as HTMLButtonElement).disabled,
  ).toBe(true)
  fireEvent.click(queue.getAllByRole('button', { name: 'Edit instruction' })[0])
  flushSync()
  let input = queue.getByLabelText('Instruction')
  fireEvent.input(input, { target: { value: 'Canceled instruction' } })
  fireEvent.keyDown(input, { key: 'Escape' })
  flushSync()
  expect(port.editInstruction).not.toHaveBeenCalled()
  fireEvent.click(queue.getAllByRole('button', { name: 'Edit instruction' })[0])
  flushSync()
  input = queue.getByLabelText('Instruction')
  fireEvent.input(input, { target: { value: '  Updated instruction  ' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await settle()
  expect(port.editInstruction).toHaveBeenCalledWith('live', 'Updated instruction')
  fireEvent.click(queue.getAllByRole('button', { name: 'Discard queued edit' })[1])
  await settle()
  expect(port.remove).toHaveBeenCalledWith('orphan')
  fireEvent.click(queue.getByRole('button', { name: 'Clear queue' }))
  await settle()
  expect(confirmClear).toHaveBeenCalledWith(2)
  expect(port.clear).not.toHaveBeenCalled()
})

it('all 21 real locale bundles switch the live panel and queue without losing draft or focus', async () => {
  const port = {
    snapshot: {
      items: [
        {
          id: 'live',
          summary: 'Captured passage',
          instruction: 'Keep this instruction',
          live: true,
        },
      ],
      maxItems: 20,
      maxInstructionLength: 200,
    },
    subscribe(listener: (value: any) => void) {
      listener(this.snapshot)
      return () => {}
    },
    locate: vi.fn(),
    editInstruction: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    consume: vi.fn(),
    releaseBatch: vi.fn(),
    prepareBatch: vi.fn(async () => null),
  }
  const { session, model, component, ui } = setup({
    editQueue: { port, confirmClear: async () => false },
  })
  const locale = createAgentPanelLocale()
  // the 40 dictionaries transform at once rather than one by one inside the switching loop
  await Promise.all(
    LANGS.filter((lang) => lang !== 'en').flatMap((lang) => [
      loadAgentPanelStrings(lang),
      loadAgentPanelQueueStrings(lang),
    ]),
  )
  model.setDraft('Preserve this draft')
  flushSync()
  const input = ui.getByRole('textbox') as HTMLTextAreaElement
  input.focus()
  for (const lang of LANGS) {
    expect(await locale.changeLanguage(lang)).toBe(true)
    component.update(locale.snapshot)
    flushSync()
    expect(ui.getByLabelText(locale.snapshot.strings.prompt)).toBe(input)
    expect(ui.getByRole('region', { name: locale.snapshot.queueStrings.title })).toBeTruthy()
    expect(ui.getByRole('button', { name: locale.snapshot.queueStrings.send })).toBeTruthy()
    expect(input.value).toBe('Preserve this draft')
    expect(document.activeElement).toBe(input)
    expect(ui.getByText('Keep this instruction')).toBeTruthy()
    expect(ui.getByRole('complementary').getAttribute('dir')).toBe(
      ['ar', 'he'].includes(lang) ? 'rtl' : 'ltr',
    )
  }
  expect(session.send).not.toHaveBeenCalled()
  // a cold run transforms the 40 dictionary modules: past 5 s at load 24 even loaded at once
}, 30_000)

it('streamed output follows the transcript end without overriding a manual scroll', async () => {
  const { session, ui } = setup()
  const log = ui.getByRole('log')
  Object.defineProperties(log, {
    scrollHeight: { configurable: true, value: 600 },
    clientHeight: { configurable: true, value: 100 },
  })
  session.emit({ status: 'running', runId: 'run-1', text: 'First streamed part' })
  await settle()
  await settle()
  expect(log.scrollTop).toBe(600)
  log.scrollTop = 100
  fireEvent.scroll(log)
  session.emit({ text: 'Second streamed part' })
  await settle()
  await settle()
  expect(log.scrollTop).toBe(100)
})

it('tool-call-only assistant messages do not render empty transcript bubbles', () => {
  const { session, ui } = setup()
  session.emit({
    messages: [
      { role: 'assistant', text: '', toolCalls: [{ id: 'call', name: 'read', input: {} }] },
    ],
  })
  flushSync()
  expect(ui.queryByRole('heading', { name: 'Assistant' })).toBeNull()
})

it('a running tool row shows how far the tool has come', () => {
  const { session, ui } = setup()
  const call = { id: 'call-1', name: 'pdf_ocr', input: {} }
  session.emit({ status: 'running', tools: [{ call }] })
  flushSync()
  // the step is described, never by its tool name
  expect(document.body.textContent).not.toContain('pdf_ocr')
  expect(ui.getAllByText('Working…').length).toBeGreaterThan(0)
  session.emit({ status: 'running', tools: [{ call, progress: { done: 3, total: 12 } }] })
  flushSync()
  expect(ui.getAllByText('Working… 3 of 12').length).toBeGreaterThan(0)
})

it('a destructive call waits in the panel for Allow once or Deny', async () => {
  const { session, ui } = setup()
  const call = { id: 'call-1', name: 'pdf_pages_delete', input: {} }
  session.emit({
    status: 'running',
    tools: [{ call }],
    confirm: { id: 'confirm-1', tool: call.name, notice: { kind: 'delete-pages', count: 12 } },
  })
  flushSync()
  expect(ui.getByText('Allow this action?')).toBeTruthy()
  expect(ui.getByText('Delete pages: 12')).toBeTruthy()
  await fireEvent.click(ui.getByRole('button', { name: 'Deny' }))
  expect(session.confirm).toHaveBeenLastCalledWith('confirm-1', false)
  session.emit({
    confirm: {
      id: 'confirm-2',
      tool: 'tab_close',
      notice: { kind: 'close-discard', name: 'Q3.xlsx' },
    },
  })
  flushSync()
  expect(ui.getByText('Close “Q3.xlsx” and discard its unsaved changes')).toBeTruthy()
  await fireEvent.click(ui.getByRole('button', { name: 'Allow once' }))
  expect(session.confirm).toHaveBeenLastCalledWith('confirm-2', true)
  session.emit({ confirm: null })
  flushSync()
  expect(ui.queryByText('Allow this action?')).toBeNull()
})

it('a question the desktop app asks in its own dialog only shows that the agent waits', () => {
  const { session, ui } = setup()
  session.emit({
    status: 'running',
    confirm: { id: 'confirm-1', tool: 'Edit the heading', notice: null, inDialog: true },
  })
  flushSync()
  expect(ui.getByText('Allow this action?')).toBeTruthy()
  expect(ui.getByText(agentPanelEnglish.confirmInDialog)).toBeTruthy()
  expect(ui.queryByRole('button', { name: 'Allow once' })).toBeNull()
  expect(ui.queryByRole('button', { name: 'Deny' })).toBeNull()
  session.emit({ confirm: null })
  flushSync()
  expect(ui.queryByText(agentPanelEnglish.confirmInDialog)).toBeNull()
})

it('a document opened from a file shows the file hint before the first Send', async () => {
  const opened = setup({ fromFile: () => true })
  expect(opened.ui.getByText(agentPanelEnglish.fileHint)).toBeTruthy()
  opened.model.setDraft('Summarize')
  await opened.model.send()
  flushSync()
  expect(opened.ui.getByText(agentPanelEnglish.fileHint)).toBeTruthy()
  expect(opened.model.snapshot.fileHint).toBe(true)
  // a document created here never shows it
  const created = setup({ fromFile: () => false })
  created.model.setDraft('Summarize')
  await created.model.send()
  flushSync()
  expect(created.model.snapshot.fileHint).toBe(false)
})

it('page citations of PDF, Slides and Design answers are links like Docs and Sheets ones', () => {
  expect(
    agentInlines(
      'See [page 3](pagenav://3), [slide 12](pagenav://12) and [B2](sheetnav://B2); not [x](pagenav://0) or [y](https://example.com).',
    ),
  ).toEqual([
    { kind: 'text', text: 'See ' },
    { kind: 'link', label: 'page 3', href: 'pagenav://3' },
    { kind: 'text', text: ', ' },
    { kind: 'link', label: 'slide 12', href: 'pagenav://12' },
    { kind: 'text', text: ' and ' },
    { kind: 'link', label: 'B2', href: 'sheetnav://B2' },
    { kind: 'text', text: '; not [x](pagenav://0) or [y](https://example.com).' },
  ])
})

it('a failed Send that said nothing gives the draft back and offers Retry', async () => {
  const { session, model, ui } = setup()
  const user = { role: 'user' as const, text: 'Fix it', runId: 'r1' }
  const failed = {
    role: 'note' as const,
    note: 'failed' as const,
    text: '' as const,
    runId: 'r1',
    errorKind: 'network' as const,
  }
  session.send.mockImplementation(async () => {
    session.emit({ status: 'running', runId: 'r1', displayMessages: [user] })
    session.emit({ status: 'idle', error: 'down', displayMessages: [user, failed] })
    return {
      accepted: true,
      runId: 'r1',
      outcome: 'error',
      text: '',
      changes: [],
      error: 'down',
      errorKind: 'network',
    }
  })
  model.setDraft('Fix it')
  await model.send()
  flushSync()
  // the words stay in the transcript, with the cause, and the composer has them back
  expect(ui.getByText('Fix it')).toBeTruthy()
  expect(ui.getByText(/This request did not finish\./).textContent).toContain(
    agentPanelEnglish.providerUnreachable,
  )
  expect(model.snapshot.draft).toBe('Fix it')
  await fireEvent.click(ui.getByRole('button', { name: 'Retry' }))
  expect(session.send).toHaveBeenCalledTimes(2)
  expect(session.send).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Fix it' }))
})

it('a run without an answer, a stopped run and a long prompt read clearly in the dock', () => {
  const { session, ui } = setup()
  const prompt = Array.from({ length: 30 }, (_, line) => `line ${line + 1}`).join('\n')
  session.emit({
    stopped: true,
    displayMessages: [
      { role: 'user', text: prompt, runId: 'r1' },
      { role: 'note', note: 'final', text: '', runId: 'r1', changes: ['Inserted 2 blocks'] },
      { role: 'user', text: 'More', runId: 'r2' },
      { role: 'note', note: 'stopped', text: '', runId: 'r2' },
    ],
  })
  flushSync()
  expect(ui.getByText('Finished. Changes made (1): Inserted 2 blocks')).toBeTruthy()
  expect(ui.getByText(agentPanelEnglish.stoppedNote)).toBeTruthy()
  expect(ui.getByRole('status').textContent).toContain('Stopped')
  // the long prompt shows its first 20 lines until the user unfolds it
  expect(document.body.textContent).toContain('line 20')
  expect(document.body.textContent).not.toContain('line 21')
  fireEvent.click(ui.getByRole('button', { name: 'Show more' }))
  flushSync()
  expect(document.body.textContent).toContain('line 30')
  // Show less folds it back
  fireEvent.click(ui.getByRole('button', { name: 'Show less' }))
  flushSync()
  expect(document.body.textContent).not.toContain('line 21')
})

it('the dock Stop of a long-form write stops the write itself, for Keep or Discard', async () => {
  const stopWriter = vi.fn(() => true)
  const { session, ui } = setup({ stopWriter })
  session.emit({ status: 'running', runId: 'r1' })
  flushSync()
  const stop = ui.getByRole('button', { name: 'Stop' })
  stop.focus()
  await fireEvent.click(stop)
  expect(stopWriter).toHaveBeenCalledOnce()
  expect(session.stop).not.toHaveBeenCalled()
  // Send and Stop are one control: focus stays on it when the run ends
  session.emit({ status: 'idle' })
  flushSync()
  expect(document.activeElement?.textContent).toBe('Send')
})

it('a call the editor could not check and another tab are asked about in plain words', () => {
  const { session, ui } = setup()
  session.emit({
    status: 'running',
    confirm: { id: 'c1', tool: 'append', notice: null },
  })
  flushSync()
  expect(ui.getByText(agentPanelEnglish.confirmUnchecked)).toBeTruthy()
  session.emit({
    confirm: { id: 'c2', tool: 'tab_execute', notice: { kind: 'use-other-tab', name: 'Q3.xlsx' } },
  })
  flushSync()
  expect(ui.getByText('Read and change another tab: “Q3.xlsx”')).toBeTruthy()
  // a notice that names what it acts on says so
  session.emit({
    confirm: {
      id: 'c3',
      tool: 'pdf_pages_delete',
      notice: { kind: 'delete-pages', count: 2, name: '4, 5' },
    },
  })
  flushSync()
  expect(ui.getByText('Delete pages: 4, 5')).toBeTruthy()
})

// AI evaluation 2026-11-05: "Delete or replace a large part of the document (items: 11)"
it('a large deletion names what it counts', () => {
  const { session, ui } = setup()
  const units = {
    paragraphs: 'Delete or replace paragraphs: 12',
    lines: 'Delete or replace lines: 60',
    bars: 'Delete or empty bars: 8',
    elements: 'Delete elements: 11',
    seconds: 'Delete or cut seconds of sound: 40',
  } as const
  for (const [unit, text] of Object.entries(units)) {
    const count = Number(text.split(': ')[1])
    session.emit({
      status: 'running',
      confirm: {
        id: unit,
        tool: 'apply_ops',
        notice: { kind: 'delete-content', count, unit: unit as keyof typeof units },
      },
    })
    flushSync()
    expect(ui.getByText(text)).toBeTruthy()
  }
})

it('the status line says what the model is doing, and a failure names the provider problem', async () => {
  const { session, ui } = setup()
  session.emit({ status: 'running', runId: 'r1', phase: 'thinking' })
  flushSync()
  expect(ui.getByRole('status').textContent).toContain('Thinking…')
  session.emit({ phase: 'tool-input' })
  flushSync()
  expect(ui.getByRole('status').textContent).toContain('Writing the next step…')
  session.emit({
    status: 'idle',
    phase: null,
    displayMessages: [
      { role: 'user', text: 'Hi', runId: 'r1' },
      {
        role: 'note',
        note: 'failed',
        text: '',
        runId: 'r1',
        errorKind: 'endpoint',
        problem: 'model',
      },
    ],
  })
  await vi.waitFor(() => {
    flushSync()
    expect(ui.getByText(/This request did not finish\./).textContent).toContain(
      'does not know this model ID',
    )
  })
})

it('the selected context shows once, as the scope chip, and the queue lists the others', () => {
  const { model, ui } = setup()
  model.enqueue({ id: 'a', selectionId: 'selection-a', summary: 'Bar 1 note 1 to 4' })
  model.selectQueued('a')
  flushSync()
  expect(ui.getAllByText('Bar 1 note 1 to 4')).toHaveLength(1)
  expect(ui.queryByRole('region', { name: 'Selection queue' })).toBeNull()
  model.enqueue({ id: 'b', selectionId: 'selection-b', summary: 'Bar 2' })
  flushSync()
  expect(ui.getAllByText('Bar 1 note 1 to 4')).toHaveLength(1)
  expect(ui.getByRole('button', { name: 'Use Bar 2' })).toBeTruthy()
  model.clearSelection()
  flushSync()
  expect(ui.getByRole('button', { name: 'Use Bar 1 note 1 to 4' })).toBeTruthy()
})

it('the dock warns when a picture is attached for a model that cannot read pictures', () => {
  const { model, component, ui } = setup()
  model.addAttachments([
    { id: 'image-1', name: 'image.png', image: { mime: 'image/png', base64: 'aGVsbG8=' } },
  ])
  flushSync()
  expect(ui.queryByText(agentPanelEnglish.picturesUnsupported)).toBeNull()
  component.update({ pictures: false })
  flushSync()
  expect(ui.getByText(agentPanelEnglish.picturesUnsupported)).toBeTruthy()
  model.removeAttachment('image-1')
  model.addAttachments([{ id: 'notes', name: 'notes.txt' }])
  flushSync()
  expect(ui.queryByText(agentPanelEnglish.picturesUnsupported)).toBeNull()
})

it('a preset chip puts its prompt in the composer and Send sends it', async () => {
  const { session, ui, component } = setup()
  component.update({
    presets: [{ id: 'sum', label: 'Summarize', prompt: 'Summarize the document in 3 lines' }],
  })
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Summarize' }))
  flushSync()
  expect(ui.getByRole('textbox')).toHaveProperty('value', 'Summarize the document in 3 lines')
  // choosing a preset never sends by itself
  expect(session.send).not.toHaveBeenCalled()
  fireEvent.click(ui.getByRole('button', { name: 'Send' }))
  await Promise.resolve()
  expect(session.send).toHaveBeenCalledWith(
    expect.objectContaining({ text: 'Summarize the document in 3 lines' }),
  )
})

it('Use, × on a queued selection and the scope chip × choose, drop and clear what Send carries', async () => {
  const { session, model, ui } = setup()
  model.enqueue({ id: 'a', selectionId: 'selection-a', summary: 'Bar 1' })
  model.enqueue({ id: 'b', selectionId: 'selection-b', summary: 'Bar 2' })
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Use Bar 2' }))
  flushSync()
  expect(ui.queryByRole('button', { name: 'Use Bar 2' })).toBeNull()
  fireEvent.click(ui.getByRole('button', { name: 'Remove queued selection Bar 1' }))
  flushSync()
  expect(ui.queryByRole('button', { name: 'Use Bar 1' })).toBeNull()
  model.setDraft('Transpose it')
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Send' }))
  await Promise.resolve()
  expect(session.send).toHaveBeenLastCalledWith(
    expect.objectContaining({ text: 'Transpose it', selectionId: 'selection-b' }),
  )
  // the scope chip's × clears the selected context: the next Send carries none
  model.enqueue({ id: 'c', selectionId: 'selection-c', summary: 'Bar 3' })
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Use Bar 3' }))
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Clear selected context' }))
  flushSync()
  expect(ui.getByRole('button', { name: 'Use Bar 3' })).toBeTruthy()
  model.setDraft('Again')
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Send' }))
  await Promise.resolve()
  expect(session.send.mock.lastCall![0]).not.toHaveProperty('selectionId')
})

it('the panel close button asks the host to close it', () => {
  const onClose = vi.fn()
  const { ui, component } = setup()
  component.update({ onClose })
  flushSync()
  fireEvent.click(ui.getByRole('button', { name: 'Close AI panel' }))
  expect(onClose).toHaveBeenCalledTimes(1)
})
