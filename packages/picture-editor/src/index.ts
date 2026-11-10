// SPDX-License-Identifier: Apache-2.0
/**
 * The light picture editor (docs/spec/picture-editor.md). Hosts import this module
 * dynamically: `openPictureEditor` is Edit picture (a full-screen modal over any editor),
 * `mountPictureEditor` the Picture tab.
 */
import type { PictureDoc } from './doc'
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
}

export interface PictureEditorResult {
  /** the edited picture: PNG, or JPEG when a JPEG came in and stayed opaque */
  blob: Blob
  width: number
  height: number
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
      props: { src: options.src, lang: options.lang, onDone: finish },
    })
  })
}

export interface PictureTabOptions {
  /** the picture to open, or none for a new blank one */
  file?: Blob
  /** a new picture's size */
  width?: number
  height?: number
  lang: () => string
  /** after every change (dirty state, undo and redo) */
  onChange?: () => void
  /** what the tab shows above the tools (its File row) */
  head?: import('svelte').Snippet
}

export interface PictureTab {
  readonly doc: PictureDoc
  undo(): void
  redo(): void
  readonly canUndo: boolean
  readonly canRedo: boolean
  /** unsaved changes since the last save (a new blank picture has none) */
  readonly dirty: boolean
  /** the flattened picture in `type` */
  save(type?: SaveType): Promise<Blob>
  markSaved(): void
  destroy(): void
}

/** the Picture tab: mounts the editor in `target` */
export async function mountPictureEditor(
  target: HTMLElement,
  options: PictureTabOptions,
): Promise<PictureTab> {
  const [{ mount, unmount }, { default: Editor }, { PictureDoc }, { decode, encode }] =
    await Promise.all([
      import('svelte'),
      import('./PictureEditor.svelte'),
      import('./doc'),
      import('./codec'),
    ])
  let doc: PictureDoc
  if (options.file) {
    const { pixels } = await decode(options.file)
    doc = new PictureDoc(pixels.width, pixels.height, pixels)
  } else {
    const width = options.width ?? 1200
    const height = options.height ?? 800
    const white = new Uint8ClampedArray(width * height * 4).fill(255)
    doc = new PictureDoc(width, height, { width, height, data: white })
  }
  const openPicture = () =>
    new Promise<Awaited<ReturnType<typeof decode>>['pixels'] | null>((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/*'
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) return resolve(null)
        try {
          resolve((await decode(file)).pixels)
        } catch {
          resolve(null)
        }
      }
      input.oncancel = () => resolve(null)
      input.click()
    })
  const editor = mount(Editor, {
    target,
    props: {
      doc,
      lang: options.lang,
      head: options.head,
      onChange: options.onChange,
      openPicture,
    },
  }) as { undo(): void; redo(): void; finishPending(): void }
  return {
    doc,
    undo: () => editor.undo(),
    redo: () => editor.redo(),
    get canUndo() {
      return doc.history.canUndo
    },
    get canRedo() {
      return doc.history.canRedo
    },
    get dirty() {
      return doc.dirty
    },
    async save(type = 'image/png') {
      editor.finishPending()
      await new Promise((resolve) => setTimeout(resolve, 0))
      return encode(doc.flatten(), type)
    },
    markSaved: () => doc.markSaved(),
    destroy: () => void unmount(editor),
  }
}

export type { SaveType }
