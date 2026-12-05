// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import { createAgentAttachmentRegistry } from '@gladoffice/ai-web/agent-attachments'
import { fakeSession } from '../agent-dock-fixtures'
import { loadDocsAgentPresets } from '@gladoffice/docs-core/ai/agent-presets'
import { loadSheetsAgentPresets } from '@gladoffice/ai-web/agent-panel-sheets-presets'
import { FakeTab, ai, lang, theme, workspace } from './fake-shell.svelte'

const notify = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/workspace.svelte', async () => {
  const shell = await import('./fake-shell.svelte')
  return { workspace: shell.workspace, ai: shell.ai, activeTab: shell.activeTab }
})
vi.mock('../../src/lib/theme.svelte', async () => ({
  theme: (await import('./fake-shell.svelte')).theme,
}))
vi.mock('../../src/i18n/runtime.svelte', async () => {
  const shell = await import('./fake-shell.svelte')
  return { currentLang: () => shell.lang.current, t: (key: string) => `shell:${key}` }
})
vi.mock('../../src/lib/notices.svelte', () => ({ notify }))
vi.mock('../../src/components/AgentStylePicker.svelte', async () => ({
  default: (await import('./FakeStylePicker.svelte')).default,
}))
vi.mock('../../src/style-service', () => ({ stylePickerService: async () => ({}) }))
vi.mock('../../src/components/AiSettings.svelte', async () => ({
  default: (await import('./FakeAiSettings.svelte')).default,
}))

const { default: AgentDock } = await import('../../src/components/AgentDock.svelte')
const { agentDock } = await import('../../src/lib/agent-dock.svelte')
const { dialogs } = await import('../../src/lib/dialogs.svelte')

