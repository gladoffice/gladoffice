// SPDX-License-Identifier: Apache-2.0
import type { AgentToolDef } from '@gladoffice/platform';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { captureImageToolsSession, type ImageToolEdit } from '@/app/editor/image-tools-session';
import { runBytesOp } from '@/app/document/runDocumentOp';
import { useDocumentStore } from '@/app/stores/documentStore';
import { openForEditing, readPage, serialize, type EditSession } from '@/engine/text/session';
import { readImageObjectPixels, type ImagePixels } from '@/engine/text/util/imagePixels';
import { NestedImageReplacement } from '@/engine/text/commands/NestedImageReplacement';
import { ReplaceImageCommand } from '@/engine/text/commands/ReplaceImageCommand';
import type { Affine } from '@/engine/text/types';
import { readI32, withAlloc } from '@/engine/pdfium/memory';
import { preparePdfPageOperation } from './page-operation-catalog';
import { pageObjectNumbers, PdfAgentFailure, sameBytes } from './run-receipts';
import type { PdfPageExecutorOptions } from './page-executor';

const MAX_IMAGE_PIXELS = 4 * 1024 * 1024;
const page = { type: 'integer', minimum: 1 };
const imageIndex = { type: 'integer', minimum: 0 };
function tool(
  name: string,
  description: string,
  properties: Record<string, unknown>,
): AgentToolDef {
  return {
    name,
    description,
    inputSchema: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  };
}
export const PDF_IMAGE_TOOLS: readonly AgentToolDef[] = [
  tool(
    'pdf_images_list',
    'Read image positions and editability on explicit one-based pages. imageIndex is zero-based within that page. Nested Form candidates are validated using the same Form-preserving backend before being advertised editable.',
    { pages: { type: 'array', items: page, minItems: 1, maxItems: 100, uniqueItems: true } },
  ),
  tool(
    'pdf_image_opacity',
    'Set one PDF image opacity as a percentage of its current source alpha. Malformed or unsupported Form structures fail without a source change.',
    { page, imageIndex, value: { type: 'number', minimum: 0, maximum: 100 } },
  ),
  tool(
    'pdf_image_cutout',
    'Remove edge-connected background from one PDF image using tolerance 0 to 100. Malformed or unsupported Form structures fail without a source change.',
    { page, imageIndex, value: { type: 'number', minimum: 0, maximum: 100 } },
  ),
  tool(
    'pdf_image_crop',
    'Crop one PDF image using intrinsic pixel coordinates, changing pixels and affine footprint together. Malformed or unsupported Form structures fail without a source change.',
    {
      page,
      imageIndex,
      rect: {
        type: 'object',
        properties: {
          x: { type: 'integer', minimum: 0 },
          y: { type: 'integer', minimum: 0 },
          width: { type: 'integer', minimum: 1 },
          height: { type: 'integer', minimum: 1 },
        },
        required: ['x', 'y', 'width', 'height'],
        additionalProperties: false,
      },
    },
  ),
];
export type PdfImageOperation =
  | { kind: 'list'; indices: number[] }
  | { kind: 'edit'; index: number; imageIndex: number; edit: ImageToolEdit };
interface ImageState {
  pixels: ImagePixels;
  matrix: Affine;
}
export interface PdfImageInverse {
  kind: 'image';
  pageObjectNumber: number;
  before: ImageState;
  after: ImageState;
}

export function preparePdfImageOperation(
  name: string,
  input: Record<string, unknown>,
  count: number,
): PdfImageOperation {
  if (name === 'pdf_images_list') {
    const result = preparePdfPageOperation('pdf_pages_list', input, count);
    if (!result.ok || result.operation.kind !== 'list' || result.operation.indices.length > 100)
      throw new PdfAgentFailure('invalid', 'Supply one to one hundred valid page numbers');
    return { kind: 'list', indices: result.operation.indices };
  }
  if (!PDF_IMAGE_TOOLS.some((tool) => tool.name === name))
    throw new PdfAgentFailure('unsupported', 'Unknown PDF image tool');
  const crop = name === 'pdf_image_crop';
  if (
    Object.keys(input).sort().join(',') !==
      (crop ? 'imageIndex,page,rect' : 'imageIndex,page,value') ||
    !Number.isSafeInteger(input.page) ||
    (input.page as number) < 1 ||
    (input.page as number) > count ||
    !Number.isSafeInteger(input.imageIndex) ||
    (input.imageIndex as number) < 0
  )
    throw new PdfAgentFailure('invalid', 'Supply a valid PDF image identity');
  let edit: ImageToolEdit;
  if (crop) {
    const rect = input.rect as { x: number; y: number; width: number; height: number };
    if (
      !rect ||
      typeof rect !== 'object' ||
      Array.isArray(rect) ||
      Object.keys(rect).sort().join(',') !== 'height,width,x,y' ||
      Object.values(rect).some((value) => !Number.isSafeInteger(value)) ||
      rect.x < 0 ||
      rect.y < 0 ||
      rect.width < 1 ||
      rect.height < 1
    )
      throw new PdfAgentFailure('invalid', 'Supply a valid pixel crop rectangle');
    edit = { kind: 'crop', rect: { ...rect } };
  } else {
    if (
      typeof input.value !== 'number' ||
      !Number.isFinite(input.value) ||
      input.value < 0 ||
      input.value > 100
    )
      throw new PdfAgentFailure('invalid', 'Supply a percentage from zero to one hundred');
    edit = { kind: name === 'pdf_image_opacity' ? 'opacity' : 'cutout', value: input.value };
  }
  return {
    kind: 'edit',
    index: (input.page as number) - 1,
    imageIndex: input.imageIndex as number,
    edit,
  };
}

