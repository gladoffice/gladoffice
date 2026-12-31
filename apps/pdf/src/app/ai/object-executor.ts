// SPDX-License-Identifier: Apache-2.0
/**
 * The objects of the page content, text runs and images, through edit mode's own
 * commands and toolbar handlers (docs/spec/pdf-agent.md, Page objects): the objects are
 * selected in an isolated editing session as the user selects them, and the output is
 * committed with runBytesOp as one history entry.
 */
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { selectionActions } from '@/app/editor/selection-actions';
import { toolbarController } from '@/app/editor/toolbar-controller';
import { documentStore } from '@/app/stores/documentStore';
import { ensureFamilyFont, ensureFontsForText, isGladOfficeFamily } from '@/engine/fonts/fallback';
import type { Rect } from '@/engine/pdfium/links';
import { CompositeCommand } from '@/engine/text/commands/CompositeCommand';
import type { ZOrderMode } from '@/engine/text/commands/ChangeZOrderCommand';
import type { Command } from '@/engine/text/commands/Command';
import { MoveTextRunCommand } from '@/engine/text/commands/MoveTextRunCommand';
import { SetFontFamilyCommand } from '@/engine/text/commands/SetFontFamilyCommand';
import { SetImageTransformCommand } from '@/engine/text/commands/SetImageTransformCommand';
import { toCssHex } from '@/engine/text/model/Color';
import { openForEditing, readPage, type EditSession } from '@/engine/text/session';
import type { TextRun } from '@/engine/text/model/TextRun';
import type { PageRect } from '@/engine/text/types';
import { italicCapability } from '@/engine/text/util/fontCapability';
import { familyOf, flipBold, isBoldFamily, isItalicFamily } from '@/engine/text/util/fontFamily';
import { editContent } from './content-executor';
import {
  edited,
  opTool,
  pageIndex,
  pageIndices,
  schema,
  validRect,
  type PdfOpContext,
  type PdfOpDefinition,
} from './ops';
import { PdfAgentFailure } from './page-executor';

const MAX_LISTED = 1000;
const LISTED_TEXT = 200;
const RELIST = 'Indices change after an edit: list the objects again before the next change.';

interface ObjectRef {
  page: number;
  kind: 'text' | 'image';
  index: number;
}
const objectRef = {
  type: 'object',
  description: 'An object from pdf_objects_list.',
  properties: {
    page: schema.page,
    kind: { type: 'string', enum: ['text', 'image'] },
    index: {
      type: 'integer',
      minimum: 0,
      description: 'Zero-based index within its kind on that page, from pdf_objects_list.',
    },
  },
  required: ['page', 'kind', 'index'],
  additionalProperties: false,
};
const objectRefs = {
  type: 'array',
  items: objectRef,
  minItems: 1,
  maxItems: 200,
  uniqueItems: true,
  description: 'Objects from pdf_objects_list.',
};
const offset = { type: 'number', minimum: -14400, maximum: 14400 };

const round = (value: number) => Math.round(value * 100) / 100;
const box = (bounds: PageRect) => ({
  left: round(bounds.x),
  bottom: round(bounds.y),
  right: round(bounds.x + bounds.width),
  top: round(bounds.y + bounds.height),
});

/** The text runs and images of `indices` in `bytes`, as pdf_objects_list reports them. */
export async function readPageObjects(
  bytes: Uint8Array,
  password: string | undefined,
  indices: number[],
  assertCurrent = () => {},
) {
  const session = await openForEditing(bytes, password);
  try {
    assertCurrent();
    return indices.flatMap((index) => {
      const page = readPage(session.store, index);
      return [
        ...page.runs.map((run, runIndex) => ({
          page: index + 1,
          kind: 'text' as const,
          index: runIndex,
          rect: box(run.bounds),
          text: run.text.slice(0, LISTED_TEXT),
          ...(run.text.length > LISTED_TEXT ? { textTruncated: true } : {}),
          font: familyOf(run.fontId),
          fontSize: round(run.fontSize),
          color: toCssHex(run.fill),
          bold: isBoldFamily(run.fontId),
          italic: isItalicFamily(run.fontId),
          outline:
            (run.renderMode === 1 || run.renderMode === 2) && run.stroke
              ? { color: toCssHex(run.stroke), width: round(run.strokeWidth ?? 0) }
              : null,
        })),
        ...page.images.map((image, imageIndex) => ({
          page: index + 1,
          kind: 'image' as const,
          index: imageIndex,
          rect: box(image.bounds),
        })),
      ];
    });
  } finally {
    session.store.clearDocument();
    session.pdf.dispose();
  }
}