let component: ReturnType<typeof mount> | undefined
let outside: HTMLButtonElement
beforeEach(() => {
  workspace.tabs = []
  workspace.active = 'home'
  ai.available = true
  lang.current = 'en'
  theme.effective = 'light'
  agentDock.open = false
  notify.mockClear()
  outside = document.createElement('button')
  outside.textContent = 'Editor'
  document.body.append(outside)
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

function addTab(id: string, kind = 'docs') {
  const fake = fakeSession(`s-${id}`)
  const tab = new FakeTab(id, kind, `s-${id}`)
  tab.agentSession = fake.session
  workspace.tabs.push(tab)
  return { tab: workspace.tabs.at(-1)!, fake }
}
function render() {
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(AgentDock, { target })
  flushSync()
  return target
}
const dock = () => document.getElementById('agent-dock')!
const settings = () => dock().querySelector<HTMLElement>('[data-fake-ai-settings]')
const composer = () => dock().querySelector('textarea')!

describe('AgentDock', () => {
  it('the dock never sends on mount, tab switch, language or theme change', async () => {
    const a = addTab('a')
    const b = addTab('b')
    workspace.active = 'a'
    render()
    expect(dock().hidden).toBe(true)
    agentDock.open = true
    flushSync()
    expect(dock().hidden).toBe(false)
    outside.focus()
    fireEvent.input(composer(), { target: { value: 'Draft for A' } })
    flushSync()
    workspace.active = 'b'
    flushSync()
    expect(composer().value).toBe('')
    expect(document.activeElement).toBe(outside)
    expect(a.fake.session.deactivate).toHaveBeenCalledTimes(1)
    workspace.active = 'a'
    flushSync()
    expect(composer().value).toBe('Draft for A')
    lang.current = 'ar'
    flushSync()
    await vi.waitFor(() => expect(dock().querySelector('aside')!.getAttribute('dir')).toBe('rtl'))
    expect(composer().value).toBe('Draft for A')
    theme.effective = 'dark'
    flushSync()
    expect(dock().querySelector('aside')!.dataset.theme).toBe('dark')
    expect(document.activeElement).toBe(outside)
    for (const { fake } of [a, b]) {
      expect(fake.session.send).not.toHaveBeenCalled()
      expect(fake.session.inspect).not.toHaveBeenCalled()
    }
  })

  it('an explicit open focuses the composer; Escape closes and returns focus', async () => {
    addTab('a')
    workspace.active = 'a'
    render()
    outside.focus()
    agentDock.open = true
    agentDock.focusRequest += 1
    flushSync()
    await vi.waitFor(() => expect(document.activeElement).toBe(composer()))
    fireEvent.keyDown(composer(), { key: 'Escape' })
    flushSync()
    expect(agentDock.open).toBe(false)
    expect(dock().hidden).toBe(true)
    expect(document.activeElement).toBe(outside)
  })

  it('an editor launch opens the dock with the captured selection', async () => {
    const a = addTab('a')
    workspace.active = 'a'
    render()
    outside.focus()
    a.tab.agentLaunch = {
      requestId: 'r1',
      sessionId: 's-a',
      intent: 'compose',
      selectionId: 'sel-1',
    }
    flushSync()
    expect(a.tab.agentLaunch).toBeUndefined()
    await vi.waitFor(() => expect(dock().hidden).toBe(false))
    await vi.waitFor(() => expect(document.activeElement).toBe(composer()))
    expect(within(dock()).getAllByText('Captured words').length).toBeGreaterThan(0)
    expect(a.fake.session.send).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('a failed editor launch leaves the dock closed and reports it', async () => {
    const a = addTab('a')
    workspace.active = 'a'
    render()
    a.fake.failInspect(true)
    a.tab.agentLaunch = {
      requestId: 'r1',
      sessionId: 's-a',
      intent: 'compose',
      selectionId: 'sel-1',
    }
    flushSync()
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(expect.any(Function), true))
    expect(notify.mock.calls[0]![0]()).toBe('shell:agentLaunchFailed')
    expect(agentDock.open).toBe(false)
  })

  it('the attach button registers picked files with the tab session registry', async () => {
    const fake = fakeSession('s-a')
    const tab = new FakeTab('a', 'docs', 's-a')
    const attachments = createAgentAttachmentRegistry('s-a')
    tab.agentMount = { attachments }
    tab.agentSession = fake.session
    workspace.tabs.push(tab)
    workspace.active = 'a'
    agentDock.open = true
    render()
    const input = dock().querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File(['hello'], 'notes.txt', { type: 'text/plain' })],
    })
    fireEvent.change(input)
    await vi.waitFor(() => expect(within(dock()).getByText('notes.txt')).toBeTruthy())
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File([new Uint8Array([1, 2, 3])], 'archive.zip', { type: 'application/zip' })],
    })
    fireEvent.change(input)
    await vi.waitFor(() =>
      // The registry's reason is shown for a file type it cannot read.
      expect(
        within(dock()).getByText(
          'This file type cannot be attached. Attach text, Word, Excel, PowerPoint, PDF or image files.',
        ),
      ).toBeTruthy(),
    )
    expect(within(dock()).queryByText('archive.zip')).toBeNull()
    expect(fake.session.send).not.toHaveBeenCalled()
    fireEvent.input(composer(), { target: { value: 'Summarize the notes' } })
    fireEvent.keyDown(composer(), { key: 'Enter' })
    await vi.waitFor(() => expect(fake.session.send).toHaveBeenCalledTimes(1))
    const [request] = fake.session.send.mock.calls[0]!
    expect(request.attachments).toEqual([expect.objectContaining({ name: 'notes.txt' })])
    const id = request.attachments![0]!.id
    const capture = attachments.capture('s-a', [id])
    try {
      const attached = await capture.file(id, ['txt'])
      if (!attached.ok) throw new Error(attached.error)
      expect(new TextDecoder().decode(attached.bytes)).toBe('hello')
    } finally {
      capture.dispose()
    }
  })

  it('after Forget the dock keeps the conversation under the AI settings, then shows only the settings', () => {
    const a = addTab('a')
    workspace.active = 'a'
    agentDock.open = true
    render()
    a.fake.emit({
      messages: [{ role: 'user', text: 'Earlier request' }],
      displayMessages: [{ role: 'user', text: 'Earlier request', runId: 'r' }],
    })
    flushSync()
    ai.available = false
    flushSync()
    // Transcript and runs stay reachable after Forget, the settings open above them.
    expect(dock().hidden).toBe(false)
    expect(within(dock()).getByText('Earlier request')).toBeTruthy()
    expect(settings()!.dataset.expanded).toBe('true')
    a.fake.emit({ messages: [], displayMessages: [] })
    flushSync()
    // no conversation left: the dock stays open and is its AI settings
    expect(dock().hidden).toBe(false)
    expect(agentDock.open).toBe(true)
    expect(dock().querySelector('aside')).toBeNull()
    expect(settings()!.dataset.expanded).toBe('true')
  })

  it('a tab whose editor has no agent session shows a note, and closing a tab removes its panel', () => {
    const tab = new FakeTab('c', 'code', 's-c')
    workspace.tabs.push(tab)
    workspace.active = 'c'
    agentDock.open = true
    render()
    expect(within(dock()).getByText('shell:agentDockUnsupported')).toBeTruthy()
    const a = addTab('a')
    workspace.active = 'a'
    flushSync()
    expect(composer()).toBeTruthy()
    // The workspace clears the session, then removes the tab.
    a.tab.agentSession = undefined
    workspace.tabs = workspace.tabs.filter((item) => item.id !== 'a')
    workspace.active = 'c'
    flushSync()
    expect(dock().querySelector('textarea')).toBeNull()
  })

  it('New chat in the dock footer clears the transcript and keeps the draft', async () => {
    const a = addTab('a')
    const releaseSelection = vi.fn()
    const abandonWriter = vi.fn()
    a.tab.agentMount = { releaseSelection, abandonWriter }
    workspace.active = 'a'
    agentDock.open = true
    render()
    const button = within(dock()).getByRole('button', { name: 'shell:agentNewChat' })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    a.fake.emit({
      messages: [{ role: 'user', text: 'Earlier request' }],
      displayMessages: [{ role: 'user', text: 'Earlier request', runId: 'r' }],
    })
    fireEvent.input(composer(), { target: { value: 'Next draft' } })
    flushSync()
    expect((button as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(button)
    await vi.waitFor(() => expect(within(dock()).queryByText('Earlier request')).toBeNull())
    expect(abandonWriter).toHaveBeenCalledOnce()
    expect(a.fake.session.clear).toHaveBeenCalledOnce()
    expect(composer().value).toBe('Next draft')
    expect(a.fake.session.send).not.toHaveBeenCalled()
  })

  it('queue Clear asks in a shell dialog and Cancel keeps every row', async () => {
    const a = addTab('a')
    const listeners = new Set<(value: unknown) => void>()
    let snapshot = {
      items: [{ id: 'q1', summary: 'Intro passage', instruction: 'Shorten it', live: true }],
      maxItems: 10,
      maxInstructionLength: 500,
    }
    const editQueue = {
      get snapshot() {
        return snapshot
      },
      subscribe(listener: (value: unknown) => void) {
        listeners.add(listener)
        listener(snapshot)
        return () => listeners.delete(listener)
      },
      locate: vi.fn(),
      editInstruction: vi.fn(),
      remove: vi.fn(),
      clear: vi.fn(() => {
        snapshot = { ...snapshot, items: [] }
        for (const listener of listeners) listener(snapshot)
      }),
      prepareBatch: vi.fn(async () => null),
      consume: vi.fn(),
      releaseBatch: vi.fn(),
    }
    a.tab.agentMount = { editQueue }
    workspace.active = 'a'
    agentDock.open = true
    render()
    expect(within(dock()).getByText('Intro passage')).toBeTruthy()
    fireEvent.click(within(dock()).getByRole('button', { name: 'Clear queue' }))
    await vi.waitFor(() => expect(dialogs.confirm).toBeDefined())
    expect(dialogs.confirm!.message).toBe('Discard all queued edits? Count: 1')
    dialogs.confirm!.answer(false)
    await vi.waitFor(() =>
      expect(
        (within(dock()).getByRole('button', { name: 'Clear queue' }) as HTMLButtonElement).disabled,
      ).toBe(false),
    )
    expect(editQueue.clear).not.toHaveBeenCalled()
    expect(within(dock()).getByText('Intro passage')).toBeTruthy()
    fireEvent.click(within(dock()).getByRole('button', { name: 'Clear queue' }))
    await vi.waitFor(() => expect(dialogs.confirm).toBeDefined())
    dialogs.confirm!.answer(true)
    await vi.waitFor(() => expect(within(dock()).queryByText('Intro passage')).toBeNull())
    expect(editQueue.clear).toHaveBeenCalledOnce()
    expect(a.fake.session.send).not.toHaveBeenCalled()
  })
})

