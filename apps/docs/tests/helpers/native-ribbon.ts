// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount } from 'svelte'
import { vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import type { Lang } from '@gladoffice/i18n'
import Ribbon from '../../src/web-svelte/Ribbon.svelte'
import type { RibbonProps } from '../../src/renderer/ribbon-props'
import { computeFormatState } from '../../src/renderer/components/ribbon-format-state'
import { createComponentProps } from '../../src/web-svelte/component-props.svelte'
import { ribbonProps } from './ribbon-props'

/** Mount the production Svelte Ribbon with controlled document and host inputs. */
export function mountNativeRibbon(
  editor: Editor,
  lang: Lang,
  overrides: Partial<RibbonProps> = {},
) {
  const props: RibbonProps = createComponentProps({
    ...ribbonProps(editor, computeFormatState(editor)),
    lang,
    documentKey: {},
    active: true,
    pickImage: async () => null,
    windowCommands: {
      openNew: async () => undefined,
      list: async () => [],
      focus: async () => undefined,
    },
    ...overrides,
  })
  const container = document.body.appendChild(document.createElement('div'))
  const component = mount(Ribbon, { target: container, props })
  flushSync()
  let disposed = false
  return {
    container,
    props,
    render(patch: Partial<RibbonProps> = {}) {
      flushSync(() => {
        Object.assign(props, { formatState: computeFormatState(editor), ...patch })
      })
    },
    dispose() {
      if (disposed) return
      disposed = true
      flushSync(() => void unmount(component))
      container.remove()
    },
  }
}

export type NativeRibbon = ReturnType<typeof mountNativeRibbon>

/** jsdom has no layout observer; tests that measure overflow supply their own. */
export function stubRibbonResizeObserver() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
}