function pixelSize(session: EditSession, pointer: number) {
  return withAlloc(session.pdf.m, 8, (ptr) =>
    session.pdf.m.FPDFImageObj_GetImagePixelSize(pointer, ptr, ptr + 4)
      ? { width: readI32(session.pdf.m, ptr), height: readI32(session.pdf.m, ptr + 4) }
      : null,
  );
}
function matrixMatches(a: Affine, b: Affine): boolean {
  return (Object.keys(a) as (keyof Affine)[]).every((key) => Math.abs(a[key] - b[key]) < 0.001);
}
function pixelsMatch(a: ImagePixels, b: ImagePixels): boolean {
  return a.width === b.width && a.height === b.height && sameBytes(a.rgba, b.rgba);
}
function readPixels(session: EditSession, index: number, pointer: number): ImagePixels {
  const size = pixelSize(session, pointer);
  if (!size || size.width < 1 || size.height < 1 || size.width * size.height > MAX_IMAGE_PIXELS)
    throw new PdfAgentFailure('unsupported', 'The image exceeds the safe agent pixel limit');
  const pixels = readImageObjectPixels(session.doc, index, pointer, { pixelSpace: 'source' });
  if (!pixels) throw new PdfAgentFailure('unsupported', 'The image pixels could not be decoded');
  return pixels;
}
function dispose(session: EditSession) {
  session.store.clearDocument();
  session.pdf.dispose();
}

export async function readPdfImages(indices: number[], assertCurrent: () => void): Promise<string> {
  const source = useDocumentStore.getState();
  const bytes = await currentDocumentBytes();
  assertCurrent();
  if (!bytes) throw new PdfAgentFailure('stale', 'The PDF is unavailable');
  const session = await openForEditing(bytes, source.password);
  try {
    assertCurrent();
    const images = indices.flatMap((index) => {
      readPage(session.store, index);
      return session.doc.page(index).images.map((image, imageIndex) => {
        const size = pixelSize(session, image.pdfiumObjPtr);
        let editable = !image.locked && !!size && size.width * size.height <= MAX_IMAGE_PIXELS;
        if (editable && image.containerPtr) {
          try {
            const prepared = new NestedImageReplacement(
              session.doc,
              session.doc.page(index),
              image,
              readPixels(session, index, image.pdfiumObjPtr),
              image.matrix,
            );
            prepared.disposePrepared();
          } catch {
            editable = false;
          }
        }
        return {
          page: index + 1,
          imageIndex,
          matrix: image.matrix,
          pixels: size,
          editable,
          ...(image.containerPtr && !editable ? { unsupported: 'unsupported-form-structure' } : {}),
        };
      });
    });
    return JSON.stringify({ images: images.slice(0, 1000), truncated: images.length > 1000 });
  } finally {
    dispose(session);
  }
}

