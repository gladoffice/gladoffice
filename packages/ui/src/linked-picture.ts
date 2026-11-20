// SPDX-License-Identifier: Apache-2.0
/**
 * Linked tab (docs/spec/image-editor.md, Linked tab): a host's picture opened in a Picture
 * tab whose Save the host writes back (Docs by the picture's place, Sheets by the visual's
 * id). Loaded on use, when a picture is opened in a tab.
 */
import type { EditorContext, EditorLink, OfficeFile } from '@gladoffice/platform'
import { blobOf } from '@gladoffice/platform/base64'

/**
 * Open a picture in a linked tab: as it is (`src`), or `from` the Edit picture modal with the
 * changes made there. The file is `<name>.jpg` for a JPEG and `<name>.png` otherwise.
 */
export async function openLinkedPicture(options: {
  openLinked: NonNullable<EditorContext['openLinked']>
  /** the picture as it is in the document */
  src: string
  /** the file's name without its extension */
  name: string
  /** the picture from the Edit picture modal, with the changes made there */
  from?: { blob: Blob; unsaved?: boolean }
  /** writes the saved picture back as one undo step; 'gone' when it is no longer there */
  save: EditorLink['save']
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
    save: options.save,
  })
}
