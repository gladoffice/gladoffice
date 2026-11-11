// SPDX-License-Identifier: Apache-2.0
/**
 * Linked tab (docs/spec/picture-editor.md, Linked tab): a picture of the workbook opened in a
 * Picture tab whose Save replaces it, by the visual's id, through the same undoable
 * replacement Edit picture's Apply makes. Loaded when first used.
 */
import type { EditorContext, OfficeFile } from '@gladoffice/platform'

function dataUrlOf(bytes: Uint8Array, mimeType: string): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${mimeType};base64,${btoa(binary)}`
}

/** a picture's bytes from its data, blob or same-origin URL (a data URL is read here, not fetched) */
async function blobOf(src: string): Promise<Blob> {
  const data = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(src)
  if (!data) return (await fetch(src)).blob()
  const text = data[2] ? atob(data[3]!) : decodeURIComponent(data[3]!)
  return new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))], { type: data[1] || 'image/png' })
}

export async function openLinkedPicture(options: {
  openLinked: NonNullable<EditorContext['openLinked']>
  /** the picture as it is in the workbook */
  src: string
  /** the file's name without its extension */
  name: string
  /** the picture from the Edit picture modal, with the changes made there */
  from?: { blob: Blob; unsaved?: boolean }
  /** replaces the picture as one undo step; false when it is no longer there */
  replace(dataUrl: string): boolean
}): Promise<void> {
  const blob = options.from?.blob ?? (await blobOf(options.src))
  const jpeg = blob.type === 'image/jpeg'
  const name = `${options.name}.${jpeg ? 'jpg' : 'png'}`
  const file: OfficeFile = {
    id: crypto.randomUUID(),
    name,
    bytes: new Uint8Array(await blob.arrayBuffer()),
    mimeType: blob.type || 'image/png',
    lastModified: Date.now(),
  }
  options.openLinked(file, {
    label: name,
    ...(options.from?.unsaved ? { unsaved: true } : {}),
    async save(saved) {
      return options.replace(dataUrlOf(saved.bytes, saved.mimeType || 'image/png'))
        ? 'saved'
        : 'gone'
    },
  })
}