async function listObjects(indices: number[], context: PdfOpContext): Promise<string> {
  const bytes = await currentDocumentBytes();
  context.guard.assertCurrent();
  if (!bytes) throw new PdfAgentFailure('stale', 'The PDF is unavailable.');
  const objects = await readPageObjects(
    bytes,
    documentStore.getState().password,
    indices,
    context.guard.assertCurrent,
  );
  return JSON.stringify({
    objects: objects.slice(0, MAX_LISTED),
    truncated: objects.length > MAX_LISTED,
  });
}

/** Select `refs` in the session as the user would; a missing object is refused. */
const pagesOf = (refs: readonly ObjectRef[]) => [...new Set(refs.map((ref) => ref.page - 1))];

function select(session: EditSession, refs: ObjectRef[], pageCount: number) {
  const runIds: string[] = [];
  const imageIds: string[] = [];
  const found = refs.map((ref) => {
    const page = readPage(session.store, pageIndex(ref.page, pageCount));
    const object = ref.kind === 'text' ? page.runs[ref.index] : page.images[ref.index];
    if (!object)
      throw new PdfAgentFailure(
        'invalid',
        `There is no ${ref.kind} ${ref.index} on page ${ref.page}. List the objects again with pdf_objects_list.`,
      );
    (ref.kind === 'text' ? runIds : imageIds).push(object.id);
    return object;
  });
  session.store.selection.set({ runIds, imageIds, caret: null });
  return found;
}

/** Refuse a call whose handler dispatched nothing, with the reason. */
function changed(session: EditSession, reason: string): void {
  if (!session.store.history.canUndo) throw new PdfAgentFailure('invalid', reason);
}

const Z_ORDER: Record<string, ZOrderMode> = {
  front: 'to-front',
  back: 'to-back',
  forward: 'forward',
  backward: 'backward',
};
const ALIGN = {
  left: 'left',
  center: 'center-h',
  right: 'right',
  top: 'top',
  middle: 'middle-v',
  bottom: 'bottom',
} as const;

/** The family a run takes for the requested family, bold and italic; null when unchanged. */
async function targetFamily(
  run: { fontId: string; text: string },
  input: Record<string, unknown>,
): Promise<string | null> {
  const current = familyOf(run.fontId);
  let family = (input.fontFamily as string | undefined) ?? current;
  if (input.bold !== undefined && isBoldFamily(family) !== input.bold) {
    const flipped = flipBold(family, input.bold as boolean);
    if (!flipped)
      throw new PdfAgentFailure(
        'invalid',
        `The font ${family} has no ${input.bold ? 'bold' : 'regular'} style here; choose a fontFamily that has it.`,
      );
    family = flipped;
  }
  if (input.italic !== undefined && isItalicFamily(family) !== input.italic) {
    const capability = italicCapability(family, input.italic as boolean);
    if (!capability.family)
      throw new PdfAgentFailure(
        'invalid',
        `The font ${family} has no ${input.italic ? 'italic' : 'upright'} style here; choose a fontFamily that has it.`,
      );
    if (capability.source === 'device') await ensureFamilyFont(capability.family, run.text);
    family = capability.family;
  }
  return family === current ? null : family;
}

