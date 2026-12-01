// SPDX-License-Identifier: Apache-2.0
/** Review markup and drawn annotations through the annotation commands (docs/spec/pdf-agent.md). */
import { annotationActions } from '@/app/annotations/annotationActions';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { annotationStore } from '@/app/stores/annotationStore';
import { documentStore } from '@/app/stores/documentStore';
import {
  ANNOT,
  LINE_ENDING,
  readAnnotations,
  type AnnotationPatch,
  type AnnotationSpec,
} from '@/engine/pdfium/annots';
import { addLink, type Rect } from '@/engine/pdfium/links';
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
  const current = documentStore.getState().doc;
  if (!current || current.isDisposed) throw new PdfAgentFailure('stale', 'The PDF is unavailable.');
  return current;
}

/** The one named, unlocked annotation on a page that is not a widget, link, popup or redaction mark. */
function editable(index: number, name: unknown) {
  const matches = readAnnotations(doc(), index).filter((item) => item.name === name);
  if (
    matches.length !== 1 ||
    matches[0]!.flags & (64 | 128) ||
    [ANNOT.WIDGET, ANNOT.LINK, ANNOT.POPUP, ANNOT.REDACT].includes(
      matches[0]!.subtype as 2 | 16 | 20 | 28,
    )
  )
    throw new PdfAgentFailure('invalid', 'The annotation is missing, ambiguous or locked.');
  return matches[0]!;
}

/** The annotation kinds the properties panel offers each property for; null: every kind. */
const FILLED = [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.POLYGON, ANNOT.FREETEXT, ANNOT.LINE];
const PROPERTY_KINDS: Record<string, number[] | null> = {
  color: Object.values(ANNOT).filter((kind) => kind !== ANNOT.TEXT && kind !== ANNOT.STAMP),
  fill: FILLED,
  clearFill: FILLED,
  width: [
    ANNOT.SQUARE,
    ANNOT.CIRCLE,
    ANNOT.LINE,
    ANNOT.POLYGON,
    ANNOT.POLYLINE,
    ANNOT.INK,
    ANNOT.FREETEXT,
  ],
  opacity: null,
  fontSize: [ANNOT.FREETEXT],
};

/** The text-markup spec the markup tools create from a native character range. */
function markupSpec(
  pageIndex: number,
  start: number,
  count: number,
  input: Record<string, unknown>,
): AnnotationSpec {
  const subtype = MARKUP[input.type as MarkupType];
  const style = annotationStore.getState().style;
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
  const current = annotationStore.getState().style;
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
      'Draw a rectangle, ellipse, line or arrow annotation on a page. A rectangle or ellipse takes rect, a line or arrow start and end, in native PDF points.',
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
      const current = annotationStore.getState().style;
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
      return edited(
        await annotationActions.remove(index, editable(index, input.name).index, context.guard),
        'Removed the annotation.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_annotation_update',
      'Change an annotation. One named, unlocked annotation, as its properties panel does: stroke color (not notes or stamps), fill or clearFill (rectangles, ellipses, polygons, lines, text boxes), width in points (rectangles, ellipses, lines, polygons, polylines, ink, text boxes), opacity in percent, fontSize (text boxes). Names come from pdf_notes_list.',
      {
        page: schema.page,
        name: schema.text(512),
        color: { ...schema.color, description: 'Stroke colour, #rrggbb.' },
        fill: { ...schema.color, description: 'Fill colour, #rrggbb.' },
        clearFill: { type: 'boolean', description: 'true removes the fill.' },
        width: { type: 'number', minimum: 0, maximum: 40 },
        opacity: { type: 'number', minimum: 5, maximum: 100 },
        fontSize: { type: 'number', minimum: 4, maximum: 120 },
      },
      ['color', 'fill', 'clearFill', 'width', 'opacity', 'fontSize'],
    ),
    needs: ['annotate'],
    effect: 'source-edit',
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      const target = editable(index, input.name);
      const patch: AnnotationPatch = {};
      for (const [key, kinds] of Object.entries(PROPERTY_KINDS)) {
        if (input[key] === undefined) continue;
        if (kinds && !kinds.includes(target.subtype))
          throw new PdfAgentFailure('invalid', `This kind of annotation has no ${key}.`);
      }
      if (input.fill !== undefined && input.clearFill)
        throw new PdfAgentFailure('invalid', 'Give fill or clearFill, not both.');
      if (input.color !== undefined) patch.color = hexColor(input.color as string);
      if (input.fill !== undefined) patch.interiorColor = hexColor(input.fill as string);
      if (input.clearFill) patch.interiorColor = null;
      if (input.width !== undefined) patch.strokeWidth = input.width as number;
      if (input.opacity !== undefined) patch.opacity = (input.opacity as number) / 100;
      if (input.fontSize !== undefined) patch.fontSize = input.fontSize as number;
      if (!Object.keys(patch).length)
        throw new PdfAgentFailure('invalid', 'Give at least one property to change.');
      return edited(
        await annotationActions.update(index, target.index, patch, context.guard),
        'Changed the annotation.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_link_add',
      'Add a web or page link over a rectangle of a page. As the Links tool does, in native PDF points: to a web address (url: http, https or mailto) or to a one-based targetPage of this PDF. Give exactly one of url and targetPage.',
      {
        page: schema.page,
        rect: schema.rect,
        url: { type: 'string', minLength: 1, maxLength: 2048 },
        targetPage: { ...schema.page, description: 'One-based page the link goes to.' },
      },
      ['url', 'targetPage'],
    ),
    needs: ['annotate'],
    effect: 'source-edit',
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      const rect = validRect(input.rect as Rect);
      if ((input.url === undefined) === (input.targetPage === undefined))
        throw new PdfAgentFailure('invalid', 'Give exactly one of url and targetPage.');
      const url = (input.url as string | undefined)?.trim();
      if (url !== undefined && !/^(https?:\/\/\S+|mailto:\S+)$/i.test(url))
        throw new PdfAgentFailure(
          'invalid',
          'A link address must start with http, https or mailto.',
        );
      const target = url
        ? { uri: url }
        : { pageIndex: pageIndex(input.targetPage, context.pageCount) };
      return edited(
        await runDocumentOp('link', (pdf) => void addLink(pdf, index, rect, target), context.guard),
        'Added the link.',
      );
    },
  },
];
