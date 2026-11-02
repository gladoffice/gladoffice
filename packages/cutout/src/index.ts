// SPDX-License-Identifier: Apache-2.0
/**
 * Remove Background for every editor's pictures (docs/spec/editors.md, Remove Background).
 * An editor opens the dialog with the picture and gets back the transparent picture, or
 * null when the person cancels; it applies the result through its own undoable change.
 * The dialog, the colour method and the one-click cut-out all load on first use.
 */

export interface RemoveBackgroundOptions {
  /** the picture: a data:, blob: or same-origin URL, or the picture's bytes */
  src: string | Blob
  /** the UI language, read again when it changes (a reactive getter keeps the dialog live) */
  lang: () => string
  /** closes the dialog as cancelled (the editor moved on) */
  signal?: AbortSignal
  /** where the dialog mounts; document.body by default */
  target?: HTMLElement
}

export interface RemoveBackgroundResult {
  /** the picture with its background removed, as a PNG data URL */
  dataUrl: string
  /** the same pixels, at most 2048 px on the longer side */
  pixels: ImageData
}

/** Open Remove Background; resolves with the result on Apply, null on Cancel or abort. */
export async function openRemoveBackground(
  options: RemoveBackgroundOptions,
): Promise<RemoveBackgroundResult | null> {
  if (options.signal?.aborted) return null
  const [{ mount, unmount }, { default: Dialog }] = await Promise.all([
    import('svelte'),
    import('./RemoveBackgroundDialog.svelte'),
  ])
  if (options.signal?.aborted) return null
  const src = typeof options.src === 'string' ? options.src : URL.createObjectURL(options.src)
  return new Promise((resolve) => {
    let app: ReturnType<typeof mount> | null = null
    const finish = (result: RemoveBackgroundResult | null) => {
      options.signal?.removeEventListener('abort', abort)
      if (app) void unmount(app)
      app = null
      if (typeof options.src !== 'string') URL.revokeObjectURL(src)
      resolve(result)
    }
    const abort = () => finish(null)
    options.signal?.addEventListener('abort', abort)
    app = mount(Dialog, {
      target: options.target ?? document.body,
      props: { src, lang: options.lang, onDone: finish },
    })
  })
}
