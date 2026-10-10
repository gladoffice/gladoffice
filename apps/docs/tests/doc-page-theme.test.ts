// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: exercise document theme precedence through the live native Docs root.
import { afterEach, beforeEach, describe, expect, it, vi, beforeAll } from 'vitest'
import {
  nativeRoot,
  nativeRootEnvironment,
  preloadNativeRoot,
  NATIVE_ROOT_PRELOAD_MS,
} from './helpers/native-test-ui'
beforeAll(preloadNativeRoot, NATIVE_ROOT_PRELOAD_MS)

vi.mock('react', () => {
  throw new Error('Document page theme must not load React hooks')
})

function setAttrs(doc: string | null, ui: string | null): void {
  const el = document.documentElement
  for (const [name, value] of [
    ['data-doc-theme', doc],
    ['data-theme', ui],
  ]) {
    if (value === null) el.removeAttribute(name!)
    else el.setAttribute(name!, value!)
  }
}

const initial = ['data-doc-theme', 'data-theme'].map((name) =>
  document.documentElement.getAttribute(name),
)
beforeEach(nativeRootEnvironment)
afterEach(() => {
  setAttrs(initial[0], initial[1])
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('native document page theme', () => {
  it('an explicit data-doc-theme pin wins over the UI theme', async () => {
    setAttrs('light', 'dark')
    const view = await nativeRoot()
    expect(view.controller.docThemeDark).toBe(false)
    expect(view.controller.darkPage).toBe(false)
    const before = view.controller.editor.state.doc
    setAttrs('dark', 'light')
    await vi.waitFor(() => expect(view.controller.docThemeDark).toBe(true))
    expect(view.controller.darkPage).toBe(true)
    expect(view.controller.editor.state.doc).toBe(before)
  })

  it('absent data-doc-theme follows the UI theme attribute', async () => {
    setAttrs(null, 'dark')
    const view = await nativeRoot()
    expect(view.controller.docThemeDark).toBe(true)
    expect(view.controller.darkPage).toBe(true)
    setAttrs(null, 'light')
    await vi.waitFor(() => expect(view.controller.docThemeDark).toBe(false))
    expect(view.controller.darkPage).toBe(false)
  })

  it('with no attributes at all it follows the live OS preference', async () => {
    setAttrs(null, null)
    const media = Object.assign(new EventTarget(), {
      matches: true,
      media: '(prefers-color-scheme: dark)',
    })
    vi.stubGlobal('matchMedia', () => media)
    const view = await nativeRoot()
    expect(view.controller.docThemeDark).toBe(true)
    expect(view.controller.darkPage).toBe(true)
    media.matches = false
    media.dispatchEvent(new Event('change'))
    await vi.waitFor(() => expect(view.controller.docThemeDark).toBe(false))
    expect(view.controller.darkPage).toBe(false)
  })
})
