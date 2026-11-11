// SPDX-License-Identifier: Apache-2.0
/**
 * The Picture editor kind (docs/spec/picture-editor.md): opens and saves local pictures in
 * a normal tab, with the shared File menu and Quick access.
 */
import { mount, unmount } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile, SaveFormat } from '@gladoffice/platform'
import { decode, encode, typeFor, type SaveType } from './codec'
import { PictureDoc } from './doc'
import PictureTab from './PictureTab.svelte'

const FORMATS: SaveFormat[] = [
  { id: 'png', extensions: ['png'], mimeType: 'image/png' },
  { id: 'jpeg', extensions: ['jpg', 'jpeg'], mimeType: 'image/jpeg', notice: 'lossy' },
  { id: 'webp', extensions: ['webp'], mimeType: 'image/webp', notice: 'lossy' },
]
const SAVES = /\.(png|jpe?g|webp)$/i

/** a new picture: white, 1200 × 800 */
function blankDoc(): PictureDoc {
  const width = 1200
  const height = 800
  return new PictureDoc(width, height, {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4).fill(255),
  })
}

function pickPicture() {
  return new Promise<Awaited<ReturnType<typeof decode>>['pixels'] | null>((resolve) => {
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
}

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  let original = context.file
  // formats it only opens (GIF, BMP, ICO, AVIF) save as PNG beside the original
  let name = original
    ? SAVES.test(original.name)
      ? original.name
      : `${original.name.replace(/\.[^.]+$/, '')}.png`
    : 'Untitled.png'
  const untitledId = crypto.randomUUID()
  const doc = original
    ? await decode(new Blob([original.bytes.slice()], { type: original.mimeType })).then(
        ({ pixels }) => new PictureDoc(pixels.width, pixels.height, pixels),
      )
    : blankDoc()
  // a file that only opens here is unsaved until it is saved as PNG
  let converted = Boolean(original && !SAVES.test(original.name))
  const props = $state({
    doc,
    lang: context.lang,
    unsaved: converted,
    canUndo: false,
    canRedo: false,
    editor: undefined as { undo(): void; redo(): void; finishPending(): void } | undefined,
    onOpen: () => context.request?.('open'),
    onSave: () => context.request?.('save'),
    onSaveAs: () => context.request?.('save-as'),
    onChange() {
      props.canUndo = doc.history.canUndo
      props.canRedo = doc.history.canRedo
      props.unsaved = doc.dirty || converted
      context.onDirty(props.unsaved)
    },
    openPicture: pickPicture,
  })
  const app = mount(PictureTab, { target: container, props })
  context.onTitle(name)
  if (converted) context.onDirty(true)

  async function capture(type: SaveType): Promise<OfficeFile> {
    props.editor?.finishPending()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const blob = await encode(doc.flatten(), type)
    return {
      id: original?.id ?? untitledId,
      name,
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType: type,
      lastModified: Date.now(),
    }
  }

  return {
    async save(options) {
      const format = FORMATS.find((f) => f.id === options?.format)
      if (format && !format.extensions.some((ext) => name.toLowerCase().endsWith(`.${ext}`)))
        name = `${name.replace(/\.[^.]+$/, '')}.${format.extensions[0]}`
      if (original && !doc.dirty && !converted && !format) return original
      return capture(format ? (format.mimeType as SaveType) : typeFor(name))
    },
    saveFormats: () => FORMATS,
    saved(file) {
      original = file
      name = file.name
      converted = false
      doc.markSaved()
      props.unsaved = false
      context.onTitle(name)
    },
    focus: () => container.querySelector<HTMLElement>('[data-pe-canvas]')?.focus(),
    undo() {
      if (!doc.history.canUndo) return false
      props.editor?.undo()
      return true
    },
    redo() {
      if (!doc.history.canRedo) return false
      props.editor?.redo()
      return true
    },
    setLang(lang) {
      props.lang = lang
    },
    dispose: () => void unmount(app),
  }
}
