// SPDX-License-Identifier: Apache-2.0
/**
 * The annotation ops of the PDF agent without the editor's stores (docs/spec/pdf-agent.md,
 * Command line and MCP): review markup, shapes, text boxes, stamps, notes, replies, links
 * and visual signatures. Each op checks its input against the document and returns the
 * edit; the app runs it through the annotation commands (markup-executor.ts), the command
 * line on its own document (`applyAnnotationEdit`).
 */
import {
  ANNOT,
  LINE_ENDING,
  addReply,
  createAnnotation,
  deleteAnnotation,
  readAnnotations,
  updateAnnotation,
  type AnnotationPatch,
  type AnnotationSpec,
} from '../../engine/pdfium/annots';
import type { PdfDocument } from '../../engine/pdfium/document';
import { FIELD, readFields } from '../../engine/pdfium/forms';
import { addLink, type Rect } from '../../engine/pdfium/links';
import type { ImageSource } from '../../engine/pdfium/objects';
import { searchPage, selectionRects } from '../../engine/pdfium/textsel';
import { captureSignatureField, placeVisualSignature } from '../../engine/pdfium/visual-signatures';
import type { AnnotStyle } from '../annotations/annotation-style';
import { userPermissions } from '../../engine/pdfium/security';
import { PdfAgentFailure } from './agent-failure';
import { fitRect } from './picture-checks';
import {
  hexColor,
  opTool,
  pageIndex,
  pageIndices,
  schema,
  validRect,
  type PdfOpTarget,
  type SharedPdfOp,
} from './ops';

export type AnnotationEdit =
  | { kind: 'create'; items: { pageIndex: number; spec: AnnotationSpec }[] }
  | { kind: 'update'; pageIndex: number; index: number; patch: AnnotationPatch }
  | { kind: 'remove'; pageIndex: number; index: number }
  | { kind: 'reply'; pageIndex: number; index: number; contents: string }
  | { kind: 'link'; pageIndex: number; rect: Rect; target: Parameters<typeof addLink>[3] }
  | { kind: 'signatureField'; pageIndex: number; fieldIndex: number; image: ImageSource };

type AnnotationOp = SharedPdfOp<AnnotationEdit>;

const MAX_MARKS = 200;
const MARKUP = {
  highlight: ANNOT.HIGHLIGHT,
  underline: ANNOT.UNDERLINE,
  strikeout: ANNOT.STRIKEOUT,
  squiggly: ANNOT.SQUIGGLY,
} as const;
type MarkupType = keyof typeof MARKUP;
export const markupType = {
  type: 'string',
  enum: Object.keys(MARKUP),
  description: 'highlight, underline, strikeout or squiggly.',
};
export const markupNote = {
  ...schema.text(),
  description: 'Optional comment shown with the mark.',
};
const point = {
  type: 'object',
  properties: {
    x: { type: 'number', minimum: -14400, maximum: 14400, description: 'PDF points' },
    y: { type: 'number', minimum: -14400, maximum: 14400, description: 'PDF points' },
  },
  required: ['x', 'y'],
  additionalProperties: false,
};
const noteSide = { type: 'number', description: 'PDF points, -14400 to 14400' };
const noteRect = {
  type: 'object',
  properties: {
    left: noteSide,
    bottom: noteSide,
    right: noteSide,
    top: noteSide,
  },
  required: ['left', 'bottom', 'right', 'top'],
  additionalProperties: false,
};
const noteName = { type: 'string', minLength: 1, maxLength: 512 };
const contents = { type: 'string', minLength: 1, maxLength: 4096 };

const create = (pageIndex: number, spec: AnnotationSpec): AnnotationEdit => ({
  kind: 'create',
  items: [{ pageIndex, spec }],
});

/** The one named, unlocked annotation on a page that is not a widget, link, popup or redaction mark. */
function editable(doc: PdfDocument, index: number, name: unknown) {
  const matches = readAnnotations(doc, index).filter((item) => item.name === name);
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
  // the kinds the page lets the user drag, and those with resize handles (AnnotLayer.svelte)
  translate: [
    ANNOT.SQUARE,
    ANNOT.CIRCLE,
    ANNOT.FREETEXT,
    ANNOT.STAMP,
    ANNOT.TEXT,
    ANNOT.INK,
    ANNOT.LINE,
    ANNOT.POLYGON,
    ANNOT.POLYLINE,
  ],
  rect: [ANNOT.SQUARE, ANNOT.CIRCLE, ANNOT.FREETEXT, ANNOT.STAMP],
  contents: null,
};

