// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-format-entry.md: code that does not arrive while a file opens is told in the
// browser's words, which the shell knows, and not as a damaged file.
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { afterEach, expect, it, vi } from 'vitest'
import { mountEditor } from '../src/web/mount'
import { context } from './helpers/editor-context'
import { nativeRootEnvironment } from './helpers/native-test-ui'

const parse = vi.hoisted(() => ({ fails: undefined as Promise<never> | undefined }))
vi.mock('../src/renderer/parse-off-thread', async (original) => ({
  ...(await original<typeof import('../src/renderer/parse-off-thread')>()),
  parseDocxOffThread: () => parse.fails,
}))

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.unstubAllGlobals()
})

it.each(['before', 'after'])(
  "code that does not arrive while a file opens fails the open with the browser's own message, %s the mount returns",
  async (when) => {
    nativeRootEnvironment()
    const message = 'Failed to fetch dynamically imported module: /assets/engine-1a2b.js'
    let fail!: (error: unknown) => void
    let answer!: () => void
    parse.fails = new Promise<never>((_, reject) => (fail = reject))
    // the mount returns once the converter has answered
    const ready = new Promise<void>((resolve) => (answer = resolve))
    const bytes = await buildDocx({ bodyXml: '<w:p/>' })
    const file = { id: 'a', name: 'a.docx', mimeType: '', bytes, lastModified: 1 }
    const ctx = { ...context(file), onOpenFailed: vi.fn() }
    const target = document.body.appendChild(document.createElement('div'))
    cleanups.push(() => target.remove())
    const mounting = mountEditor(target, ctx, { converter: { convert: vi.fn(), ready } })
    await vi.waitFor(() => expect(target.querySelector('.tiptap')).not.toBeNull(), 10_000)
    if (when === 'before') {
      const rejected = expect(mounting).rejects.toThrow(message)
      fail(new TypeError(message))
      // the failure is told in the same task
      await new Promise((resolve) => setTimeout(resolve))
      answer()
      await rejected
      expect(ctx.onOpenFailed).not.toHaveBeenCalled()
    } else {
      answer()
      const handle = await mounting
      cleanups.push(() => handle.dispose())
      // as a worker may hand it on
      fail(message)
      await vi.waitFor(() => expect(ctx.onOpenFailed).toHaveBeenCalledWith(message), 10_000)
    }
  },
)
