// SPDX-License-Identifier: Apache-2.0
/**
 * The annotation, signature, decoration, bookmark, crop and page-tool ops without the editor
 * (docs/spec/pdf-agent.md, Command line and MCP). They are the in-app ops' own
 * (annotation-ops.ts, decoration-ops.ts, file-ops.ts, page-file-tools.ts,
 * page-operation-catalog.ts):
 * the same check prepares the edit, which runs here on the batch's document. A picture is
 * a `file` path where the app takes a Send attachment; N-up and grid split write files
 * where the app opens tabs.
 */
import type { AgentToolDef } from '@gladoffice/platform';
import { DEFAULT_ANNOT_STYLE } from '../app/annotations/annotation-style';
import {
  PDF_ANNOTATION_OPS,
  PDF_SIGNATURE_PLACE_OP,
  applyAnnotationEdit,
} from '../app/ai/annotation-ops';
import { PDF_DECORATION_EDIT_OPS } from '../app/ai/decoration-ops';
import { PICTURE_EXTENSIONS, checkedPicture } from '../app/ai/picture-checks';
import { PDF_FIELD_EDIT_OPS, type FieldEdit } from '../app/ai/form-field-ops';
import type { SharedPdfOp } from '../app/ai/ops';
import { MAX_PAGE_ARGUMENTS, type PdfPageOperation } from '../app/ai/page-operation-catalog';
import { PDF_PAGES_CROP_OP, applyCrop } from '../app/ai/page-file-tools';
import { PDF_ACCESSIBILITY_OP } from '../app/ai/accessibility-op';
import { PDF_BOOKMARKS_SET_OP } from '../app/ai/file-ops';
import { fixAccessibility, type AccessibilityFix } from '../engine/pdfdoc/accessibility-fix';
import { writeBookmarks, type Bookmark } from '../engine/pdfium/bookmarks';
import { isSigned, saveDocument } from '../app/document/saveDocument';
import { createGridSplit } from '../engine/pdfdoc/page-tools-grid';
import { createNup } from '../engine/pdfdoc/page-tools-nup';
import { scalePagesToPaper } from '../engine/pdfdoc/page-tools-size';
import { decorate } from '../engine/pdfium/decorate';
import { createField, deleteField, freeSignatureName, updateField } from '../engine/pdfium/forms';
import { copiesLoseFields, duplicatePages, insertBlankPages } from '../engine/pdfium/pages';
import { openToWrite } from '../engine/text/pdfdoc/prepareForEditing';
import { drawUndrawnText } from '../engine/pdfium/undrawn-text';
import { addSignatureField } from '../engine/sign/placeholder';
import type { PdfApplyEnv, PdfOutputFile, PdfApplyState } from './apply';
import type { PdfHeadlessOp, PdfOpGroup } from './catalog';
import { Rejected, plural } from './rejected';

type Shared = SharedPdfOp<never>;
type Apply = (state: PdfApplyState, edit: never, env: PdfApplyEnv) => void | Promise<void>;

/** The author of the notes, marks and replies an outside agent adds unnamed (pdf-agent.md, Authors). */
const AUTHOR = 'AI';

/** The headless form of an op that takes a picture: a file path in place of the attachment. */
function withFile(tool: AgentToolDef, description: string): AgentToolDef {
  const input = tool.inputSchema as { properties: Record<string, unknown>; required: string[] };
  const { attachment: _attachment, ...rest } = input.properties;
  return {
    name: tool.name,
    description,
    inputSchema: {
      ...input,
      properties: {
        file: {
          type: 'string',
          minLength: 1,
          description: `Path of a ${PICTURE_EXTENSIONS.join(', ')} picture (absolute, or relative to the working directory).`,
        },
        ...rest,
      },
      required: input.required.map((key) => (key === 'attachment' ? 'file' : key)),
    },
  };
}

interface EditOp {
  op: Shared;
  group: PdfOpGroup;
  apply: Apply;
  examples: string[];
  /** the headless description, for an op whose in-app one speaks of the Send */
  description?: string;
  aliases?: string[];
  fieldAliases?: Record<string, string>;
}

const annotate: Apply = (state, edit, env) =>
  applyAnnotationEdit(state.doc, edit, env.author || AUTHOR);
