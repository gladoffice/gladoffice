// SPDX-License-Identifier: Apache-2.0
// A recipe in the page's batch runner (docs/spec/conversions.md, 10.9).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorKind } from '@gladoffice/platform'
import { targetsFor } from '@gladoffice/platform/conversions'
import { completeStep, type RecipeStep } from '@gladoffice/platform/recipes'

vi.mock('../src/i18n/runtime.svelte', async () => {
  const { en } = await import('../src/i18n/en')
  return {
    currentLang: () => 'en',
    t: (key: keyof typeof en, params: Record<string, string> = {}) =>
      en[key].replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? ''),
  }
})
vi.mock('@gladoffice/platform/yield-to-main', () => ({ nextPaint: async () => {} }))
const openHidden = vi.hoisted(() => vi.fn())
vi.mock('../src/hidden-editor', async (original) => ({
  ...(await original<typeof import('../src/hidden-editor')>()),
  openHidden,
}))
const recipePdf = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/pdf/recipe-pdf', () => ({ recipePdf }))
const runPictureSteps = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/image-editor/batch/recipe-file', () => ({ runPictureSteps }))

const runOfficeSteps = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/docs-core/office-recipe', () => ({ runOfficeSteps }))

const { convertFiles } = await import('../src/convert/runner')

const file = (name: string) => new File([new Uint8Array([1])], name)
const jobs = (recipe: RecipeStep[], ...names: string[]) =>
  names.map((name) => ({ file: file(name), recipe }))
const compress = completeStep('pdf-compress')
const resize = completeStep('image-resize')

afterEach(() => vi.unstubAllGlobals())

beforeEach(() => {
  vi.clearAllMocks()
  // the recipes' words, a rune module, load with the first file
  vi.stubGlobal('$state', (value: unknown) => value)
  recipePdf.mockImplementation(async () => ({ bytes: new Uint8Array([2]), notes: ['a note'] }))
  runPictureSteps.mockImplementation(async () => ({
    bytes: new Uint8Array([3]),
    mimeType: 'image/png',
  }))
  openHidden.mockImplementation(
    async (given: { name: string; bytes: Uint8Array }, kind: EditorKind) => ({
      notes: [],
      exportAs: async (id: string) => ({
        id: 'x',
        name: `out.${id}`,
        bytes: new Uint8Array([...given.bytes, 9]),
        mimeType: 'text/plain',
        lastModified: 1,
        kind,
      }),
      save: async (id: string) => ({
        id: 'x',
        name: `out.${id}`,
        bytes: new Uint8Array([...given.bytes, 9]),
        mimeType: 'text/plain',
        lastModified: 1,
      }),
      dispose: () => {},
    }),
  )
})

it('a recipe names the files it does not take, and runs the others', async () => {
  const result = await convertFiles(jobs([compress], 'a.pdf', 'b.png', 'c.docx'), {})
  expect(result.files.map(({ name }) => name)).toEqual(['a.pdf'])
  expect(result.skipped).toEqual([
    { name: 'b.png', reason: 'This recipe takes PDF files' },
    { name: 'c.docx', reason: 'This recipe takes PDF files' },
  ])
  expect(result.notes.map(({ text }) => text)).toEqual(['a note'])
  expect(recipePdf).toHaveBeenCalledTimes(1)
})

it('an Office file keeps its type, and what a step left is said', async () => {
  runOfficeSteps.mockResolvedValue({
    bytes: new Uint8Array([4]),
    notes: [{ code: 'left', find: 'Acme', n: 2 }, { code: 'signature' }],
  })
  const steps = [completeStep('office-replace', { find: 'Acme' })]
  // one at a time: of two first imports at once, Vitest gives the second the real module
  const result = await convertFiles(jobs(steps, 'a.docm', 'b.xlsx', 'c.pdf'), { concurrency: 1 })
  expect(result.files.map(({ name }) => name)).toEqual(['a.docm', 'b.xlsx'])
  expect(runOfficeSteps.mock.calls.map(([, kind]) => kind)).toEqual(['docx', 'xlsx'])
  expect(result.skipped).toEqual([
    { name: 'c.pdf', reason: 'This recipe takes Word, Excel and PowerPoint files' },
  ])
  expect(result.notes[0]!.text).toContain('“Acme” still stands in 2 places')
  expect(result.notes[1]!.text).toBe('The digital signature was removed, as the file changed')
})

it('a step that fails names its file', async () => {
  runPictureSteps.mockRejectedValueOnce(new Error('It is animated'))
  const result = await convertFiles(jobs([resize], 'a.png', 'b.png'), { concurrency: 1 })
  expect(result.skipped).toEqual([{ name: 'a.png', reason: 'It is animated' }])
  expect(result.files.map(({ name }) => name)).toEqual(['b.png'])
})

it("the export at the end converts what the steps made, not the user's file", async () => {
  const ext = targetsFor('a.pdf').find(({ target }) => target.via === 'export')!.target.ext
  const steps = [compress, completeStep('export', { to: ext })]
  const result = await convertFiles(jobs(steps, 'a.pdf'), {})
  expect(result.skipped).toEqual([])
  expect(result.files.map(({ name }) => name)).toEqual([`a.${ext}`])
  // 2 is what the steps gave, 9 what the editor added
  expect([...result.files[0]!.bytes]).toEqual([2, 9])
})

it('Cancel keeps the finished files whole and nothing of the running one', async () => {
  const abort = new AbortController()
  let count = 0
  recipePdf.mockImplementation(async (_bytes, _steps, signal: AbortSignal) => {
    if (++count === 2) abort.abort()
    signal.throwIfAborted()
    return { bytes: new Uint8Array([2]), notes: [] }
  })
  const result = await convertFiles(jobs([compress], 'a.pdf', 'b.pdf', 'c.pdf'), {
    signal: abort.signal,
  })
  expect(result.canceled).toBe(true)
  expect(result.files.map(({ name }) => name)).toEqual(['a.pdf'])
  expect(result.skipped).toEqual([])
  expect(recipePdf).toHaveBeenCalledTimes(2)
})
