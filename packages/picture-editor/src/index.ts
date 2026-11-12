// SPDX-License-Identifier: Apache-2.0
/**
 * The light picture editor (docs/spec/picture-editor.md). Hosts import this module
 * dynamically: `openPictureEditor` is Edit picture (a full-screen modal over any editor);
 * `@gladoffice/picture-editor/shell` is the Picture tab (the shell's `mountEditor`).
 */
import type { SaveType } from './codec'

export interface PictureEditorOptions {
  /** the picture: a data:, blob: or same-origin URL, or its bytes */
  src: string | Blob
  /** the UI language, read again when it changes */
  lang: () => string
  /** closes the editor as cancelled (the host moved on) */
  signal?: AbortSignal
  /** where the modal mounts; document.body by default */
  target?: HTMLElement
  /**
   * the label of the head's Open in a new tab, from the host's dictionary; without it the
   * button is not shown (docs/spec/picture-editor.md, Linked tab)
   */
  openInTab?: string
}

export interface PictureEditorResult {
  /** the edited picture: PNG, or JPEG when a JPEG came in and stayed opaque */
  blob: Blob
  width: number
  height: number
  /** Open in a new tab: the host opens the picture in a linked tab instead of applying it */
  newTab?: boolean
  /** with `newTab`: the picture has changes the host's picture does not have */
  unsaved?: boolean
}

/** Edit picture: resolves with the result on Apply, null on Cancel, Escape or abort. */
export async function openPictureEditor(
  options: PictureEditorOptions,
): Promise<PictureEditorResult | null> {
  if (options.signal?.aborted) return null
  const [{ mount, unmount }, { default: Modal }] = await Promise.all([
    import('svelte'),
    import('./PictureModal.svelte'),
  ])
  if (options.signal?.aborted) return null
  return new Promise((resolve) => {
    let app: ReturnType<typeof mount> | null = null
    const finish = (result: PictureEditorResult | null) => {
      options.signal?.removeEventListener('abort', abort)
      if (app) void unmount(app)
      app = null
      resolve(result)
    }
    const abort = () => finish(null)
    options.signal?.addEventListener('abort', abort)
    app = mount(Modal, {
      target: options.target ?? document.body,
      props: {
        src: options.src,
        lang: options.lang,
        onDone: finish,
        ...(options.openInTab ? { openInTab: options.openInTab } : {}),
      },
    })
  })
}

export type { SaveType }
