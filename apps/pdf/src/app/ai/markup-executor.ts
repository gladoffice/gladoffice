// SPDX-License-Identifier: Apache-2.0
/** Review markup and drawn annotations through the annotation commands (docs/spec/pdf-agent.md). */
import { annotationActions } from '@/app/annotations/annotationActions';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import { ANNOT, LINE_ENDING, readAnnotations, type AnnotationSpec } from '@/engine/pdfium/annots';
import type { Rect } from '@/engine/pdfium/links';
import { searchPage, selectionRects } from '@/engine/pdfium/textsel';
import {
  edited,
  hexColor,
  opTool,
  pageIndex,
  pageIndices,
  schema,
  validRect,
  type PdfOpContext,
  type PdfOpDefinition,
} from './ops';
import { PdfAgentFailure } from './page-executor';

const MAX_MARKS = 200;
const MARKUP = {
  highlight: ANNOT.HIGHLIGHT,
  underline: ANNOT.UNDERLINE,
  strikeout: ANNOT.STRIKEOUT,
  squiggly: ANNOT.SQUIGGLY,
} as const;
type MarkupType = keyof typeof MARKUP;
const markupType = {
  type: 'string',
  enum: Object.keys(MARKUP),
  description: 'highlight, underline, strikeout or squiggly.',
};
const note = { ...schema.text(), description: 'Optional comment shown with the mark.' };
const point = {
  type: 'object',
  properties: {
    x: { type: 'number', minimum: -14400, maximum: 14400 },
    y: { type: 'number', minimum: -14400, maximum: 14400 },
  },
  required: ['x', 'y'],
  additionalProperties: false,
};

function doc() {
  const current = useDocumentStore.getState().doc;
  if (!current || current.isDisposed) throw new PdfAgentFailure('stale', 'The PDF is unavailable.');
  return current;
}

/** The text-markup spec the markup tools create from a native character range. */
function markupSpec(
  pageIndex: number,
  start: number,
  count: number,
  input: Record<string, unknown>,
): AnnotationSpec {
  const subtype = MARKUP[input.type as MarkupType];
  const style = useAnnotationStore.getState().style;
  const quads: Rect[] = selectionRects(doc(), pageIndex, start, count);
  if (!quads.length) throw new PdfAgentFailure('invalid', 'The text has no marked area.');
  return {
    subtype,
    quads,
    color: hexColor(
      (input.color as string | undefined) ??
        (subtype === ANNOT.HIGHLIGHT ? style.highlightColor : style.strokeColor),
    ),
    opacity: style.opacity,
    ...(input.note ? { contents: input.note as string } : {}),
  };
}

async function markText(input: Record<string, unknown>, context: PdfOpContext) {
  const indices = pageIndices(input.pages, context.pageCount);
  const options = { matchCase: input.matchCase === true, wholeWord: input.wholeWord === true };
  const hits = indices.flatMap((index) => searchPage(doc(), index, input.query as string, options));
  if (!hits.length) throw new PdfAgentFailure('invalid', 'The text was not found on those pages.');
  const chosen = input.occurrence === undefined ? hits : [hits[(input.occurrence as number) - 1]];
  if (!chosen[0])
    throw new PdfAgentFailure('invalid', `Only ${hits.length} occurrences were found.`);
  if (chosen.length > MAX_MARKS)
    throw new PdfAgentFailure(
      'invalid',
      `${chosen.length} occurrences were found; mark at most ${MAX_MARKS} at once or pass occurrence.`,
    );
  const items = chosen.map((hit) => ({
    pageIndex: hit!.pageIndex,
    spec: markupSpec(hit!.pageIndex, hit!.start, hit!.count, input),
  }));
  return edited(
    await annotationActions.createMany(items, context.guard),
    `Marked ${items.length} occurrence${items.length === 1 ? '' : 's'} (${input.type as string}).`,
  );
}

function style(input: Record<string, unknown>) {
  const current = useAnnotationStore.getState().style;
  return {
    color: hexColor((input.color as string | undefined) ?? current.strokeColor),
    interiorColor: input.fill ? hexColor(input.fill as string) : null,
    strokeWidth: (input.width as number | undefined) ?? current.strokeWidth,
    opacity: current.opacity,
    ...(input.note ? { contents: input.note as string } : {}),
  };
}