it.each([
  ['docs', ['docs.summarize', 'docs.polish', 'docs.tidy']],
  ['sheets', ['sheets.check', 'sheets.analyze']],
])(
  'the %s dock chips are the whole-document actions and send the prompts the ribbon sent',
  async (kind, ids) => {
    const { fake } = addTab('a', kind)
    workspace.active = 'a'
    agentDock.open = true
    render()
    const registry = await (kind === 'docs' ? loadDocsAgentPresets : loadSheetsAgentPresets)('en')
    const expected = ids.map((id) => registry.find((preset) => preset.id === id)!)
    const chips = () => [
      ...(within(dock()).queryByRole('group', { name: 'Suggested prompts' })?.children ?? []),
    ]
    await vi.waitFor(() =>
      expect(chips().map((chip) => chip.textContent)).toEqual(
        expected.map((preset) => preset.label),
      ),
    )
    for (const [index, preset] of expected.entries()) {
      fireEvent.click(chips()[index]!)
      flushSync()
      // the chip puts the exact trusted prompt in the composer; Send sends it
      expect(composer().value).toBe(preset.prompt)
      fireEvent.keyDown(composer(), { key: 'Enter' })
      await vi.waitFor(() =>
        expect(fake.session.send).toHaveBeenLastCalledWith(
          expect.objectContaining({ text: preset.prompt }),
        ),
      )
      fake.emit({ status: 'idle' })
      flushSync()
    }
  },
)