const applyDecoration: Apply = async (state, edit, env) => {
  await drawUndrawnText(state.doc);
  const bytes = await decorate(state.doc, edit);
  if (bytes) await reopenSaved(state, env, bytes);
};
/** The form commands' own steps (app/forms/formActions.ts). */
async function authorField(state: PdfApplyState, edit: FieldEdit, env: PdfApplyEnv) {
  const { doc } = state;
  switch (edit.kind) {
    case 'create':
      createField(doc, edit.pageIndex, edit.spec);
      break;
    case 'signature': {
      const name = edit.name ?? freeSignatureName(doc);
      const bytes = await addSignatureField(saveDocument(doc), edit.pageIndex, edit.rect, name);
      return reopenSaved(state, env, bytes);
    }
    case 'update':
      updateField(doc, edit.pageIndex, edit.index, edit.patch);
      break;
    case 'remove':
      return deleteField(doc, edit.pageIndex, edit.index, !isSigned(doc));
  }
  // the form environment finds a new or renamed field only in a reopened document, and the
  // save refuses a tooltip on a signed one
  await drawUndrawnText(doc);
  return reopenSaved(state, env);
}
const op = (name: string, list: readonly SharedPdfOp<unknown>[]) =>
  list.find((entry) => entry.tool.name === name) as Shared;

const EXAMPLES: Record<string, string[]> = {
  pdf_field_create: [
    '{"op":"pdf_field_create","page":1,"type":"text","rect":{"left":72,"bottom":600,"right":300,"top":624},"name":"JobTitle","required":true}',
    '{"op":"pdf_field_create","page":1,"type":"dropdown","rect":{"left":72,"bottom":560,"right":300,"top":584},"name":"Office","options":["Paris","Tokyo"]}',
  ],
  pdf_field_update: [
    '{"op":"pdf_field_update","page":1,"fieldIndex":0,"name":"FullName","newName":"Name","tooltip":"As on your passport"}',
  ],
  pdf_field_delete: ['{"op":"pdf_field_delete","page":1,"fieldIndex":0,"name":"FullName"}'],
  pdf_markup_add: [
    '{"op":"pdf_markup_add","pages":[1,2],"query":"net revenue","type":"highlight"}',
    '{"op":"pdf_markup_add","pages":[3],"query":"draft","type":"strikeout","occurrence":1,"note":"Remove"}',
  ],
  pdf_shape_add: [
    '{"op":"pdf_shape_add","page":1,"shape":"rectangle","rect":{"left":72,"bottom":600,"right":300,"top":700},"color":"#d32f2f"}',
    '{"op":"pdf_shape_add","page":1,"shape":"arrow","start":{"x":100,"y":100},"end":{"x":200,"y":180}}',
  ],
  pdf_textbox_add: [
    '{"op":"pdf_textbox_add","page":1,"rect":{"left":72,"bottom":700,"right":300,"top":740},"text":"Checked","fontSize":14}',
  ],
  pdf_stamp_add: [
    '{"op":"pdf_stamp_add","page":1,"rect":{"left":400,"bottom":720,"right":560,"top":780},"text":"APPROVED"}',
  ],
  pdf_notes_add: [
    '{"op":"pdf_notes_add","page":2,"rect":{"left":500,"bottom":700,"right":520,"top":720},"contents":"Is this figure current?"}',
  ],
  pdf_notes_reply: ['{"op":"pdf_notes_reply","page":2,"name":"note-1","contents":"Yes, updated."}'],
  pdf_annotation_remove: ['{"op":"pdf_annotation_remove","page":2,"name":"note-1"}'],
  pdf_annotation_update: [
    '{"op":"pdf_annotation_update","page":1,"name":"square-1","color":"#1565c0","width":3}',
    '{"op":"pdf_annotation_update","page":2,"name":"note-1","contents":"Checked","translate":{"dx":0,"dy":-40}}',
  ],
  pdf_link_add: [
    '{"op":"pdf_link_add","page":1,"rect":{"left":72,"bottom":90,"right":220,"top":110},"url":"https://example.com"}',
    '{"op":"pdf_link_add","page":1,"rect":{"left":72,"bottom":60,"right":220,"top":80},"targetPage":5}',
  ],
};

