// SPDX-License-Identifier: Apache-2.0
// Compare (diff view) of Code & Text (docs/spec/editors/code-text.md, Compare).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView } from '@codemirror/view'
import type { AgentSurface, EditorContext, OfficeFile, Reply } from '@gladoffice/platform'
import { mountEditor } from '../src/index'
import { textDiff } from '../src/agent/text-diff'
import { applyTextOps } from '../src/agent/text-apply'
import type { TextFile } from '../src/agent/text-ops'

const utf8 = (text: string) => new TextEncoder().encode(text)
const file = (text: string, lastModified = 1): OfficeFile => ({
  id: 'f1',
  name: 'notes.txt',
  bytes: utf8(text),
  mimeType: 'text/plain',
  lastModified,
})
const asFile = (text: string): TextFile => ({
  lines: text.replace(/\n$/, '').split('\n'),
  eol: '\n',
  bom: false,
  finalNewline: true,
})

// a legacy-encoding decoder whose chunk fails to load, for one test
const legacy = vi.hoisted(() => ({ fails: false }))
vi.mock('@gladoffice/platform/text-legacy', async (original) => {
  const real = await original<typeof import('@gladoffice/platform/text-legacy')>()
  return {
    ...real,
    decodeText: (...args: Parameters<typeof real.decodeText>) => {
      if (legacy.fails) throw new Error('Failed to fetch dynamically imported module')
      return real.decodeText(...args)
    },
  }
})

afterEach(() => {
  legacy.fails = false
  document.body.replaceChildren()
})
// jsdom has no layout; CodeMirror measures ranges, and the diff picks its form by width
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect ??= () => new DOMRect()
window.matchMedia ??= ((query: string) => ({
  matches: false,
  media: query,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
})) as never

async function open(text: string, disk?: () => Promise<Uint8Array>, agentSessionId?: string) {
  const diskReader = vi.fn((id: string) => (id === 'f1' ? disk : undefined))
  const context: EditorContext = {
    file: file(text),
    lang: 'en',
    platform: { files: { diskReader } } as unknown as EditorContext['platform'],
    ...(agentSessionId ? { agentSessionId } : {}),
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, context)
  const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
  const type = (insert: string) => {
    view.dispatch({ changes: { from: view.state.doc.length, insert } })
    flushSync()
  }
  return { host, handle, view, type }
}

/** the diff pane once its lazy module has mounted */
async function pane(host: HTMLElement): Promise<HTMLElement> {
  // the editor's own lazy import of the pane, shared: at load its first transform outlasts waitFor
  await import('../src/DiffView.svelte')
  await vi.waitFor(() => expect(host.querySelector('.code-diff .cm-editor')).not.toBeNull())
  return host.querySelector<HTMLElement>('.code-diff')!
}

