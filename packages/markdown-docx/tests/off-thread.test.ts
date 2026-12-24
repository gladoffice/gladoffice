// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Marked } from 'marked'
import { serveTimedWorker, type WorkerScope } from '@gladoffice/platform/timed-worker'
import { parseMarkdown } from '../src/index'
import { runMarkupJob } from '../src/markup-jobs'

/** A Worker in this thread that answers through structured clones, or never. */
function fakeWorkerClass(answer: boolean) {
  return class {
    onmessage: ((event: MessageEvent) => void) | null = null
    onerror: ((event: ErrorEvent) => void) | null = null
    private readonly scope: WorkerScope = {
      onmessage: null,
      postMessage: (data) =>
        setTimeout(() => this.onmessage?.({ data: structuredClone(data) } as MessageEvent)),
    }
    constructor() {
      if (answer) serveTimedWorker(runMarkupJob, this.scope)
      else this.scope.postMessage({ ready: true })
    }
    postMessage(data: unknown) {
      const copy = structuredClone(data)
      setTimeout(() => this.scope.onmessage?.({ data: copy } as MessageEvent))
    }
    terminate() {
      this.scope.onmessage = null
    }
  }
}

async function offThread(worker?: 'answers' | 'never') {
  vi.resetModules()
  if (worker) vi.stubGlobal('Worker', fakeWorkerClass(worker === 'answers'))
  return import('../src/off-thread')
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const SAMPLE = [
  '# Title',
  '',
  'Some *emphasis*, **strong**, `code` and a [link](https://example.com).',
  '',
  '- one',
  '  - nested',
  '- [ ] task',
  '',
  '| a | b |',
  '| - | - |',
  '| 1 | 2 |',
  '',
  '$$x^2$$',
  '',
  '```js',
  'let x = 1',
  '```',
].join('\n')

describe('Markdown off the page', () => {
  it('a Markdown file over the size limit is refused before parsing', async () => {
    const { MARKUP_LIMITS, parseMarkdownOffThread, lexMarkdownOffThread } = await offThread()
    const big = 'x'.repeat(MARKUP_LIMITS.maxChars + 1)
    await expect(parseMarkdownOffThread(big)).rejects.toMatchObject({
      name: 'MarkupLimitError',
      reason: 'too-large',
    })
    await expect(lexMarkdownOffThread(big)).rejects.toMatchObject({ reason: 'too-large' })
  })

  it('a deeply nested list is refused before parsing', async () => {
    const { parseMarkdownOffThread, assertMarkdownWithinLimits } = await offThread()
    const nested = (levels: number, indent = '  ') =>
      Array.from({ length: levels }, (_, i) => `${indent.repeat(i)}- item ${i}`).join('\n')
    await expect(parseMarkdownOffThread(nested(1000))).rejects.toMatchObject({
      reason: 'too-complex',
    })
    expect(() => assertMarkdownWithinLimits(nested(129))).toThrow(/indented 256 columns/)
    expect(() => assertMarkdownWithinLimits(nested(65, '\t'))).toThrow(/indented 256 columns/)
    expect(() => assertMarkdownWithinLimits(nested(100))).not.toThrow()
    // deep indentation that is not a list item is code or text
    expect(() => assertMarkdownWithinLimits(`${' '.repeat(400)}x\n`)).not.toThrow()
  })

  it('an HTML page nested too deeply is refused before parsing', async () => {
    const { assertHtmlNesting, MARKUP_LIMITS } = await offThread()
    const deep = (n: number) => `${'<div>'.repeat(n)}x${'</div>'.repeat(n)}`
    expect(() => assertHtmlNesting(deep(MARKUP_LIMITS.maxHtmlDepth))).not.toThrow()
    expect(() => assertHtmlNesting(deep(MARKUP_LIMITS.maxHtmlDepth + 1))).toThrow(/nests more/)
    // tags the parser closes by itself, void and self-closed ones do not count
    expect(() => assertHtmlNesting('<p>'.repeat(200_000))).not.toThrow()
    expect(() => assertHtmlNesting('<br><img src=x><span/>'.repeat(10_000))).not.toThrow()
  })

  it('a parse that runs past the time limit is stopped and refused', async () => {
    const { parseMarkdownOffThread, lexMarkdownOffThread } = await offThread('never')
    await expect(parseMarkdownOffThread('# a', 30)).rejects.toMatchObject({
      name: 'MarkupLimitError',
      reason: 'too-complex',
    })
    await expect(lexMarkdownOffThread('# a', { timeoutMs: 30 })).rejects.toMatchObject({
      reason: 'too-complex',
    })
  })

  it('an aborted lex is stopped, and its time is not taken from the next one', async () => {
    const { lexMarkdownOffThread } = await offThread('never')
    const typing = new AbortController()
    const old = lexMarkdownOffThread('# a', { timeoutMs: 200, signal: typing.signal })
    await new Promise((resolve) => setTimeout(resolve, 150))
    typing.abort()
    await expect(old).rejects.toMatchObject({ name: 'AbortError' })
    const started = performance.now()
    await expect(lexMarkdownOffThread('# ab', { timeoutMs: 200 })).rejects.toMatchObject({
      reason: 'too-complex',
    })
    expect(performance.now() - started).toBeGreaterThan(190)
  })

  it('normal Markdown parses to the same document off the page', async () => {
    const { parseMarkdownOffThread, lexMarkdownOffThread } = await offThread('answers')
    const { source, ...document } = await parseMarkdownOffThread(SAMPLE)
    expect(document).toEqual(await parseMarkdown(SAMPLE))
    // with the text of each block beside it
    expect(source?.content?.map(({ raw, gap }) => `${raw}${gap}`).join('')).toBe(SAMPLE)
    const tokens = await lexMarkdownOffThread(SAMPLE, { gfm: true, breaks: false })
    expect(new Marked().parser(tokens)).toBe(
      new Marked().parse(SAMPLE, { gfm: true, breaks: false, async: false }),
    )
    // text without a Markdown block, which Tiptap reads as HTML
    for (const text of ['', '  \n', '[a]: https://example.com\n'])
      expect(await parseMarkdownOffThread(text)).toEqual(await parseMarkdown(text))
    // inline, where there is no Worker, it is the same again, the texts too
    const inline = await offThread()
    expect(await inline.parseMarkdownOffThread(SAMPLE)).toEqual({ ...document, source })
  })
})