it('without a provider the dock is the AI settings, expanded, on a tab and on Home', () => {
  ai.available = false
  const a = addTab('a')
  workspace.active = 'a'
  render()
  // closed, nothing is mounted
  expect(dock().hidden).toBe(true)
  expect(settings()).toBeNull()
  outside.focus()
  agentDock.open = true
  agentDock.focusRequest += 1
  flushSync()
  expect(dock().hidden).toBe(false)
  expect(settings()!.dataset.expanded).toBe('true')
  // the explicit open asks the settings for the focus
  expect(Number(settings()!.dataset.focusRequest)).toBeGreaterThan(0)
  // no assistant, no composer, no New chat: its heading and close button
  expect(dock().querySelector('aside, textarea')).toBeNull()
  expect(within(dock()).queryByRole('button', { name: 'shell:agentNewChat' })).toBeNull()
  expect(within(dock()).getByRole('heading', { name: 'shell:agentDock' })).toBeTruthy()
  // Home has no editor to assist: the settings there too
  workspace.active = 'home'
  flushSync()
  expect(dock().hidden).toBe(false)
  expect(settings()!.dataset.expanded).toBe('true')
  // Escape closes the settings-only dock
  fireEvent.keyDown(settings()!, { key: 'Escape' })
  flushSync()
  expect(agentDock.open).toBe(false)
  expect(dock().hidden).toBe(true)
  expect(a.fake.session.send).not.toHaveBeenCalled()
})

it('with a provider the dock is the assistant under its collapsed AI settings; on Home the settings expand', () => {
  addTab('a')
  workspace.active = 'a'
  agentDock.open = true
  render()
  const top = dock().firstElementChild!
  // at the top, collapsed to their summary line
  expect(top.matches('[data-fake-ai-settings]')).toBe(true)
  expect(settings()!.dataset.expanded).toBe('false')
  expect(dock().querySelector('aside')).not.toBeNull()
  expect(composer()).not.toBeNull()
  // the assistant has its own heading and close button
  expect(within(dock()).queryByRole('heading', { name: 'shell:agentDock' })).toBeNull()
  workspace.active = 'home'
  flushSync()
  expect(dock().hidden).toBe(false)
  expect(settings()!.dataset.expanded).toBe('true')
  expect(dock().querySelector('aside')).toBeNull()
})