const EDIT_OPS: readonly EditOp[] = [
  ...PDF_FIELD_EDIT_OPS.map((entry): EditOp => ({
    op: entry as Shared,
    group: 'forms',
    apply: authorField,
    examples: EXAMPLES[entry.tool.name]!,
  })),
  ...PDF_ANNOTATION_OPS.map((entry): EditOp => ({
    op: entry as Shared,
    group: 'markup',
    apply: annotate,
    examples: EXAMPLES[entry.tool.name]!,
  })),
  {
    op: PDF_SIGNATURE_PLACE_OP as Shared,
    group: 'signature',
    apply: annotate,
    description:
      "Place the picture of a handwritten signature (png, jpg or webp) on a page: either inside rect (kept to the picture's proportions), or as the appearance of an empty signature field given by fieldIndex and name from pdf read (detail.fields). A visual signature only; it does not digitally sign the PDF.",
    examples: [
      '{"op":"pdf_signature_place","file":"signature.png","page":3,"rect":{"left":350,"bottom":90,"right":550,"top":150}}',
    ],
  },
  {
    op: op('pdf_watermark_add', PDF_DECORATION_EDIT_OPS),
    group: 'decoration',
    apply: applyDecoration,
    aliases: ['pdf_pages_add_watermark'],
    fieldAliases: { fontSizePt: 'size' },
    examples: [
      '{"op":"pdf_watermark_add","text":"内部资料","opacity":0.25,"rotation":45}',
      '{"op":"pdf_watermark_add","file":"logo.png","position":"bottom-right","rotation":0,"scale":20}',
    ],
  },
  {
    op: op('pdf_header_footer_add', PDF_DECORATION_EDIT_OPS),
    group: 'decoration',
    apply: applyDecoration,
    examples: [
      '{"op":"pdf_header_footer_add","pages":[1,2,3],"header":"{file}","footer":"Page {page} of {total}","margin":30,"size":9}',
    ],
  },
  {
    op: op('pdf_page_numbers_add', PDF_DECORATION_EDIT_OPS),
    group: 'decoration',
    apply: applyDecoration,
    aliases: ['pdf_pages_add_numbers'],
    fieldAliases: { fontSizePt: 'size', marginPt: 'margin' },
    examples: [
      '{"op":"pdf_page_numbers_add"}',
      '{"op":"pdf_page_numbers_add","pages":[2,3,4],"position":"bottom-right","format":"Page {page} of {total}","start":1}',
    ],
  },
  {
    op: op('pdf_bates_add', PDF_DECORATION_EDIT_OPS),
    group: 'decoration',
    apply: applyDecoration,
    examples: ['{"op":"pdf_bates_add","pages":[1,2,3],"prefix":"ACME-","start":1001,"digits":6}'],
  },
  {
    op: op('pdf_background_add', PDF_DECORATION_EDIT_OPS),
    group: 'decoration',
    apply: applyDecoration,
    description:
      'Put a background beneath the content of the listed pages, like Background: a colour and/or a picture file. fit keeps the picture proportions, fill stretches it to the page.',
    examples: [
      '{"op":"pdf_background_add","pages":[1],"color":"#fff8e1"}',
      '{"op":"pdf_background_add","pages":[1,2],"file":"paper.png","fit":"fill","opacity":0.5}',
    ],
  },
  {
    op: op('pdf_decoration_remove', PDF_DECORATION_EDIT_OPS),
    group: 'decoration',
    apply: applyDecoration,
    examples: ['{"op":"pdf_decoration_remove","groupId":"decoration-1"}'],
  },
  {
    op: PDF_BOOKMARKS_SET_OP as Shared,
    group: 'document',
    async apply(state, roots: Bookmark[], env) {
      writeBookmarks(state.doc, roots);
      // a moved bookmark has its exact target in the saved file only
      await reopenSaved(state, env);
    },
    examples: [
      '{"op":"pdf_bookmarks_set","items":[{"title":"Introduction","level":1,"page":1},{"title":"Scope","level":2,"page":2},{"title":"Website","level":1,"uri":"https://example.com"}]}',
      '{"op":"pdf_bookmarks_set","items":[]}',
    ],
  },
  {
    op: PDF_ACCESSIBILITY_OP as Shared,
    group: 'document',
    async apply(state, fix: AccessibilityFix, env) {
      const bytes = await fixAccessibility(state.doc, fix);
      if (bytes) await reopenSaved(state, env, bytes);
    },
    examples: [
      '{"op":"pdf_accessibility_set","tabOrder":"auto"}',
      '{"op":"pdf_accessibility_set","figures":[{"id":42,"alt":"Sales by region, 2026: Asia leads"},{"id":57,"decorative":true}]}',
    ],
  },
  {
    op: PDF_PAGES_CROP_OP as Shared,
    group: 'page-files',
    apply: (state, edit) => applyCrop(state.doc, edit),
    examples: [
      '{"op":"pdf_pages_crop","pages":[1,2],"top":36,"bottom":36}',
      '{"op":"pdf_pages_crop","pages":[1],"reset":true}',
    ],
  },
];

/** The catalogue entries of these ops. */
export function pdfEditCatalog(): PdfHeadlessOp[] {
  return EDIT_OPS.map(({ op: shared, group, examples, description, aliases, fieldAliases }) => ({
    tool: shared.picture
      ? withFile(shared.tool, description ?? shared.tool.description)
      : shared.tool,
    needs: shared.needs,
    group,
    examples,
    ...(aliases ? { aliases } : {}),
    ...(fieldAliases ? { fieldAliases } : {}),
  }));
}

