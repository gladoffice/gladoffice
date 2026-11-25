// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// File › New, New from template and Open with in an editor frame (docs/spec/shell.md,
// Shared editor File menu › New and Open with).
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'
import type {} from '@gladoffice/ui/file-menu-host'

const compareWith = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/docs/src/web/index.ts', () => ({
  mountEditor: async () => ({
    save: vi.fn(),
    dispose: vi.fn(),
    compareExtensions: () => ['docx'],
    compareWith,
  }),
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('New, New from template and Open with reach the shell from an editor frame', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  document.body.innerHTML = '<div id="editor-root"></div>'
  const channel = new MessageChannel()
  const messages: Record<string, unknown>[] = []
  channel.port1.on('message', (value) => messages.push(value))
  try {
    await import('../src/editor-runtime')
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: location.origin,
        source: window.parent,
        ports: [channel.port2 as unknown as MessagePort],
        data: {
          type: 'initialize',
          kind: 'docs',
          theme: 'light',
          lang: 'en',
          ai: false,
          agentSessionId: 's',
        },
      }),
    )
    await vi.waitFor(() => expect(messages.some((m) => m.type === 'mounted')).toBe(true))
    // what the shell offers reaches every File menu in the frame
    channel.port1.postMessage({
      type: 'file-menu',
      fromTemplate: true,
      versionHistory: 'Version history…',
      openWith: [
        { kind: 'code', label: 'Code & Text', current: true },
        { kind: 'docs', label: 'Document', current: false },
      ],
      // the Save As types, for the command search (command-search.md, Save as and export types)
      saveTypes: [
        { id: 'docx', label: 'Word Document (.docx)', labelEn: 'Word Document (.docx)' },
        { id: 'md', label: 'Markdown (.md)', labelEn: 'Markdown (.md)' },
      ],
    })
    await vi.waitFor(() => expect(globalThis.gladofficeFileMenu?.fromTemplate).toBe(true))
    const offer = globalThis.gladofficeFileMenu!
    expect(offer.openWith.map((choice) => choice.kind)).toEqual(['code', 'docs'])
    expect(offer.versionHistory).toBe('Version history…')
    expect(offer.saveTypes?.map((type) => type.id)).toEqual(['docx', 'md'])
    // a browser keeps Ctrl+N: the key is the app's only
    expect(offer.app).toBe(false)

    window.dispatchEvent(new CustomEvent('gladoffice-new-request'))
    window.dispatchEvent(new CustomEvent('gladoffice-new-template-request'))
    window.dispatchEvent(
      new CustomEvent('gladoffice-open-with-request', { detail: { kind: 'docs' } }),
    )
    // File › Version history… (docs/spec/version-history.md)
    window.dispatchEvent(new CustomEvent('gladoffice-version-history-request'))
    // a search entry "Save as <type>": the shell opens Save As on that type
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-as-request', { detail: { format: 'md' } }),
    )
    // an editor that is not one of the format's is never asked for
    window.dispatchEvent(new CustomEvent('gladoffice-open-with-request', { detail: { kind: 'x' } }))
    await vi.waitFor(() =>
      expect(messages.filter((m) => m.type === 'command' || m.type === 'open-with')).toEqual([
        { type: 'command', command: 'new' },
        { type: 'command', command: 'new-from-template' },
        { type: 'open-with', kind: 'docs' },
        { type: 'command', command: 'version-history' },
        { type: 'command', command: 'save-as', format: 'md' },
      ]),
    )
    // the editor's compare: its formats once mounted, and the version the shell hands it
    expect(messages).toContainEqual({ type: 'compare-formats', extensions: ['docx'] })
    const version = {
      id: 'f',
      name: 'Report.docx',
      bytes: new Uint8Array([1]),
      mimeType: 'application/docx',
      lastModified: 1,
    }
    channel.port1.postMessage({ type: 'compare', file: version })
    // (the bytes cross the channel as another realm's Uint8Array)
    await vi.waitFor(() =>
      expect(compareWith).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'f', name: 'Report.docx', lastModified: 1 }),
      ),
    )
    // Ctrl+N does nothing in a browser tab (it never arrives there anyway)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(messages.filter((m) => m.command === 'new')).toHaveLength(1)
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
