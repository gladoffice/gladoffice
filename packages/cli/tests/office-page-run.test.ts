// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// The office page's run of an editor (docs/spec/conversions.md, Word and Excel to PDF, The
// editor runs behind): how it mounts the editor and asks it for the PDF. The editor is a
// stand-in; no browser needed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'

vi.mock('../src/office-script-faces', () => ({ hostedScriptFaces: async () => {} }))

type Run = (args: { name: string; waitMs: number; sheets?: string[] }) => Promise<{
  bytes: number
}>

let run: Run
let context: EditorContext | undefined
let asks = 0
let staleAnswers = 0

beforeEach(async () => {
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array([1, 2, 3])))
  const { installOfficeExport } = await import('../src/office-page')
  installOfficeExport(async (_container, given) => {
    context = given
    return {
      exportAs: async () => {
        if (++asks <= staleAnswers) throw new AgentSurfaceError('stale', 'still opening')
        const bytes = new TextEncoder().encode('%PDF-')
        return { id: '', name: 'b.pdf', bytes, mimeType: '', pictureTexts: ['สวัสดี'] }
      },
    } as unknown as EditorHandle
  })
  run = (globalThis as unknown as { gladofficeOfficePdf: Run }).gladofficeOfficePdf
})

afterEach(() => {
  vi.unstubAllGlobals()
  context = undefined
  asks = 0
})

describe('office page', () => {
  it('the office page opens the editor behind, so its grid draws nothing', async () => {
    staleAnswers = 0
    await run({ name: 'b.xlsx', waitMs: 10_000 })
    expect(context?.front?.front).toBe(false)
  })

  it('the texts a document has in its page pictures only come back with the PDF', async () => {
    staleAnswers = 0
    expect(await run({ name: 'b.docx', waitMs: 10_000 })).toMatchObject({
      pictureTexts: ['สวัสดี'],
    })
  })

  it('the texts of every sheet in its page pictures only come back too', async () => {
    staleAnswers = 0
    expect(await run({ name: 'b.xlsx', waitMs: 10_000, sheets: ['A', 'B'] })).toMatchObject({
      pictureTexts: ['สวัสดี', 'สวัสดี'],
    })
  })

  it('an editor still opening is asked again within 100 ms', async () => {
    staleAnswers = 3
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      const made = run({ name: 'b.xlsx', waitMs: 10_000, sheets: ['A'] })
      // three answers of "still opening", each followed by one wait
      await vi.advanceTimersByTimeAsync(3 * 100)
      expect(asks).toBe(4)
      expect((await made).bytes).toBe(5)
    } finally {
      vi.useRealTimers()
    }
  })
})