/** The pages an input names (`page`, `pages`, `targetPage`), refused past the end. */
function checkPages(input: Record<string, unknown>, count: number) {
  const named = [input.page, input.targetPage, ...((input.pages as unknown[] | undefined) ?? [])];
  const outside = named.find((page) => typeof page === 'number' && page > count);
  if (outside !== undefined)
    throw new Rejected(
      `page ${outside as number} is past the end: this PDF has ${plural(count, 'page')}`,
      'out_of_range',
      { valid_range: [1, count] },
    );
}

/** Run the edit op `name`, or return undefined when it is none of these. */
export async function runEditOp(
  name: string,
  input: Record<string, unknown>,
  state: PdfApplyState,
  env: PdfApplyEnv,
): Promise<string | undefined> {
  const entry = EDIT_OPS.find((candidate) => candidate.op.tool.name === name);
  if (!entry) return undefined;
  const { doc } = state;
  checkPages(input, doc.pageCount);
  const image = input.file === undefined ? undefined : await readPicture(input.file as string, env);
  const { edit, done } = entry.op.prepare(input, {
    doc,
    pageCount: doc.pageCount,
    style: DEFAULT_ANNOT_STYLE,
    ...(image ? { image } : {}),
    ...(env.fileName ? { fileName: env.fileName } : {}),
    ...(env.region ? { region: env.region } : {}),
  });
  // one batch decorates at most MAX_PAGE_ARGUMENTS pages, counting each operation
  const decorated = (edit as { spec?: { pages?: number[] } }).spec?.pages?.length ?? 0;
  if (decorated > state.decorationPagesLeft)
    throw new Rejected(
      `Decorate at most ${MAX_PAGE_ARGUMENTS} pages per batch, counting each operation. Select fewer pages.`,
    );
  state.decorationPagesLeft -= decorated;
  await entry.apply(state, edit, env);
  state.edited = true;
  return done;
}

async function readPicture(path: string, env: PdfApplyEnv) {
  if (!env.readPicture) throw new Rejected('pictures cannot be read here');
  let image;
  try {
    image = await env.readPicture(path);
  } catch (err) {
    throw new Rejected(`cannot read ${path}: ${(err as Error).message}`);
  }
  return checkedPicture(image, path);
}

/** Go on from the saved bytes: copied fields become fields of their own only there. */
export async function reopenSaved(
  state: PdfApplyState,
  env: PdfApplyEnv,
  bytes = saveDocument(state.doc),
): Promise<void> {
  const { doc } = state;
  state.doc = await openToWrite(bytes, env.password);
  doc.dispose();
  state.edited = true;
}

/** The page tools beyond rotate, delete and reorder. */
export async function runPageTool(
  operation: PdfPageOperation,
  state: PdfApplyState,
  env: PdfApplyEnv,
  out: { outputs: PdfOutputFile[]; index: number },
): Promise<string | undefined> {
  const { doc } = state;
  switch (operation.kind) {
    case 'insertBlank':
      insertBlankPages(doc, operation.index, operation.count, operation.size);
      state.edited = true;
      return `inserted ${plural(operation.count, 'blank page')} before page ${operation.index + 1}`;
    case 'duplicate': {
      const fixed = copiesLoseFields(doc, operation.indices)
        ? '; this PDF is signed or protected, so the form fields of the copies became fixed text and cannot be filled'
        : '';
      await duplicatePages(doc, operation.indices);
      await reopenSaved(state, env);
      return `duplicated ${plural(operation.indices.length, 'page')}${fixed}`;
    }
    case 'resize':
      scalePagesToPaper(doc, operation.size);
      // the save scales the places of links and bookmarks: those of later ops are not among them
      await reopenSaved(state, env);
      return `fitted ${plural(state.doc.pageCount, 'page')} to ${operation.size.width} × ${operation.size.height} pt`;
    case 'nup':
    case 'splitGrid': {
      // from the document as the earlier ops left it; the PDF itself is unchanged
      const bytes = saveDocument(doc);
      const nup = operation.kind === 'nup';
      out.outputs.push({
        op: out.index,
        suffix: nup ? '-nup' : '-grid',
        pages: Array.from({ length: doc.pageCount }, (_, i) => i + 1),
        bytes: nup
          ? await createNup(bytes, operation.options, env.password)
          : await createGridSplit(bytes, operation.count, env.password),
      });
      return nup ? 'composed the pages N-up' : `split every page into ${operation.count} cells`;
    }
    default:
      return undefined;
  }
}

/** The ops that give a new PDF its first pages (docs/spec/pdf-agent.md, A new PDF). */
export const FIRST_PAGE_OPS = ['pdf_pages_insert_blank', 'pdf_pages_insert_file'];