/** The text-markup spec the markup tools create from a native character range. */
export function markupSpec(
  doc: PdfDocument,
  style: AnnotStyle,
  pageIndex: number,
  range: { start: number; count: number },
  input: Record<string, unknown>,
): AnnotationSpec {
  const subtype = MARKUP[input.type as MarkupType];
  const quads: Rect[] = selectionRects(doc, pageIndex, range.start, range.count);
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

/** The geometry fields each pdf_shape_add shape takes, in schema order. */
const SHAPE_FIELDS: Record<string, string[]> = {
  rectangle: ['rect'],
  ellipse: ['rect'],
  line: ['start', 'end'],
  arrow: ['start', 'end'],
  polygon: ['points'],
  polyline: ['points'],
};

function shapeStyle(input: Record<string, unknown>, style: AnnotStyle) {
  return {
    color: hexColor((input.color as string | undefined) ?? style.strokeColor),
    interiorColor: input.fill ? hexColor(input.fill as string) : null,
    strokeWidth: (input.width as number | undefined) ?? style.strokeWidth,
    opacity: style.opacity,
    ...(input.note ? { contents: input.note as string } : {}),
  };
}

function markText(input: Record<string, unknown>, { doc, pageCount, style }: PdfOpTarget) {
  const indices = pageIndices(input.pages, pageCount);
  const options = { matchCase: input.matchCase === true, wholeWord: input.wholeWord === true };
  const hits = indices.flatMap((index) => searchPage(doc, index, input.query as string, options));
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
    spec: markupSpec(doc, style, hit!.pageIndex, hit!, input),
  }));
  return {
    edit: { kind: 'create', items } as const,
    done: `Marked ${items.length} occurrence${items.length === 1 ? '' : 's'} (${input.type as string}).`,
  };
}