export const PDF_MARKUP_OPS: readonly PdfOpDefinition[] = [
  {
    tool: opTool(
      'pdf_markup_add',
      'Highlight, underline, strike out or squiggly-underline exact text found on explicit pages with the normal PDF search. Marks every match (at most 200) unless occurrence picks one match counted across the listed pages in page order. Creates review annotations; page text is unchanged.',
      {
        pages: schema.pages(),
        query: schema.text(512),
        type: markupType,
        matchCase: { type: 'boolean' },
        wholeWord: { type: 'boolean' },
        occurrence: { type: 'integer', minimum: 1, description: 'One-based match number.' },
        color: schema.color,
        note,
      },
      ['matchCase', 'wholeWord', 'occurrence', 'color', 'note'],
    ),
    needs: ['annotate'],
    effect: 'source-edit',
    execute: markText,
  },
  {
    tool: opTool(
      'pdf_markup_selection',
      'Highlight, underline, strike out or squiggly-underline exactly the text the user selected for this run. Page text is unchanged.',
      { type: markupType, color: schema.color, note },
      ['color', 'note'],
    ),
    needs: ['annotate'],
    effect: 'source-edit',
    selection: true,
    async execute(input, context) {
      const range = context.selection;
      if (!range) throw new PdfAgentFailure('invalid', 'No text selection was captured.');
      return edited(
        await annotationActions.createMany(
          [
            {
              pageIndex: range.pageIndex,
              spec: markupSpec(range.pageIndex, range.start, range.count, input),
            },
          ],
          context.guard,
        ),
        `Marked the selected text (${input.type as string}).`,
      );
    },
  },
  {
    tool: opTool(
      'pdf_shape_add',
      'Draw a rectangle or ellipse (rect) or a line or arrow (start to end) as a review annotation on a page, in native PDF points.',
      {
        page: schema.page,
        shape: { type: 'string', enum: ['rectangle', 'ellipse', 'line', 'arrow'] },
        rect: schema.rect,
        start: point,
        end: point,
        color: { ...schema.color, description: 'Stroke colour, #rrggbb.' },
        fill: { ...schema.color, description: 'Fill colour for a rectangle or ellipse.' },
        width: { type: 'number', minimum: 0, maximum: 72, description: 'Stroke width in points.' },
        note,
      },
      ['rect', 'start', 'end', 'color', 'fill', 'width', 'note'],
    ),
    needs: ['annotate'],
    effect: 'source-edit',
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      const line = input.shape === 'line' || input.shape === 'arrow';
      if (line ? !input.start || !input.end || input.rect : !input.rect || input.start || input.end)
        throw new PdfAgentFailure(
          'invalid',
          line
            ? 'A line or arrow takes start and end only.'
            : 'A rectangle or ellipse takes rect only.',
        );
      const base = style(input);
      const spec: AnnotationSpec = line
        ? {
            subtype: ANNOT.LINE,
            start: { ...(input.start as { x: number; y: number }) },
            end: { ...(input.end as { x: number; y: number }) },
            endings: input.shape === 'arrow' ? [LINE_ENDING.None, LINE_ENDING.ClosedArrow] : [0, 0],
            ...base,
            interiorColor: null,
          }
        : {
            subtype: input.shape === 'rectangle' ? ANNOT.SQUARE : ANNOT.CIRCLE,
            rect: validRect(input.rect as Rect),
            ...base,
          };
      return edited(
        await annotationActions.create(index, spec, false, context.guard),
        `Added the ${input.shape as string}.`,
      );
    },
  },
  {
    tool: opTool(
      'pdf_textbox_add',
      'Add a text box (FreeText annotation) with the given text in a rectangle of native PDF points. It sits on top of the page; use pdf_text_insert to add text to the page content itself.',
      {
        page: schema.page,
        rect: schema.rect,
        text: schema.text(),
        fontSize: { type: 'number', minimum: 4, maximum: 144 },
        textColor: schema.color,
      },
      ['fontSize', 'textColor'],
    ),
    needs: ['annotate'],
    effect: 'source-edit',
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      const current = useAnnotationStore.getState().style;
      return edited(
        await annotationActions.create(
          index,
          {
            subtype: ANNOT.FREETEXT,
            rect: validRect(input.rect as Rect),
            fontSize: (input.fontSize as number | undefined) ?? current.fontSize,
            textColor: hexColor((input.textColor as string | undefined) ?? current.textColor),
            interiorColor: null,
            strokeWidth: 0,
            opacity: current.opacity,
            contents: input.text as string,
          },
          false,
          context.guard,
        ),
        'Added the text box.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_stamp_add',
      'Add a text stamp (for example APPROVED or DRAFT) in a rectangle of native PDF points.',
      { page: schema.page, rect: schema.rect, text: schema.text(64), color: schema.color },
      ['color'],
    ),
    needs: ['annotate'],
    effect: 'source-edit',
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      return edited(
        await annotationActions.create(
          index,
          {
            subtype: ANNOT.STAMP,
            rect: validRect(input.rect as Rect),
            text: input.text as string,
            stampColor: hexColor((input.color as string | undefined) ?? '#c41e1e'),
          },
          false,
          context.guard,
        ),
        'Added the stamp.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_annotation_remove',
      'Delete one named, unlocked annotation (a note, mark, shape, text box or stamp) on a page. Names come from pdf_notes_list.',
      { page: schema.page, name: schema.text(512) },
    ),
    needs: ['annotate'],
    effect: 'source-edit',
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      const matches = readAnnotations(doc(), index).filter((item) => item.name === input.name);
      if (
        matches.length !== 1 ||
        matches[0]!.flags & (64 | 128) ||
        [ANNOT.WIDGET, ANNOT.LINK, ANNOT.POPUP, ANNOT.REDACT].includes(
          matches[0]!.subtype as 2 | 16 | 20 | 28,
        )
      )
        throw new PdfAgentFailure('invalid', 'The annotation is missing, ambiguous or locked.');
      return edited(
        await annotationActions.remove(index, matches[0]!.index, context.guard),
        'Removed the annotation.',
      );
    },
  },
];
