// SPDX-License-Identifier: Apache-2.0
/**
 * Linked tab (docs/spec/picture-editor.md, Linked tab): a picture of the PDF opened in a
 * Picture tab whose Save replaces it, by the image's id, through the replace command Edit
 * picture's Apply dispatches (one undo step). Loaded when first used.
 */
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import type { EditorStore } from '@/engine/text/store/EditorStore';
import type { ImagePixels } from '@/engine/text/util/imagePixels';
import { ReplaceImageCommand } from '@/engine/text/commands/ReplaceImageCommand';

/** A picture file's pixels (the browser decodes it). */
export async function decodePicture(file: OfficeFile): Promise<ImagePixels> {
  const bitmap = await createImageBitmap(
    new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.mimeType }),
  );
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: bitmap.width, height: bitmap.height, rgba: new Uint8Array(data) };
  } finally {
    bitmap.close();
  }
}

export function openLinkedPicture(options: {
  openLinked: NonNullable<EditorContext['openLinked']>;
  store: EditorStore;
  target: { pageIndex: number; imageId: string };
  /** the picture as PNG or JPEG: as it is, or the Edit picture modal's with its changes */
  blob: Blob;
  bytes: Uint8Array;
  /** the file's name without its extension */
  name: string;
  unsaved?: boolean;
  canEdit(): boolean;
  decode?: (file: OfficeFile) => Promise<ImagePixels>;
}): void {
  const { store, target } = options;
  const jpeg = options.blob.type === 'image/jpeg';
  const name = `${options.name}.${jpeg ? 'jpg' : 'png'}`;
  const present = () => {
    const document = store.document;
    if (!document || document.disposed || !options.canEdit()) return false;
    const image = document.page(target.pageIndex).findImage(target.imageId);
    return !!image && !image.locked;
  };
  options.openLinked(
    {
      id: crypto.randomUUID(),
      name,
      bytes: options.bytes,
      mimeType: jpeg ? 'image/jpeg' : 'image/png',
      lastModified: Date.now(),
    },
    {
      label: name,
      ...(options.unsaved ? { unsaved: true } : {}),
      async save(file) {
        if (!present()) return 'gone';
        const pixels = await (options.decode ?? decodePicture)(file);
        if (!present()) return 'gone';
        store.dispatch(
          new ReplaceImageCommand({
            pageIndex: target.pageIndex,
            imageId: target.imageId,
            image: pixels,
            requireSuccess: true,
          }),
        );
        return 'saved';
      },
    },
  );
}
