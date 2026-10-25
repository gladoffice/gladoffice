// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An editor's own Copy error details (docs/spec/quality.md, Bug reports): the frame
// copies the report, since the click is there, and asks the shell to say so.
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'
import { copyEditorError } from '@gladoffice/platform/error-report'

vi.mock('../../sheets/src/web/index.ts', () => ({
  mountEditor: async () => ({ save: async () => ({}), dispose() {} }),
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('an editor frame copies a report with its kind and the last uncaught error and tells the shell', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  const clipboard: string[] = []
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void clipboard.push(text) },
  })
  document.body.innerHTML = '<div id="editor-root"></div>'
  const channel = new MessageChannel()
  const messages: { type: string; copied?: boolean }[] = []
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
          kind: 'sheets',
          theme: 'light',
          lang: 'de',
          ai: false,
          agentSessionId: 's',
        },
      }),
    )
    await vi.waitFor(() => expect(messages.some((m) => m.type === 'mounted')).toBe(true))
    // an uncaught error shows nothing, and is kept
    const uncaught = new Error('Recalc worker died')
    window.dispatchEvent(new ErrorEvent('error', { error: uncaught, message: uncaught.message }))
    expect(messages.some((m) => m.type === 'error-details-copied')).toBe(false)

    const failed = Object.assign(new Error('The CSV could not be written'), {
      stack: 'Error: The CSV could not be written\n    at exportCsv (sheets.js:2:3)',
    })
    copyEditorError(failed)
    await vi.waitFor(() =>
      expect(messages.find((m) => m.type === 'error-details-copied')).toEqual({
        type: 'error-details-copied',
        copied: true,
      }),
    )
    const [report] = clipboard
    expect(report).toContain('Editor: sheets')
    expect(report).toContain('Language: de')
    expect(report).toContain('Error: The CSV could not be written')
    expect(report).toContain('at exportCsv (sheets.js:2:3)')
    expect(report).toContain('Last uncaught error (')
    expect(report).toContain('Recalc worker died')
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
