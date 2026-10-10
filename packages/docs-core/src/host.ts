// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type { DesktopApi } from './shared/ipc'

/** Capabilities supplied by an editor host; the core never chooses a transport. */
export type DocsHost = Partial<
  Pick<
    DesktopApi,
    | 'copyImageToClipboard'
    | 'webSearch'
    | 'imageSearch'
    | 'analyzeMedia'
    | 'aiGenerateImage'
    | 'createDocument'
    | 'fetchImage'
  >
>

const bindings = new WeakMap<Editor, { host: DocsHost }>()

/** Bind one editor, and release on disposal without touching a newer binding. */
export function bindDocsHost(editor: Editor, host: DocsHost): () => void {
  const binding = { host }
  bindings.set(editor, binding)
  const dispose = () => {
    if (bindings.get(editor) === binding) bindings.delete(editor)
    editor.off('destroy', dispose)
  }
  editor.on('destroy', dispose)
  return dispose
}

export function docsHost(editor: Editor): DocsHost {
  return bindings.get(editor)?.host ?? {}
}

export class DocsHostUnavailableError extends Error {
  constructor(capability: keyof DocsHost) {
    super(`The document host does not support ${capability}`)
    this.name = 'DocsHostUnavailableError'
  }
}

export function hostCapability<K extends keyof DocsHost>(
  editor: Editor,
  capability: K,
): NonNullable<DocsHost[K]> {
  const host = docsHost(editor)
  const fn = host[capability]
  if (!fn) throw new DocsHostUnavailableError(capability)
  return fn.bind(host) as NonNullable<DocsHost[K]>
}
