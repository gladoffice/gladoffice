// SPDX-License-Identifier: Apache-2.0
/**
 * The light image editor (docs/spec/image-editor.md). Hosts import this module
 * dynamically: `openImageEditor` is Edit picture (a full-screen modal over any editor);
 * `@gladoffice/image-editor/shell` is the Image tab (the shell's `mountEditor`).
 */
import type { SaveType } from './codec'

export interface ImageEditorOptions {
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
   * button is not shown (docs/spec/image-editor.md, Linked tab)
   */
  openInTab?: string
  /** Apply also hands back the selection (Living Photo's masks: living-photo.md, 4.2) */
  selection?: boolean
}

export interface ImageEditorResult {
  /** the edited picture: PNG, or JPEG when a JPEG came in and stayed opaque */
  blob: Blob
  width: number
  height: number
  /** Open in a new tab: the host opens the picture in a linked tab instead of applying it */
  newTab?: boolean
  /** with `newTab`: the picture has changes the host's picture does not have */
  unsaved?: boolean
  /** with the option `selection`: 0–255 a pixel, or null with nothing selected */
  selection?: Uint8Array | null
  /** with the option `selection`: the picture itself is as it came in */
  same?: boolean
}

/** Edit picture: resolves with the result on Apply, null on Cancel, Escape or abort. */
export async function openImageEditor(
  options: ImageEditorOptions,
): Promise<ImageEditorResult | null> {
  if (options.signal?.aborted) return null
  const [{ mount, unmount }, { default: Modal }] = await Promise.all([
    import('svelte'),
    import('./ImageModal.svelte'),
  ])
  if (options.signal?.aborted) return null
  return new Promise((resolve) => {
    let app: ReturnType<typeof mount> | null = null
    const finish = (result: ImageEditorResult | null) => {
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
        ...(options.selection ? { selection: true } : {}),
      },
    })
  })
}

export type { SaveType }

/**
 * The one-click cut-out without the editor (another editor's AI: docs/spec/agent-editors.md,
 * Comments, generated pictures, paragraphs and table sizes): the picture with its background
 * transparent as a PNG, or null when the model finds none. Loaded on use.
 */
export async function removePictureBackground(
  src: string | Blob,
): Promise<{ blob: Blob; transparent: number } | null> {
  return (await import('./agent/cut-out')).removePictureBackground(src)
}

export interface UpscalePictureOptions extends Omit<ImageEditorOptions, 'openInTab'> {
  /** the running job's words in the UI language: the tiles done and the time left */
  onProgress(text: string): void
}
/** the larger or cleaned picture (JPEG when an opaque JPEG came in, else PNG), or why it failed */
export type UpscaledPicture = { blob: Blob } | { failed: string }

/**
 * Smart Upscale & Enhance on another editor's picture (docs/spec/image-editor.md): the dialog,
 * then the job; null when the user closed the dialog or `signal` stopped it. Loaded on use.
 */
export async function upscalePicture(
  options: UpscalePictureOptions,
): Promise<UpscaledPicture | null> {
  return (await import('./size/upscale-picture')).upscalePicture(options)
}

/** An animated PNG, GIF or WebP's frames for another editor's video export; loaded on use. */
export async function pictureFrames(src: string) {
  return (await import('./codec')).pictureFrames(src)
}
