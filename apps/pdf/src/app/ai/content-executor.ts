// SPDX-License-Identifier: Apache-2.0
/**
 * New page content with the edit mode's own commands (docs/spec/pdf-agent.md): text
 * and pictures are added or replaced in an isolated editing session and committed
 * with runBytesOp, as the text tools are.
 */
import { runBytesOp } from '@/app/document/runDocumentOp';
import { documentStore } from '@/app/stores/documentStore';
import { ensureFontsForText } from '@/engine/fonts/fallback';
import type { Rect } from '@/engine/pdfium/links';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { ReplaceImageCommand } from '@/engine/text/commands/ReplaceImageCommand';
import { SetColourCommand } from '@/engine/text/commands/SetColourCommand';
import { SetFontSizeCommand } from '@/engine/text/commands/SetFontSizeCommand';
import { openForEditing, readPage, serialize, type EditSession } from '@/engine/text/session';
import { attachedImage, fitRect } from './image-attachment';
import {
  edited,
  hexColor,
  opTool,
  pageIndex,
  schema,
  validRect,
  type PdfOpContext,
  type PdfOpDefinition,
} from './ops';
import { PdfAgentFailure } from './page-executor';

const coordinate = { type: 'number', minimum: -14400, maximum: 14400 };

/** Run `edit` in an isolated editing session of the current bytes and commit its output. */
export function editContent(
  label: string,
  context: PdfOpContext,
  edit: (session: EditSession) => void | Promise<void>,
): Promise<boolean> {
  const { password } = documentStore.getState();
  return runBytesOp(
    label,
    async (bytes) => {
      const session = await openForEditing(bytes, password);
      try {
        context.guard.assertCurrent();
        await edit(session);
        context.guard.assertCurrent();
        const output = await serialize(session.doc);
        context.guard.assertCurrent();
        return output;
      } finally {
        session.store.clearDocument();
        session.pdf.dispose();
      }
    },
    context.guard,
  );
}

export const PDF_CONTENT_OPS: readonly PdfOpDefinition[] = [
  {
    tool: opTool(
      'pdf_text_insert',
      'Add new text to the page content, as typing in edit mode does. x and y are the start of the first line\'s baseline in native PDF points (origin bottom-left). Lines are separated by "\\n". Default 12 pt black.',
      {
        page: schema.page,
        x: coordinate,
        y: coordinate,
        text: schema.text(),
        fontSize: { type: 'number', minimum: 1, maximum: 288 },
        color: schema.color,
      },
      ['fontSize', 'color'],
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      const text = (input.text as string).replace(/\r\n?/g, '\n');
      await ensureFontsForText(text);
      context.guard.assertCurrent();
      return edited(
        await editContent('editText', context, (session) => {
          readPage(session.store, index);
          const insert = new InsertTextCommand({
            pageIndex: index,
            x: input.x as number,
            y: input.y as number,
            text,
          });
          session.store.dispatch(insert);
          const runId = insert.insertedRunId;
          if (!runId) throw new PdfAgentFailure('unsupported', 'The text could not be added.');
          if (input.fontSize !== undefined)
            session.store.dispatch(
              new SetFontSizeCommand({
                pageIndex: index,
                runId,
                nextSize: input.fontSize as number,
              }),
            );
          if (input.color !== undefined)
            session.store.dispatch(
              new SetColourCommand({
                pageIndex: index,
                runId,
                nextFill: { ...hexColor(input.color as string), a: 255 },
              }),
            );
        }),
        'Added the text.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_image_insert',
      'Add an attached picture to the page content. A picture the user attached to this Send (png, jpg or webp) goes inside rect, kept to its proportions, as Insert image in edit mode does.',
      { attachment: schema.attachment, page: schema.page, rect: schema.rect },
    ),
    needs: ['modify'],
    effect: 'source-edit',
    attachments: true,
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      const rect = validRect(input.rect as Rect);
      const image = await attachedImage(context, input.attachment as number);
      const box = fitRect(rect, image.width, image.height);
      return edited(
        await editContent('editImage', context, (session) => {
          readPage(session.store, index);
          const insert = new InsertImageCommand({
            pageIndex: index,
            rgba: new Uint8ClampedArray(
              image.rgba.buffer,
              image.rgba.byteOffset,
              image.rgba.byteLength,
            ),
            pixelWidth: image.width,
            pixelHeight: image.height,
            x: box.left,
            y: box.bottom,
            width: box.right - box.left,
            height: box.top - box.bottom,
            ...(image.jpeg ? { jpegBytes: image.jpeg } : {}),
          });
          session.store.dispatch(insert);
          if (!insert.insertedImageId)
            throw new PdfAgentFailure('unsupported', 'The picture could not be added.');
        }),
        'Added the picture.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_image_replace',
      'Replace a page image with an attached picture. The image (imageIndex from pdf_images_list) gets the pixels of a picture the user attached to this Send, keeping its place and size, as Replace image in edit mode does.',
      {
        attachment: schema.attachment,
        page: schema.page,
        imageIndex: { type: 'integer', minimum: 0 },
      },
    ),
    needs: ['modify'],
    effect: 'source-edit',
    attachments: true,
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      const image = await attachedImage(context, input.attachment as number);
      return edited(
        await editContent('editImage', context, (session) => {
          readPage(session.store, index);
          const target = session.doc.page(index).images[input.imageIndex as number];
          if (!target || target.locked)
            throw new PdfAgentFailure('invalid', 'The image is missing or locked.');
          try {
            session.store.dispatch(
              new ReplaceImageCommand({
                pageIndex: index,
                imageId: target.id,
                image: { rgba: image.rgba, width: image.width, height: image.height },
                ...(image.jpeg ? { jpegBytes: image.jpeg } : {}),
                requireSuccess: true,
              }),
            );
          } catch {
            throw new PdfAgentFailure('unsupported', 'The image structure could not be replaced.');
          }
        }),
        'Replaced the image.',
      );
    },
  },
];
