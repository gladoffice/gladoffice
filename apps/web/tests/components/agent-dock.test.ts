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
// the shell conversation (Home, tabs without an agent surface) is a fake session
const shell = vi.hoisted(() => ({ current: undefined as unknown, failures: 0 }))
vi.mock('../../src/shell-conversation', async () => {
  const { fakeSession } = await import('../agent-dock-fixtures')
  return {
    loadShellConversation: (options: { changed(session: unknown, failure?: unknown): void }) => {
      // the session's own modules fail to load after the mount exists
      if (shell.failures > 0) {
        shell.failures -= 1
        queueMicrotask(() => options.changed(undefined, new Error('offline')))
        return { dispose: async () => {} }
      }
      const fake = fakeSession('shell')
      shell.current = fake
      options.changed(fake.session)
      return { dispose: async () => {} }
    },
  }
})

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
  agentDock.tab = 'assistant'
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
const keyTab = () => dock().querySelector<HTMLElement>('#agent-dock-key-tab')!
const assistantTab = () => dock().querySelector<HTMLElement>('#agent-dock-assistant-tab')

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

  it('after Forget the dock keeps the conversation, then shows only the key tab', () => {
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
    // Transcript and runs stay reachable after Forget, on the assistant tab.
    expect(dock().hidden).toBe(false)
    expect(within(dock()).getByText('Earlier request')).toBeTruthy()
    expect(assistantTab()).not.toBeNull()
    a.fake.emit({ messages: [], displayMessages: [] })
    flushSync()
    // no conversation left: the dock stays open on its key tab alone
    expect(dock().hidden).toBe(false)
    expect(agentDock.open).toBe(true)
    expect(dock().querySelector('aside')).toBeNull()
    expect(assistantTab()).toBeNull()
    expect(keyTab().getAttribute('aria-selected')).toBe('true')
    expect(settings()!.closest('[hidden]')).toBeNull()
  })

  it('a shell conversation that could not load says so, and Try again or reopening loads it again', async () => {
    shell.failures = 2
    agentDock.open = true
    render()
    await vi.waitFor(() => expect(dock().textContent).toContain('shell:agentDockLoadFailed'))
    agentDock.open = false
    flushSync()
    agentDock.open = true
    flushSync()
    await vi.waitFor(() => expect(shell.failures).toBe(0))
    await vi.waitFor(() => expect(dock().textContent).toContain('shell:agentDockLoadFailed'))
    within(dock()).getByRole('button', { name: 'shell:tryAgain' }).click()
    await vi.waitFor(() => expect(composer()).toBeTruthy())
  })

  it('a tab whose editor has no agent session shows the shell conversation, and closing a tab removes its panel', async () => {
    const tab = new FakeTab('c', 'code', 's-c')
    workspace.tabs.push(tab)
    workspace.active = 'c'
    agentDock.open = true
    render()
    await vi.waitFor(() => expect(composer()).toBeTruthy())
    fireEvent.input(composer(), { target: { value: 'Where is Find?' } })
    fireEvent.keyDown(composer(), { key: 'Enter' })
    const fakeShell = shell.current as ReturnType<typeof fakeSession>
    await vi.waitFor(() => expect(fakeShell.session.send).toHaveBeenCalledTimes(1))
    const a = addTab('a')
    workspace.active = 'a'
    flushSync()
    fireEvent.input(composer(), { target: { value: 'Draft for A' } })
    flushSync()
    // The workspace clears the session, then removes the tab.
    a.tab.agentSession = undefined
    workspace.tabs = workspace.tabs.filter((item) => item.id !== 'a')
    workspace.active = 'c'
    flushSync()
    // back on the shell conversation (its own draft); A's panel and draft are gone
    expect(composer().value).toBe('Where is Find?')
    expect(a.fake.session.send).not.toHaveBeenCalled()
  })

  it('a tab still opening waits for its own conversation, never the shell one', async () => {
    const tab = new FakeTab('d', 'sheets', 's-d')
    tab.mounted = false
    workspace.tabs.push(tab)
    const live = workspace.tabs.at(-1)!
    workspace.active = 'd'
    agentDock.open = true
    shell.current = undefined
    render()
    await vi.waitFor(() => expect(shell.current).toBeTruthy())
    flushSync()
    const waits = () => within(dock()).queryByText('shell:openingWorkspace')
    expect(composer()).toBeNull()
    expect(waits()).toBeTruthy()
    // the editor offers its tools; its session's code is still on the way
    live.agentMount = { available: true }
    live.mounted = true
    flushSync()
    expect(composer()).toBeNull()
    live.agentSession = fakeSession('s-d').session
    flushSync()
    expect(composer()).toBeTruthy()
    // a session or an editor that did not load leaves the shell conversation
    live.agentSession = undefined
    live.agentFailed = true
    flushSync()
    expect(composer()).toBeTruthy()
    live.agentFailed = false
    live.mounted = false
    flushSync()
    expect(waits()).toBeTruthy()
    live.failure = 'broken file'
    flushSync()
    expect(composer()).toBeTruthy()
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

  // docs/spec/ai.md, Hear an AI edit before it is kept
  describe('a run heard before it is kept', () => {
    /** a song's tab after the run `r1`, which the editor offers while `choice` is there */
    function song(kind = 'music') {
      const a = addTab('a', kind)
      const editor = {
        choice: { runId: 'r1', shown: 'after' } as { runId: string; shown: string } | null,
        listen: vi.fn(async ({ show, keep }: { show?: string; keep?: boolean }) => {
          if (keep) editor.choice = null
          else if (show && editor.choice) editor.choice = { ...editor.choice, shown: show }
          return { ok: true, value: editor.choice }
        }),
      }
      a.tab.agentMount = { surface: { listen: editor.listen } }
      a.fake.session.undo.mockImplementation(async (runId: string) => {
        a.fake.emit({ runs: [{ runId, changes: ['Faster'], undone: true }] })
        return { ok: true, value: 'undone' }
      })
      workspace.active = 'a'
      agentDock.open = true
      render()
      return {
        ...a,
        editor,
        ran: (parts?: string[]) => {
          a.fake.emit({
            runs: [
              { runId: 'r1', changes: ['Faster'], undone: false, ...(parts ? { parts } : {}) },
            ],
          })
          flushSync()
        },
      }
    }
    const row = () => dock().querySelector<HTMLElement>('.agent-listen')
    const press = (name: string) => fireEvent.click(within(row()!).getByRole('button', { name }))
    const side = () => row()?.querySelector('[aria-pressed="true"]')?.textContent

    it('the row shows only while the editor offers a choice', async () => {
      const { editor, ran, tab } = song()
      // no run yet: the editor's agent code is not even asked for
      tab.editRev += 1
      flushSync()
      expect(editor.listen).not.toHaveBeenCalled()
      ran()
      await vi.waitFor(() => expect(side()).toBe('After'))
      expect(row()!.getAttribute('aria-label')).toBe('Hear the AI edit')
      press('Before')
      await vi.waitFor(() => expect(side()).toBe('Before'))
      expect(editor.listen).toHaveBeenLastCalledWith({ show: 'before' })
      // the person's own Redo shows the other side
      editor.choice = { runId: 'r1', shown: 'after' }
      tab.editRev += 1
      flushSync()
      await vi.waitFor(() => expect(side()).toBe('After'))
      // their edit ends the choice
      editor.choice = null
      tab.editRev += 1
      flushSync()
      await vi.waitFor(() => expect(row()).toBeNull())
    })

    it('Keep closes the row and gives the message field the focus', async () => {
      const { editor, ran } = song('audio')
      // a Continue's run is a part of the record it joined
      editor.choice = { runId: 'r2', shown: 'after' }
      ran(['r2'])
      await vi.waitFor(() => expect(row()).not.toBeNull())
      press('Keep')
      await vi.waitFor(() => expect(row()).toBeNull())
      expect(editor.listen).toHaveBeenLastCalledWith({ keep: true })
      await vi.waitFor(() => expect(document.activeElement).toBe(composer()))
    })

    it('a refused Keep says so and leaves the row', async () => {
      const { editor, ran } = song()
      editor.choice = { runId: 'r1', shown: 'before' }
      ran()
      await vi.waitFor(() => expect(row()).not.toBeNull())
      editor.listen.mockResolvedValueOnce({ ok: false, value: null })
      press('Keep')
      const failed = () => within(dock()).queryByText('The action could not be completed.')
      await vi.waitFor(() => expect(failed()).not.toBeNull())
      expect(side()).toBe('Before')
      press('Keep')
      await vi.waitFor(() => expect(row()).toBeNull())
      expect(failed()).toBeNull()
    })

    it("Discard is the run's Undo run", async () => {
      const { editor, fake, ran } = song()
      editor.choice = { runId: 'r2', shown: 'before' }
      ran(['r2'])
      await vi.waitFor(() => expect(row()).not.toBeNull())
      press('Discard')
      await vi.waitFor(() => expect(row()).toBeNull())
      expect(fake.session.undo).toHaveBeenCalledExactlyOnceWith('r1')
      await vi.waitFor(() => expect(document.activeElement).toBe(composer()))
    })

    it('the row waits while a run works', async () => {
      const { editor, fake, ran } = song()
      ran()
      await vi.waitFor(() => expect(row()).not.toBeNull())
      const asked = editor.listen.mock.calls.length
      fake.emit({ status: 'running' })
      flushSync()
      expect([...row()!.querySelectorAll('button')].every((button) => button.disabled)).toBe(true)
      expect(editor.listen).toHaveBeenCalledTimes(asked)
      fake.emit({ status: 'idle' })
      flushSync()
      expect([...row()!.querySelectorAll('button')].some((button) => button.disabled)).toBe(false)
      expect(editor.listen).toHaveBeenCalledTimes(asked + 1)
    })

    it('other editors and another conversation show no row', async () => {
      const { editor, ran } = song('docs')
      ran()
      await Promise.resolve()
      flushSync()
      expect(editor.listen).not.toHaveBeenCalled()
      expect(row()).toBeNull()
    })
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

it('without a usable configuration the dock is the key tab alone, on a tab and on Home', () => {
  ai.available = false
  agentDock.tab = 'key'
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
  // the head: the title AI, the key tab alone, the close button
  expect(within(dock()).getByRole('heading', { name: 'shell:aiPanelTitle' })).toBeTruthy()
  expect(
    within(dock())
      .getAllByRole('tab')
      .map((tab) => tab.getAttribute('aria-label')),
  ).toEqual(['shell:aiKeyTab'])
  expect(keyTab().getAttribute('aria-selected')).toBe('true')
  expect(keyTab().querySelector('.ai-ready-check')).toBeNull()
  // the explicit open asks the settings for the focus
  expect(Number(settings()!.dataset.focusRequest)).toBeGreaterThan(0)
  // no assistant, no composer, no New chat
  expect(dock().querySelector('aside, textarea')).toBeNull()
  expect(within(dock()).queryByRole('button', { name: 'shell:agentNewChat' })).toBeNull()
  // even when the assistant tab is asked for
  agentDock.tab = 'assistant'
  flushSync()
  expect(assistantTab()).toBeNull()
  expect(settings()!.closest('[hidden]')).toBeNull()
  // Home: the same
  workspace.active = 'home'
  flushSync()
  expect(dock().hidden).toBe(false)
  expect(assistantTab()).toBeNull()
  // Escape on the key tab closes the dock
  fireEvent.keyDown(settings()!, { key: 'Escape' })
  flushSync()
  expect(agentDock.open).toBe(false)
  expect(dock().hidden).toBe(true)
  expect(a.fake.session.send).not.toHaveBeenCalled()
})

it('with a usable configuration the dock opens on the assistant tab, on Home too', async () => {
  addTab('a')
  workspace.active = 'a'
  agentDock.open = true
  render()
  expect(assistantTab()!.getAttribute('aria-selected')).toBe('true')
  expect(dock().querySelector('aside')).not.toBeNull()
  expect(composer()).not.toBeNull()
  // the dock's head names it; the panel draws no heading of its own
  expect(dock().querySelectorAll('h2')).toHaveLength(1)
  // the settings stay mounted, hidden, behind the key tab
  expect(settings()!.closest('[hidden]')).not.toBeNull()
  // Home: the shell conversation
  workspace.active = 'home'
  flushSync()
  await vi.waitFor(() => expect(composer()).toBeTruthy())
  expect(assistantTab()!.getAttribute('aria-selected')).toBe('true')
  // the key tab, and back by the arrow keys
  fireEvent.click(keyTab())
  flushSync()
  expect(keyTab().getAttribute('aria-selected')).toBe('true')
  expect(settings()!.closest('[hidden]')).toBeNull()
  expect(dock().querySelector('aside')).toBeNull()
  keyTab().focus()
  fireEvent.keyDown(keyTab(), { key: 'ArrowRight' })
  expect(document.activeElement).toBe(assistantTab())
  // the dock's close button closes it
  fireEvent.click(within(dock()).getByRole('button', { name: 'shell:agentDockClose' }))
  flushSync()
  expect(agentDock.open).toBe(false)
})

it('a Home run that brings a document forward keeps running in the shell conversation', async () => {
  const docs = addTab('a')
  agentDock.open = true
  shell.current = undefined
  render()
  await vi.waitFor(() => expect(shell.current).toBeTruthy())
  const fakeShell = shell.current as ReturnType<typeof fakeSession>
  fakeShell.emit({ status: 'running' })
  // tab_activate brings Docs forward while the Home run is going
  workspace.active = 'a'
  flushSync()
  expect(fakeShell.session.deactivate).not.toHaveBeenCalled()
  // the document's own controls wait for its conversation: an editor launch is kept
  docs.tab.agentLaunch = { requestId: 'r1', sessionId: 's-a', intent: 'compose' }
  flushSync()
  expect(docs.tab.agentLaunch).toBeDefined()
  // the run ended: the dock follows the active tab
  fakeShell.emit({ status: 'idle' })
  flushSync()
  await vi.waitFor(() => expect(fakeShell.session.deactivate).toHaveBeenCalled())
  expect(docs.fake.session.deactivate).not.toHaveBeenCalled()
  // then the kept launch reaches the document's conversation
  await vi.waitFor(() => expect(docs.tab.agentLaunch).toBeUndefined())
})

it('the key tab and the AI button show a check with a usable configuration', () => {
  ai.available = false
  agentDock.open = true
  render()
  expect(keyTab().querySelector('.ai-ready-check')).toBeNull()
  ai.available = true
  flushSync()
  expect(keyTab().querySelector('.ai-ready-check')).not.toBeNull()
})

it('a passing Use these settings offers the ready modal, and Go to AI assistant switches tabs', async () => {
  ai.available = false
  agentDock.tab = 'key'
  agentDock.open = true
  render()
  // Cancel stays on the key tab
  fireEvent.click(dock().querySelector('[data-fake-ready]')!)
  ai.available = true
  await vi.waitFor(() => expect(dialogs.confirm).toBeDefined())
  expect(dialogs.confirm).toMatchObject({
    title: 'shell:aiReadyTitle',
    message: 'shell:aiReadyMessage',
    confirm: 'shell:aiReadyGo',
  })
  dialogs.confirm!.answer(false)
  await Promise.resolve()
  flushSync()
  expect(agentDock.tab).toBe('key')
  expect(keyTab().getAttribute('aria-selected')).toBe('true')
  // Go to AI assistant
  fireEvent.click(dock().querySelector('[data-fake-ready]')!)
  await vi.waitFor(() => expect(dialogs.confirm).toBeDefined())
  dialogs.confirm!.answer(true)
  await vi.waitFor(() => expect(assistantTab()!.getAttribute('aria-selected')).toBe('true'))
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