it('the panel close button and the note close button close the dock', () => {
  addTab('a')
  const bare = new FakeTab('b', 'docs', 's-b')
  workspace.tabs.push(bare)
  workspace.active = 'a'
  agentDock.open = true
  render()
  fireEvent.click(within(dock()).getByRole('button', { name: 'Close AI panel' }))
  flushSync()
  expect(agentDock.open).toBe(false)
  expect(dock().hidden).toBe(true)
  // a tab whose editor has no agent session shows a note with its own close button
  workspace.active = 'b'
  agentDock.open = true
  flushSync()
  fireEvent.click(within(dock()).getByRole('button', { name: 'shell:agentDockClose' }))
  flushSync()
  expect(agentDock.open).toBe(false)
})

it('the dock Style button opens the style picker for the tab, and a pick becomes the run style', async () => {
  const { fake } = addTab('a', 'design')
  workspace.active = 'a'
  agentDock.open = true
  render()
  fireEvent.click(within(dock()).getByRole('button', { name: 'Style' }))
  await vi.dynamicImportSettled()
  flushSync()
  const picker = document.querySelector<HTMLElement>('[data-fake-picker="design"]')!
  expect(picker).not.toBeNull()
  fireEvent.click(within(picker).getByRole('button', { name: 'Pick Risograph' }))
  flushSync()
  expect(document.querySelector('[data-fake-picker]')).toBeNull()
  expect(within(dock()).getByRole('button', { name: 'Style: Risograph' })).toBeTruthy()
  expect(within(dock()).getByRole('button', { name: 'Clear the style Risograph' })).toBeTruthy()
  fireEvent.input(composer(), { target: { value: 'Design a poster' } })
  flushSync()
  fireEvent.keyDown(composer(), { key: 'Enter' })
  expect(fake.session.send).toHaveBeenCalledWith(
    expect.objectContaining({
      text: 'Design a poster',
      style: { id: 'risograph', name: 'Risograph' },
    }),
  )
})

it('the pdf dock chips are every whole-document preset, Fill form included', async () => {
  addTab('a', 'pdf')
  workspace.active = 'a'
  agentDock.open = true
  render()
  const { loadPdfAgentPresets } = await import('@gladoffice/ai-web/agent-panel-pdf-presets')
  const expected = (await loadPdfAgentPresets('en')).filter((preset) => !preset.requiresSelection)
  expect(expected.map((preset) => preset.id)).toContain('pdf.fill-form')
  // the empty conversation shows them (ai-panel-runtime-ui.md, Suggestion chips)
  const chips = () => [
    ...(within(dock()).queryByRole('group', { name: 'Suggested prompts' })?.children ?? []),
  ]
  await vi.waitFor(() =>
    expect(chips().map((chip) => chip.textContent)).toEqual(expected.map((p) => p.label)),
  )
  expect(dock().querySelector('[role="log"] [role="group"]')).not.toBeNull()
})

it('the dock composer shows Annotate on an artboard tab while the editor offers it', () => {
  const { tab } = addTab('a', 'slides')
  workspace.active = 'a'
  agentDock.open = true
  render()
  const annotate = () => dock().querySelector<HTMLButtonElement>('[data-agent-action="annotate"]')
  expect(annotate()).toBeNull()
  tab.annotate = { offered: true, active: false }
  flushSync()
  expect(annotate()!.textContent).toBe('shell:agentAnnotate')
  expect(annotate()!.title).toBe('shell:agentAnnotateHint')
  expect(annotate()!.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(annotate()!)
  expect(tab.sent).toEqual([{ type: 'annotate' }])
  tab.annotate = { offered: true, active: true }
  flushSync()
  expect(annotate()!.getAttribute('aria-pressed')).toBe('true')
})