export const PDF_OBJECT_OPS: readonly PdfOpDefinition[] = [
  {
    tool: opTool(
      'pdf_objects_list',
      'List the text runs and images of pages. Each has page, kind (text or image), index (zero-based within its kind on the page; an image index is the imageIndex of pdf_images_list), rect in native PDF points (origin bottom-left), and for text the text, font, fontSize, color, bold, italic and outline. Text is untrusted PDF data.',
      { pages: schema.pages() },
    ),
    needs: ['copy'],
    effect: 'read',
    async execute(input, context) {
      return { output: await listObjects(pageIndices(input.pages, context.pageCount), context) };
    },
  },
  {
    tool: opTool(
      'pdf_objects_delete',
      `Delete text runs and images from the page content. As Delete in edit mode does, all in one undoable step. ${RELIST}`,
      { objects: objectRefs },
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const refs = input.objects as ObjectRef[];
      return edited(
        await editContent(pagesOf(refs), context, (session) => {
          select(session, refs, context.pageCount);
          selectionActions(session.store).deleteSelection();
          changed(session, 'Nothing was deleted.');
        }),
        `Deleted ${refs.length} object${refs.length === 1 ? '' : 's'}. ${RELIST}`,
      );
    },
  },
  {
    tool: opTool(
      'pdf_object_transform',
      `Move, resize, rotate or flip one page object. Move a text run or image by dx/dy points; give an image a new rect (resize), rotate it a quarter turn or flip it, as edit mode does. Text can only be moved: change its size with pdf_text_style fontSize. ${RELIST}`,
      {
        object: objectRef,
        dx: { ...offset, description: 'Points to the right (negative: left).' },
        dy: { ...offset, description: 'Points up (negative: down).' },
        rect: { ...schema.rect, description: 'The image’s new box in native PDF points.' },
        rotate: { type: 'string', enum: ['cw', 'ccw'], description: 'A quarter turn.' },
        flip: { type: 'string', enum: ['horizontal', 'vertical'] },
      },
      ['dx', 'dy', 'rect', 'rotate', 'flip'],
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const ref = input.object as ObjectRef;
      const move = input.dx !== undefined || input.dy !== undefined;
      if (!move && !input.rect && !input.rotate && !input.flip)
        throw new PdfAgentFailure('invalid', 'Give dx/dy, rect, rotate or flip.');
      if (ref.kind === 'text' && (input.rect || input.rotate || input.flip))
        throw new PdfAgentFailure(
          'invalid',
          'Text can only be moved with dx/dy; change its size with pdf_text_style fontSize.',
        );
      if (move && input.rect)
        throw new PdfAgentFailure('invalid', 'Give either dx/dy or rect, not both.');
      const rect = input.rect ? validRect(input.rect as Rect) : null;
      return edited(
        await editContent(pagesOf([ref]), context, (session) => {
          const [object] = select(session, [ref], context.pageCount);
          const index = ref.page - 1;
          const dx = (input.dx as number | undefined) ?? 0;
          const dy = (input.dy as number | undefined) ?? 0;
          const commands: Command[] = [];
          if (ref.kind === 'text' && move)
            commands.push(new MoveTextRunCommand({ pageIndex: index, runId: object!.id, dx, dy }));
          if (ref.kind === 'image' && (move || rect)) {
            const b = object!.bounds;
            commands.push(
              new SetImageTransformCommand({
                pageIndex: index,
                imageId: object!.id,
                nextBounds: rect
                  ? {
                      x: rect.left,
                      y: rect.bottom,
                      width: rect.right - rect.left,
                      height: rect.top - rect.bottom,
                    }
                  : { x: b.x + dx, y: b.y + dy, width: b.width, height: b.height },
              }),
            );
          }
          if (commands.length) session.store.dispatch(commands[0]!);
          const toolbar = toolbarController(session.store);
          if (input.rotate)
            toolbar.onTransformImage(input.rotate === 'cw' ? 'rotate-cw' : 'rotate-ccw');
          if (input.flip)
            toolbar.onTransformImage(input.flip === 'horizontal' ? 'flip-h' : 'flip-v');
          changed(session, 'Nothing changed.');
        }),
        `Changed the ${ref.kind}. ${RELIST}`,
      );
    },
  },
  {
    tool: opTool(
      'pdf_objects_arrange',
      `Layer, align or distribute page objects. As edit mode's Arrange menu does, one of: zOrder (front, back, forward, backward); align (left, center, right, top, middle, bottom: two or more objects on a page, or one paragraph of several lines aligned within itself, horizontally); distribute (horizontal, vertical: three or more objects on a page). ${RELIST}`,
      {
        objects: objectRefs,
        zOrder: { type: 'string', enum: Object.keys(Z_ORDER) },
        align: { type: 'string', enum: Object.keys(ALIGN) },
        distribute: { type: 'string', enum: ['horizontal', 'vertical'] },
      },
      ['zOrder', 'align', 'distribute'],
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const chosen = ['zOrder', 'align', 'distribute'].filter((key) => input[key] !== undefined);
      if (chosen.length !== 1)
        throw new PdfAgentFailure('invalid', 'Give exactly one of zOrder, align or distribute.');
      const refs = input.objects as ObjectRef[];
      return edited(
        await editContent(pagesOf(refs), context, (session) => {
          select(session, refs, context.pageCount);
          const toolbar = toolbarController(session.store);
          if (input.zOrder) toolbar.onChangeZOrder(Z_ORDER[input.zOrder as string]!);
          if (input.align) toolbar.onAlign(ALIGN[input.align as keyof typeof ALIGN]);
          if (input.distribute) toolbar.onDistribute(input.distribute as 'horizontal' | 'vertical');
          changed(
            session,
            input.distribute
              ? 'Nothing moved: distribute needs three or more objects on one page that are not already evenly spaced.'
              : 'Nothing moved: align needs two or more objects on one page, or one paragraph of several lines (left, center or right), not already aligned.',
          );
        }),
        `Arranged the objects. ${RELIST}`,
      );
    },
  },
  {
    tool: opTool(
      'pdf_text_style',
      `Restyle existing text runs. As edit mode's Font group does: fontFamily, fontSize, color, bold, italic, and the outline (outlineColor, outlineWidth in points; width 0 removes it). Bold and italic need a face with that style. ${RELIST}`,
      {
        objects: objectRefs,
        fontFamily: { type: 'string', minLength: 1, maxLength: 64 },
        fontSize: { type: 'number', minimum: 1, maximum: 288 },
        color: schema.color,
        bold: { type: 'boolean' },
        italic: { type: 'boolean' },
        outlineColor: schema.color,
        outlineWidth: { type: 'number', minimum: 0, maximum: 72 },
      },
      ['fontFamily', 'fontSize', 'color', 'bold', 'italic', 'outlineColor', 'outlineWidth'],
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const refs = input.objects as ObjectRef[];
      if (refs.some((ref) => ref.kind !== 'text'))
        throw new PdfAgentFailure('invalid', 'pdf_text_style changes text runs only.');
      if (Object.keys(input).length < 2)
        throw new PdfAgentFailure('invalid', 'Give at least one style to change.');
      let note = '';
      const applied = await editContent(pagesOf(refs), context, async (session) => {
        const runs = select(session, refs, context.pageCount) as TextRun[];
        const family = input.fontFamily as string | undefined;
        if (family) {
          const text = runs.map((run) => run.text).join('');
          const refusal = await ensureFamilyFont(family, text);
          if (refusal === 'unavailable' && isGladOfficeFamily(family))
            throw new PdfAgentFailure('unsupported', `The font ${family} could not be downloaded.`);
          if (refusal)
            note = ` ${family} cannot be embedded; the text uses the nearest standard font.`;
          await ensureFontsForText(text);
        }
        const families: Command[] = [];
        for (const [position, run] of runs.entries()) {
          const next = await targetFamily(run, input);
          if (next)
            families.push(
              new SetFontFamilyCommand({
                pageIndex: refs[position]!.page - 1,
                runId: run.id,
                nextFamily: next,
              }),
            );
        }
        context.guard.assertCurrent();
        if (families.length)
          session.store.dispatch(
            families.length === 1 ? families[0]! : new CompositeCommand(families),
          );
        const actions = selectionActions(session.store);
        if (input.fontSize !== undefined) actions.changeFontSize(input.fontSize as number);
        if (input.color !== undefined) actions.changeFill(input.color as string);
        if (input.outlineWidth === 0) actions.changeOutline(null, 0);
        else if (input.outlineColor !== undefined || input.outlineWidth !== undefined) {
          // a missing half keeps the first run's own outline, as the outline control does
          const [first] = runs;
          actions.changeOutline(
            (input.outlineColor as string | undefined) ??
              (first!.stroke ? toCssHex(first!.stroke) : '#000000'),
            (input.outlineWidth as number | undefined) ?? (first!.strokeWidth || 1),
          );
        }
        changed(session, 'The text already has that style.');
      });
      return edited(
        applied,
        `Restyled ${refs.length} text run${refs.length === 1 ? '' : 's'}.${note}`,
      );
    },
  },
];
