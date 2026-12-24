// SPDX-License-Identifier: Apache-2.0
/** Read-only object exports bind delivery to one permitted, current PDF source. */
import { documentStore } from '@/app/stores/documentStore';
import { editorStore } from '@/app/editor/editorSession';
import type { PdfDocument } from '@/engine/pdfium/document';
import { listAttachments, readAttachment, type Attachment } from '@/engine/pdfium/attachments';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
import { readImageObjectPixels } from '@/engine/text/util/imagePixels';
import { encodeRgbaAsPng } from '@/engine/text/util/externalImageEdit';
import { getPlatform, IMAGE_FILTER } from '@/platform';
import { readDocument } from './runDocumentOp';
import { typedCommit, typedIn } from './turns';

/**
 * Bind derived output to its source (the open document unless given) and recheck
 * live copy permission before delivery. `revision` pins the one a panel rendered.
 */
export async function captureCopySource(expected?: PdfDocument, revision?: number) {
  const asked = documentStore.getState();
  if (expected && (asked.doc !== expected || asked.revision !== (revision ?? asked.revision)))
    return null;
  if (typedCommit() && !(await typedIn())) return null;
  const state = documentStore.getState();
  const { doc } = state;
  if (!doc) return null;
  const isCurrent = () => {
    const current = documentStore.getState();
    return (
      current.doc === doc &&
      current.sourceGeneration === state.sourceGeneration &&
      !current.loading &&
      !doc.isDisposed &&
      current.revision === state.revision &&
      current.pageRevisions === state.pageRevisions &&
      (isOwnerUnlocked(doc) || readPermissions(doc).copy)
    );
  };
  const name = (state.file?.name ?? 'document').replace(/\.pdf$/i, '');
  return isCurrent() ? { name, isCurrent } : null;
}

/** The panel supplies its rendered source/revision so an old row cannot address a new file. */
export async function exportAttachment(
  doc: PdfDocument,
  attachment: Attachment,
  revision: number,
): Promise<boolean> {
  const target = { ...attachment };
  const source = await captureCopySource(doc, revision);
  if (!source) return false;
  const bytes = await readDocument('extractAttachment', (doc) => {
    if (!source.isCurrent()) return null;
    const current = listAttachments(doc).find((item) => item.index === target.index);
    if (
      !current ||
      current.name !== target.name ||
      current.size !== target.size ||
      current.description !== target.description ||
      current.mimeType !== target.mimeType
    )
      return null;
    return readAttachment(doc, target.index);
  });
  if (!bytes || !source.isCurrent()) return false;
  const ext = target.name.split('.').pop() ?? '';
  return (
    await getPlatform().saveAs(
      target.name,
      bytes,
      ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined,
    )
  ).ok;
}

/** Capture the selected image once; changing selection never retargets the pending PNG. */
export async function exportSelectedImage(): Promise<boolean> {
  const doc = editorStore.document;
  const host = doc?.hostDocument;
  if (!doc || doc.disposed || !host) return false;
  const id = editorStore.selection.value.imageIds[0];
  const source = await captureCopySource(host);
  if (!source || !id) return false;
  for (const page of doc.loadedPages()) {
    const image = page.findImage(id);
    if (!image) continue;
    const pointer = image.pdfiumObjPtr;
    const matrix = { ...image.matrix };
    const isCurrent = () =>
      source.isCurrent() &&
      editorStore.document === doc &&
      !doc.disposed &&
      page.findImage(id) === image &&
      image.pdfiumObjPtr === pointer &&
      (Object.keys(matrix) as (keyof typeof matrix)[]).every(
        (key) => image.matrix[key] === matrix[key],
      );
    const pixels = readImageObjectPixels(doc, page.index, pointer);
    if (!pixels || !isCurrent()) return false;
    const png = await encodeRgbaAsPng(pixels);
    if (!isCurrent()) return false;
    return (await getPlatform().saveAs(`image-p${page.index + 1}.png`, png, [IMAGE_FILTER])).ok;
  }
  return false;
}