export const PDF_ANNOTATION_OPS: readonly AnnotationOp[] = [
  {
    tool: opTool(
      'pdf_markup_add',
      'Mark up exact text found on explicit pages by the normal PDF search. Marks every match (at most 200) unless occurrence picks one match counted across the listed pages in page order. Creates review annotations; page text is unchanged.',
      {
        pages: schema.pages(),
        query: schema.text(512),
        type: markupType,
        matchCase: { type: 'boolean' },
        wholeWord: { type: 'boolean' },
        occurrence: { type: 'integer', minimum: 1, description: '1-based match number.' },
        color: schema.color,
        note: markupNote,
      },
      ['matchCase', 'wholeWord', 'occurrence', 'color', 'note'],
    ),
    needs: ['annotate'],
    prepare: markText,
  },
  {
    tool: opTool(
      'pdf_shape_add',
      'Draw a shape annotation on a page. A rectangle or ellipse takes rect, a line or arrow start and end, a polygon (at least 3) or polyline (at least 2) points, in native PDF points.',
      {
        page: schema.page,
        shape: {
          type: 'string',
          enum: ['rectangle', 'ellipse', 'line', 'arrow', 'polygon', 'polyline'],
        },
        rect: schema.rect,
        start: point,
        end: point,
        points: { type: 'array', items: point, minItems: 2, maxItems: 500 },
        color: { ...schema.color, description: 'Stroke colour, #rrggbb.' },
        fill: {
          ...schema.color,
          description: 'Fill colour for a rectangle, ellipse or polygon.',
        },
        width: { type: 'number', minimum: 0, maximum: 72, description: 'Stroke width in points.' },
        note: markupNote,
      },
      ['rect', 'start', 'end', 'points', 'color', 'fill', 'width', 'note'],
    ),
    needs: ['annotate'],
    prepare(input, { pageCount, style }) {
      const index = pageIndex(input.page, pageCount);
      const kind = input.shape as string;
      const fields = SHAPE_FIELDS[kind]!;
      const given = ['rect', 'start', 'end', 'points'].filter((key) => input[key] !== undefined);
      if (given.join() !== fields.join())
        throw new PdfAgentFailure('invalid', `A ${kind} takes ${fields.join(' and ')} only.`);
      const base = shapeStyle(input, style);
      if (kind === 'polygon' || kind === 'polyline') {
        const vertices = (input.points as { x: number; y: number }[]).map((p) => ({ ...p }));
        if (kind === 'polygon' && vertices.length < 3)
          throw new PdfAgentFailure('invalid', 'A polygon takes at least 3 points.');
        const spec: AnnotationSpec = {
          subtype: kind === 'polygon' ? ANNOT.POLYGON : ANNOT.POLYLINE,
          vertices,
          ...base,
          ...(kind === 'polyline' ? { interiorColor: null } : {}),
        };
        return { edit: create(index, spec), done: `Added the ${kind}.` };
      }
      const line = kind === 'line' || kind === 'arrow';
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
      return { edit: create(index, spec), done: `Added the ${input.shape as string}.` };
    },
  },
  {
    tool: opTool(
      'pdf_textbox_add',
      'Add a text box (FreeText annotation). It holds the given text in a rectangle of native PDF points. pointTo makes it a callout whose line points from the box to that point, as the Callout tool draws. It sits on top of the page; use pdf_text_insert to add text to the page content itself.',
      {
        page: schema.page,
        rect: schema.rect,
        text: schema.text(),
        fontSize: { type: 'number', minimum: 4, maximum: 144, description: 'points' },
        textColor: schema.color,
        pointTo: point,
      },
      ['fontSize', 'textColor', 'pointTo'],
    ),
    needs: ['annotate'],
    prepare(input, { pageCount, style }) {
      const index = pageIndex(input.page, pageCount);
      const rect = validRect(input.rect as Rect);
      const to = input.pointTo as { x: number; y: number } | undefined;
      const x = (rect.left + rect.right) / 2;
      const y = (rect.bottom + rect.top) / 2;
      const sides = [
        { x: rect.left, y },
        { x: rect.right, y },
        { x, y: rect.bottom },
        { x, y: rect.top },
      ];
      const callout = to
        ? {
            // a straight line from the point to the middle of the box's nearest side
            callout: [
              { x: to.x, y: to.y },
              sides.reduce((a, b) =>
                Math.hypot(b.x - to.x, b.y - to.y) < Math.hypot(a.x - to.x, a.y - to.y) ? b : a,
              ),
            ],
            // no fill and no stroke colour: a clear box whose border and line take the text colour
            strokeWidth: Math.max(1, style.strokeWidth),
          }
        : { strokeWidth: 0 };
      return {
        edit: create(index, {
          subtype: ANNOT.FREETEXT,
          rect,
          fontSize: (input.fontSize as number | undefined) ?? style.fontSize,
          textColor: hexColor((input.textColor as string | undefined) ?? style.textColor),
          interiorColor: null,
          opacity: style.opacity,
          contents: input.text as string,
          ...callout,
        }),
        done: input.pointTo ? 'Added the callout.' : 'Added the text box.',
      };
    },
  },
  {
    tool: opTool(
      'pdf_stamp_add',
      'Add a text stamp such as APPROVED. It goes in a rectangle of native PDF points.',
      { page: schema.page, rect: schema.rect, text: schema.text(64), color: schema.color },
      ['color'],
    ),
    needs: ['annotate'],
    prepare(input, { pageCount }) {
      const index = pageIndex(input.page, pageCount);
      return {
        edit: create(index, {
          subtype: ANNOT.STAMP,
          rect: validRect(input.rect as Rect),
          text: input.text as string,
          stampColor: hexColor((input.color as string | undefined) ?? '#c41e1e'),
        }),
        done: 'Added the stamp.',
      };
    },
  },
  {
    tool: opTool(
      'pdf_notes_add',
      'Add an undoable review note on a one-based page. The rectangle uses native PDF points. Never applies redaction or changes page text.',
      { page: schema.page, rect: noteRect, contents },
    ),
    needs: ['annotate'],
    prepare(input, { pageCount }) {
      const index = pageIndex(input.page, pageCount);
      const rect = input.rect as Rect;
      if (Object.values(rect).some((value) => Math.abs(value) > 14400))
        throw new PdfAgentFailure('invalid', 'Supply a valid PDF note rectangle');
      return {
        edit: create(index, {
          subtype: ANNOT.TEXT,
          contents: input.contents as string,
          rect: validRect(rect),
        }),
        done: 'Added the note.',
      };
    },
  },
  {
    tool: opTool(
      'pdf_notes_reply',
      'Reply to an existing named, unlocked annotation on a one-based page. Refuses ambiguous or unnamed targets.',
      { page: schema.page, name: noteName, contents },
    ),
    needs: ['annotate'],
    prepare(input, { doc, pageCount }) {
      const index = pageIndex(input.page, pageCount);
      const matches = readAnnotations(doc, index).filter((note) => note.name === input.name);
      if (matches.length !== 1 || matches[0]!.flags & (64 | 128))
        throw new PdfAgentFailure('invalid', 'The note target is missing, ambiguous or locked');
      return {
        edit: {
          kind: 'reply',
          pageIndex: index,
          index: matches[0]!.index,
          contents: input.contents as string,
        },
        done: 'Added the reply.',
      };
    },
  },
  {
    tool: opTool(
      'pdf_annotation_remove',
      'Delete one named, unlocked annotation (a note, mark, shape, text box or stamp) on a page. Names come from pdf_notes_list.',
      { page: schema.page, name: schema.text(512) },
    ),
    needs: ['annotate'],
    prepare(input, { doc, pageCount }) {
      const index = pageIndex(input.page, pageCount);
      return {
        edit: { kind: 'remove', pageIndex: index, index: editable(doc, index, input.name).index },
        done: 'Removed the annotation.',
      };
    },
  },
  {
    tool: opTool(
      'pdf_annotation_update',
      'Change an annotation. One named, unlocked annotation, as its properties panel and the page do: stroke color (not notes, stamps or text boxes without a callout line), fill or clearFill (rectangles, ellipses, polygons, lines, text boxes), width in points (rectangles, ellipses, lines, polygons, polylines, ink, text boxes), opacity in percent, fontSize (text boxes); contents, the text of a note, text box or comment; translate moves it by dx, dy points (not text markup or links); rect gives a rectangle, ellipse, text box or stamp a new rectangle in native PDF points. Give translate or rect, not both. Names and rectangles come from pdf_notes_list.',
      {
        page: schema.page,
        name: schema.text(512),
        color: { ...schema.color, description: 'Stroke colour, #rrggbb.' },
        fill: { ...schema.color, description: 'Fill colour, #rrggbb.' },
        clearFill: { type: 'boolean', description: 'true removes the fill.' },
        width: { type: 'number', minimum: 0, maximum: 40, description: 'points' },
        opacity: { type: 'number', minimum: 5, maximum: 100, description: 'percent' },
        fontSize: { type: 'number', minimum: 4, maximum: 120, description: 'points' },
        contents: { ...contents, description: 'The new text.' },
        translate: {
          type: 'object',
          properties: {
            dx: { type: 'number', minimum: -14400, maximum: 14400, description: 'points right' },
            dy: { type: 'number', minimum: -14400, maximum: 14400, description: 'points up' },
          },
          required: ['dx', 'dy'],
          additionalProperties: false,
        },
        rect: schema.rect,
      },
      [
        'color',
        'fill',
        'clearFill',
        'width',
        'opacity',
        'fontSize',
        'contents',
        'translate',
        'rect',
      ],
    ),
    needs: ['annotate'],
    prepare(input, { doc, pageCount }) {
      const index = pageIndex(input.page, pageCount);
      const target = editable(doc, index, input.name);
      const patch: AnnotationPatch = {};
      for (const [key, kinds] of Object.entries(PROPERTY_KINDS)) {
        if (input[key] === undefined) continue;
        if (kinds && !kinds.includes(target.subtype))
          throw new PdfAgentFailure('invalid', `This kind of annotation has no ${key}.`);
      }
      if (input.color !== undefined && target.subtype === ANNOT.FREETEXT && !target.callout)
        throw new PdfAgentFailure(
          'invalid',
          'A text box without a callout line draws its border in the text colour; it has no stroke color.',
        );
      if (input.fill !== undefined && input.clearFill)
        throw new PdfAgentFailure('invalid', 'Give fill or clearFill, not both.');
      if (input.translate !== undefined && input.rect !== undefined)
        throw new PdfAgentFailure('invalid', 'Give translate or rect, not both.');
      if (input.contents !== undefined) patch.contents = input.contents as string;
      if (input.translate !== undefined)
        patch.translate = { ...(input.translate as { dx: number; dy: number }) };
      if (input.rect !== undefined) patch.rect = validRect(input.rect as Rect);
      if (input.color !== undefined) patch.color = hexColor(input.color as string);
      if (input.fill !== undefined) patch.interiorColor = hexColor(input.fill as string);
      if (input.clearFill) patch.interiorColor = null;
      if (input.width !== undefined) patch.strokeWidth = input.width as number;
      if (input.opacity !== undefined) patch.opacity = (input.opacity as number) / 100;
      if (input.fontSize !== undefined) patch.fontSize = input.fontSize as number;
      if (!Object.keys(patch).length)
        throw new PdfAgentFailure('invalid', 'Give at least one property to change.');
      return {
        edit: { kind: 'update', pageIndex: index, index: target.index, patch },
        done: 'Changed the annotation.',
      };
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
    prepare(input, { pageCount }) {
      const index = pageIndex(input.page, pageCount);
      const rect = validRect(input.rect as Rect);
      if ((input.url === undefined) === (input.targetPage === undefined))
        throw new PdfAgentFailure('invalid', 'Give exactly one of url and targetPage.');
      const url = (input.url as string | undefined)?.trim();
      if (url !== undefined && !/^(https?:\/\/\S+|mailto:\S+)$/i.test(url))
        throw new PdfAgentFailure(
          'invalid',
          'A link address must start with http, https or mailto.',
        );
      const target = url ? { uri: url } : { pageIndex: pageIndex(input.targetPage, pageCount) };
      return { edit: { kind: 'link', pageIndex: index, rect, target }, done: 'Added the link.' };
    },
  },
];

export const PDF_SIGNATURE_PLACE_OP: AnnotationOp = {
  tool: opTool(
    'pdf_signature_place',
    "Place an attached signature picture on a page. The picture of a handwritten signature the user attached to this Send (png, jpg or webp) goes either inside rect on a page (kept to the picture's proportions), or as the appearance of an empty signature field given by fieldIndex and name from pdf_fields_list. This is a visual signature only; it does not digitally sign the PDF.",
    {
      attachment: schema.attachment,
      page: schema.page,
      rect: schema.rect,
      fieldIndex: { type: 'integer', minimum: 0 },
      name: { type: 'string', minLength: 1, maxLength: 256 },
    },
    ['rect', 'fieldIndex', 'name'],
  ),
  needs: ['annotate'],
  picture: 'required',
  prepare(input, { doc, pageCount, image }) {
    const index = pageIndex(input.page, pageCount);
    const inField = input.fieldIndex !== undefined || input.name !== undefined;
    if (inField ? input.rect || input.fieldIndex === undefined || !input.name : !input.rect)
      throw new PdfAgentFailure('invalid', 'Give either rect, or fieldIndex and name.');
    if (!inField) {
      const rect = validRect(input.rect as Rect);
      return {
        edit: create(index, {
          subtype: ANNOT.STAMP,
          rect: fitRect(rect, image!.width, image!.height),
          image: image!,
        }),
        done: 'Placed the signature picture.',
      };
    }
    const field = readFields(doc, index).find((item) => item.index === input.fieldIndex);
    if (!field || field.name !== input.name || field.type !== FIELD.SIGNATURE)
      throw new PdfAgentFailure('invalid', 'No signature field has that fieldIndex and name.');
    if (!userPermissions(doc).fillForms)
      throw new PdfAgentFailure('forbidden', 'The PDF does not allow filling its fields.');
    return {
      edit: {
        kind: 'signatureField',
        pageIndex: index,
        fieldIndex: input.fieldIndex as number,
        image: image!,
      },
      done: 'Placed the signature picture in the field.',
    };
  },
};

/** Run `edit` on `doc` as the annotation commands do; `author` signs new annotations. */
export function applyAnnotationEdit(doc: PdfDocument, edit: AnnotationEdit, author: string): void {
  switch (edit.kind) {
    case 'create':
      for (const { pageIndex, spec } of edit.items)
        createAnnotation(doc, pageIndex, { author, ...spec });
      return;
    case 'update':
      return updateAnnotation(doc, edit.pageIndex, edit.index, edit.patch);
    case 'remove':
      return deleteAnnotation(doc, edit.pageIndex, edit.index);
    case 'reply':
      addReply(doc, edit.pageIndex, edit.index, edit.contents, author);
      return;
    case 'link':
      addLink(doc, edit.pageIndex, edit.rect, edit.target);
      return;
    case 'signatureField': {
      const field = captureSignatureField(doc, edit.pageIndex, edit.fieldIndex);
      if (!field || placeVisualSignature(doc, field, edit.image, crypto.randomUUID()) === null)
        throw new PdfAgentFailure('invalid', 'The signature field is signed, filled or locked.');
    }
  }
}