export async function executePdfImage(
  operation: Extract<PdfImageOperation, { kind: 'edit' }>,
  options: PdfPageExecutorOptions,
): Promise<{ applied: boolean; output: string }> {
  const { assertCurrent } = options;
  assertCurrent();
  const captured = useDocumentStore.getState();
  let inverse: PdfImageInverse | undefined;
  let preparationError: unknown;
  const applied = await runBytesOp(
    'editImage',
    async (bytes) => {
      let session: EditSession | undefined;
      try {
        const numbers = await pageObjectNumbers(bytes, assertCurrent);
        assertCurrent();
        session = await openForEditing(bytes, captured.password);
        assertCurrent();
        readPage(session.store, operation.index);
        const image = session.doc.page(operation.index).images[operation.imageIndex];
        if (!image || image.locked)
          throw new PdfAgentFailure('unsupported', 'The image is missing or locked');
        const before: ImageState = {
          pixels: readPixels(session, operation.index, image.pdfiumObjPtr),
          matrix: { ...image.matrix },
        };
        if (
          operation.edit.kind === 'crop' &&
          (operation.edit.rect.x + operation.edit.rect.width > before.pixels.width ||
            operation.edit.rect.y + operation.edit.rect.height > before.pixels.height)
        )
          throw new PdfAgentFailure('invalid', 'The crop exceeds the source image');
        session.store.selection.selectImage(image.id);
        const tools = captureImageToolsSession(session.store, {
          canEdit: () => {
            assertCurrent();
            return true;
          },
        });
        if (!tools) throw new PdfAgentFailure('unsupported', 'The image tool is unavailable');
        try {
          const loaded = await tools.load();
          assertCurrent();
          let applied = false;
          try {
            applied = !!loaded && tools.apply(operation.edit);
          } catch (error) {
            if (error instanceof PdfAgentFailure) throw error;
          }
          if (!applied)
            throw new PdfAgentFailure(
              'unsupported',
              'The image structure could not be safely edited',
            );
        } finally {
          tools.dispose();
        }
        const after: ImageState = {
          pixels: readPixels(session, operation.index, image.pdfiumObjPtr),
          matrix: { ...image.matrix },
        };
        if (pixelsMatch(before.pixels, after.pixels) && matrixMatches(before.matrix, after.matrix))
          return bytes;
        const output = await serialize(session.doc);
        assertCurrent();
        // A fresh reader proves the actual saved pixels/placement before committing.
        const reopened = await openForEditing(output, captured.password);
        try {
          assertCurrent();
          readPage(reopened.store, operation.index);
          const matches = reopened.doc
            .page(operation.index)
            .images.filter(
              (item) =>
                matrixMatches(item.matrix, after.matrix) &&
                pixelsMatch(readPixels(reopened, operation.index, item.pdfiumObjPtr), after.pixels),
            );
          if (matches.length !== 1)
            throw new PdfAgentFailure('unsupported', 'The saved image target is ambiguous');
          inverse = { kind: 'image', pageObjectNumber: numbers[operation.index]!, before, after };
        } finally {
          dispose(reopened);
        }
        return output;
      } catch (error) {
        preparationError = error;
        throw error;
      } finally {
        if (session) dispose(session);
      }
    },
    {
      assertCurrent,
      onCommitted: (commit) => {
        if (!inverse) throw new Error('The image inverse was not prepared');
        const stamp = {
          ...options.expected,
          revision: JSON.stringify([
            captured.revision + 1,
            commit.document
              .allPageInfos()
              .map((_, index) => (captured.pageRevisions[index] ?? 0) + 1),
          ]),
        };
        options.onCommitted(commit, inverse, stamp);
      },
    },
  );
  if (preparationError) throw preparationError;
  return {
    applied,
    output: applied ? 'Applied the PDF image operation.' : 'The PDF image was not changed.',
  };
}

export async function undoPdfImage(
  bytes: Uint8Array,
  inverse: PdfImageInverse,
  password: string | undefined,
  assertCurrent: () => void,
): Promise<Uint8Array> {
  const numbers = await pageObjectNumbers(bytes, assertCurrent);
  assertCurrent();
  const index = numbers.indexOf(inverse.pageObjectNumber);
  if (index < 0) throw new PdfAgentFailure('conflict', 'The image page was removed');
  const session = await openForEditing(bytes, password);
  try {
    assertCurrent();
    readPage(session.store, index);
    const matches = session.doc
      .page(index)
      .images.filter(
        (image) =>
          !image.locked &&
          matrixMatches(image.matrix, inverse.after.matrix) &&
          pixelsMatch(readPixels(session, index, image.pdfiumObjPtr), inverse.after.pixels),
      );
    if (matches.length !== 1)
      throw new PdfAgentFailure('conflict', 'The edited image was replaced, changed or duplicated');
    try {
      session.store.dispatch(
        new ReplaceImageCommand({
          pageIndex: index,
          imageId: matches[0]!.id,
          image: inverse.before.pixels,
          matrix: inverse.before.matrix,
          requireSuccess: true,
        }),
      );
    } catch {
      throw new PdfAgentFailure('conflict', 'The image structure cannot be safely restored');
    }
    const output = await serialize(session.doc);
    assertCurrent();
    return output;
  } finally {
    dispose(session);
  }
}