describe('Code & Text compare', () => {
  it('textDiff makes a unified diff that applyDiff takes back', () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n') + '\n'
    const after = before
      .replace('line 2\n', 'line two\n')
      .replace('line 15\n', '')
      .concat('line 21\n')
    const diff = textDiff(before, after, { before: 'a/notes.txt', after: 'b/notes.txt' })
    expect(diff.split('\n').slice(0, 4)).toEqual([
      '--- a/notes.txt',
      '+++ b/notes.txt',
      '@@ -1,5 +1,5 @@',
      ' line 1',
    ])
    expect(diff).toContain('-line 2\n+line two\n')
    const result = applyTextOps(asFile(before), [{ op: 'applyDiff', diff }])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.file.lines.join('\n') + '\n').toBe(after)
  })

  it('textDiff of a long append to a large file is one small hunk', () => {
    const rows = Array.from({ length: 50_000 }, (_, i) => `row ${i}`)
    const added = Array.from({ length: 2_500 }, (_, i) => `new ${i}`)
    const diff = textDiff(rows.join('\n'), [...rows, ...added].join('\n'))
    expect(diff.split('\n')[2]).toBe('@@ -49998,3 +49998,2503 @@')
    expect(diff.length).toBeLessThan(40_000)
  })

  it('textDiff of equal texts is empty', () => {
    expect(textDiff('a\nb\n', 'a\r\nb\r\n')).toBe('')
    expect(textDiff('', '')).toBe('')
    expect(textDiff('', 'new\n')).toBe('--- a\n+++ b\n@@ -0,0 +1,1 @@\n+new\n')
  })

  it('the diff view shows both sides and closes', async () => {
    const { host, handle, type } = await open('one\ntwo\n')
    type('three\n')
    handle.compareWith!(file('one\ntwo\n', Date.UTC(2026, 11, 8, 10)))
    flushSync()
    const diff = await pane(host)
    expect(diff.querySelectorAll('.cm-editor')).toHaveLength(2)
    expect(diff.textContent).toContain('Current text')
    expect(host.querySelector<HTMLElement>('.code-body')!.style.display).toBe('none')
    diff.querySelector<HTMLButtonElement>('[data-command="diff.close"]')!.click()
    flushSync()
    expect(host.querySelector('.code-diff')).toBeNull()
    expect(host.querySelector<HTMLElement>('.code-body')!.style.display).toBe('')
    handle.dispose()
  })

  it('the diff view follows the window across 720 px', async () => {
    const narrow = Object.assign(new EventTarget(), { matches: false, media: '' })
    const matchMedia = vi.spyOn(window, 'matchMedia').mockReturnValue(narrow as never)
    const { host, handle, type } = await open('one\n')
    type('two\n')
    handle.compareWith!(file('one\n'))
    flushSync()
    const diff = await pane(host)
    expect(diff.querySelectorAll('.cm-editor')).toHaveLength(2)
    // a phone-width window: one column, then side by side again
    narrow.matches = true
    narrow.dispatchEvent(new Event('change'))
    await vi.waitFor(() => expect(diff.querySelectorAll('.cm-editor')).toHaveLength(1))
    narrow.matches = false
    narrow.dispatchEvent(new Event('change'))
    await vi.waitFor(() => expect(diff.querySelectorAll('.cm-editor')).toHaveLength(2))
    matchMedia.mockRestore()
    handle.dispose()
  })

  it('Enter on a fold of unchanged lines shows them and moves the caret there', async () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}\n`).join('')
    const { host, handle, type } = await open(lines)
    type('new\n')
    handle.compareWith!(file(lines))
    flushSync()
    const diff = await pane(host)
    const folds = () => [...diff.querySelectorAll<HTMLElement>('.cm-collapsedLines')]
    // Tab stops on the fold of each side, a button
    await vi.waitFor(() => expect(folds().map((row) => row.tabIndex)).toEqual([0, 0]))
    const contents = [...diff.querySelectorAll<HTMLElement>('.cm-content')]
    expect(contents[0]!.getAttribute('aria-label')).toMatch(/^Version of/)
    expect(contents[1]!.getAttribute('aria-label')).toBe('Current text')
    folds()[1]!.focus()
    folds()[1]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )
    expect(folds()).toEqual([])
    expect(document.activeElement).toBe(contents[1])
    expect(EditorView.findFromDOM(contents[1]!)!.state.selection.main.head).toBe(0)
    // Escape there still closes the pane, and the text shows again before it takes the focus, as
    // a browser gives a hidden element none
    const body = host.querySelector<HTMLElement>('.code-body')!
    const shown: string[] = []
    body.addEventListener('focusin', () => shown.push(body.style.display))
    contents[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(host.querySelector('.code-diff')).toBeNull()
    expect(shown).toEqual([''])
    handle.dispose()
  })

  it('a click on a fold leaves the focus in the pane, so Escape still closes it', async () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}\n`).join('')
    const { host, handle, type } = await open(lines)
    type('new\n')
    handle.compareWith!(file(lines))
    flushSync()
    const diff = await pane(host)
    const folds = () => [...diff.querySelectorAll<HTMLElement>('.cm-collapsedLines')]
    await vi.waitFor(() => expect(folds().map((row) => row.tabIndex)).toEqual([0, 0]))
    // as a mouse press does: the row takes the focus, then the click removes it
    folds()[0]!.focus()
    folds()[0]!.click()
    expect(folds()).toEqual([])
    expect(document.activeElement).toBe(diff.querySelector('.cm-content'))
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    flushSync()
    expect(host.querySelector('.code-diff')).toBeNull()
    handle.dispose()
  })

  it('a version compares with the open text', async () => {
    const { host, handle, type } = await open('one\n')
    expect(handle.compareExtensions!()).toEqual(['*'])
    type('two\n')
    handle.compareWith!(file('zero\n'))
    flushSync()
    const diff = await pane(host)
    const [left, right] = [...diff.querySelectorAll<HTMLElement>('.cm-content')]
    expect(left!.textContent).toBe('zero')
    expect(right!.textContent).toBe('onetwo')
    expect(diff.textContent).toMatch(/Version of/)
    // a version from before a save as UTF-8, in a legacy encoding, reads as at opening
    diff.querySelector<HTMLButtonElement>('[data-command="diff.close"]')!.click()
    flushSync()
    handle.compareWith!({ ...file(''), bytes: new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x0a]) })
    const legacy = await pane(host)
    await vi.waitFor(() => expect(legacy.querySelector('.cm-content')!.textContent).toBe('café'))
    handle.dispose()
  })

  it('a version that cannot be read says so in the status line', async () => {
    const { host, handle } = await open('one\n')
    legacy.fails = true
    handle.compareWith!({ ...file(''), bytes: new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x0a]) })
    await vi.waitFor(() =>
      expect(host.querySelector('.code-failure')?.textContent).toContain(
        'Could not read this version: Failed to fetch dynamically imported module',
      ),
    )
    expect(host.querySelector('.code-diff')).toBeNull()
    handle.dispose()
  })

  it('Compare with file on disk is offered only for a file with a handle and reads it again', async () => {
    const row = (host: HTMLElement) => {
      host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
      flushSync()
      return host.querySelector<HTMLElement>('[data-command="file.compareDisk"]')
    }
    const plain = await open('one\n')
    expect(row(plain.host)).toBeNull()
    plain.handle.dispose()
    document.body.replaceChildren()

    const disk = vi.fn(async () => utf8('changed outside\n'))
    const { host, handle } = await open('one\n', disk)
    row(host)!.click()
    const diff = await pane(host)
    expect(disk).toHaveBeenCalledOnce()
    expect(diff.querySelector('.cm-content')!.textContent).toBe('changed outside')
    expect(diff.textContent).toContain('File on disk')
    handle.dispose()
  })

  it('text_diff diffs the file on disk against the open text', async () => {
    const { handle, type } = await open('one\n', async () => utf8('one\n'), 'code-diff-1')
    type('two\n')
    const agent = handle.agent as AgentSurface
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(reply.message)
      return reply.value
    }
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const result = value(
      await agent.execute({ runId: 'r', call: { id: 'c', name: 'text_diff', input: {} } }),
    )
    expect(result.output).toContain('@@ -1,1 +1,2 @@\n one\n+two')
    expect(result.summary).toBe('Compared with the file on disk')
    handle.dispose()
  })
})
