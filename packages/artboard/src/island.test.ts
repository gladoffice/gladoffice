// SPDX-License-Identifier: Apache-2.0
// Generate semantic code asks the user's own AI provider (docs/spec/editors.md, Website & App).
import { ProviderError } from '@gladoffice/ai-web'
import type { EditorContext } from '@gladoffice/platform'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setLang } from './i18n'

const ai = vi.hoisted(() => ({
  config: null as object | null,
  complete: vi.fn(),
  generation: 1,
}))
vi.mock('@gladoffice/ai-web', async (original) => {
  const real = await original<typeof import('@gladoffice/ai-web')>()
  return {
    ...real,
    // the gate as the shell has it: a usable configuration only
    withUsableConfiguration: async (
      request: (config: object, signal: AbortSignal) => Promise<unknown>,
    ) =>
      real.usableConfiguration(ai.config as never)
        ? request(ai.config!, new AbortController().signal)
        : null,
    complete: ai.complete,
    getAgentAccess: () => ({ generation: ai.generation, available: true }),
  }
})

const boot = vi.hoisted(() => ({
  warmGladWorker: vi.fn(),
  warmPptxImport: vi.fn(),
  loadPptx: vi.fn(),
  loadPptxOpen: vi.fn(),
  loadTemplates: vi.fn(),
  mountEditor: vi.fn(),
}))
vi.mock('./export/glad-worker', () => ({ warmGladWorker: boot.warmGladWorker }))
vi.mock('./host/capabilities', async (original) => ({
  ...(await original<object>()),
  pptx: boot.loadPptx,
  pptxOpen: boot.loadPptxOpen,
  templates: boot.loadTemplates,
}))
vi.mock('./mount', () => ({
  mountEditor: boot.mountEditor,
  ConverterUnavailable: class extends Error {},
}))
const office = vi.hoisted(() => ({ convert: vi.fn() }))
vi.mock('@gladoffice/office-convert', async (original) => ({
  ...(await original<object>()),
  convert: office.convert,
}))

const { askAi, mountEditor } = await import('./island')
const request = { system: 'system', text: 'text' }

beforeEach(() => {
  ai.config = { provider: 'anthropic', verified: true }
  ai.complete.mockReset()
})

it('Generate semantic code sends nothing when the settings changed after the click', async () => {
  // clicked at generation 1; another provider was chosen while the code loaded
  ai.generation = 2
  await expect(askAi(request, 1)).rejects.toThrow()
  expect(ai.complete).not.toHaveBeenCalled()
  ai.generation = 1
})

it('Generate semantic code sends nothing through a key that failed its connection test', async () => {
  ai.config = { provider: 'anthropic' }
  await expect(askAi(request)).rejects.toThrow(
    'Configure a provider in settings to send a new request.',
  )
  expect(ai.complete).not.toHaveBeenCalled()
})
afterEach(() => setLang('en'))

it('AI failures in Generate semantic code are told in the UI language, never the provider’s text', async () => {
  ai.config = null
  await expect(askAi(request)).rejects.toThrow(
    'Configure a provider in settings to send a new request.',
  )
  ai.config = { provider: 'anthropic', verified: true }
  ai.complete.mockRejectedValue(new ProviderError('unauthorized', 'Provider returned HTTP 401.'))
  await expect(askAi(request)).rejects.toThrow(/rejected the API key/)
  await setLang('de')
  const german = await askAi(request).catch((error: Error) => error.message)
  expect(german).not.toMatch(/API key|HTTP 401/)
  expect(german.length).toBeGreaterThan(0)
  ai.complete.mockResolvedValue({ text: '<html></html>' })
  await expect(askAi(request)).resolves.toBe('<html></html>')
})

it("mountEditor warms the file's worker while the editor boots", async () => {
  const twoMiB = 2 * 1024 * 1024
  boot.loadPptxOpen.mockResolvedValue({ warmPptxImport: boot.warmPptxImport })
  for (const [name, size, mimeType, warm] of [
    ['Deck.PPTM', 100, '', boot.warmPptxImport],
    ['Design.GLAD', 100, '', boot.warmGladWorker],
    ['Composition.glad', 100, 'text/html', undefined],
    ['Picture.png', twoMiB, 'image/png', undefined],
  ] as const) {
    let finishBoot!: (result: { templateLibrary: object }) => void
    const templates = new Promise<{ templateLibrary: object }>((resolve) => {
      finishBoot = resolve
    })
    boot.loadTemplates.mockReturnValue(templates)
    const context = {
      lang: 'en',
      file: { id: name, name, bytes: new Uint8Array(size), mimeType, lastModified: 0 },
    } as EditorContext
    const opened = mountEditor({} as HTMLElement, context)
    if (warm) await vi.waitFor(() => expect(warm).toHaveBeenCalledOnce())
    expect(boot.mountEditor).not.toHaveBeenCalled()
    finishBoot({ templateLibrary: {} })
    await opened
    expect(boot.mountEditor).toHaveBeenCalledOnce()
    expect(boot.loadPptxOpen).toHaveBeenCalledTimes(warm === boot.warmPptxImport ? 1 : 0)
    expect(boot.loadPptx).not.toHaveBeenCalled()
    expect(boot.warmPptxImport).toHaveBeenCalledTimes(warm === boot.warmPptxImport ? 1 : 0)
    expect(boot.warmGladWorker).toHaveBeenCalledTimes(warm === boot.warmGladWorker ? 1 : 0)
    vi.clearAllMocks()
  }
})

it('a .ppt with a password says so in words', async () => {
  const { ConvertRefusedError } = await import('@gladoffice/office-convert')
  office.convert.mockRejectedValue(new ConvertRefusedError('needsPassword'))
  boot.loadTemplates.mockResolvedValue({ templateLibrary: {} })
  await mountEditor({} as HTMLElement, { lang: 'en' } as EditorContext)
  const { convertToPptx } = boot.mountEditor.mock.lastCall![1]
  await expect(convertToPptx(new Uint8Array(1), 'ppt', {})).rejects.toThrow(
    /protected with a password/,
  )
})
