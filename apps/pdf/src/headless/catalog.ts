// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF ops a file takes without the editor (docs/spec/pdf-agent.md, Command line and
 * MCP): the in-app tools under their own names and fields. An op that takes a Send
 * attachment in the app takes a `file` path instead, and extract, split, N-up and grid
 * split write files where the app opens tabs.
 */
import type { AgentToolDef } from '@gladoffice/platform';
import { signatureOf, type JsonSchema, type OpCatalogBody } from '@gladoffice/platform/op-catalog';
import {
  PDF_FIELDS_FLATTEN_TOOL,
  PDF_FIELDS_RESET_TOOL,
  PDF_FIELDS_SET_TOOL,
} from '../app/ai/form-fill';
import type { PdfAgentPermissions } from '../app/ai/agent-failure';
import { PDF_PAGE_TOOL_CATALOG } from '../app/ai/page-operation-catalog';
import { PDF_INFO_TOOL, PDF_METADATA_REMOVE_TOOL } from '../app/ai/info-op';
import { PDF_COMPRESS_TOOL, PDF_OCR_TOOL } from '../app/ai/file-ops';
import { PDF_TEXTS_WRITE_TOOL } from '../app/ai/translate-op';
import {
  PDF_REDACT_AREA_TOOL,
  PDF_REDACTION_TOOLS,
  PDF_REDACTIONS_APPLY_TOOL,
} from '../app/ai/redaction-tools';
import {
  MAX_OUTPUTS,
  PDF_PAGES_EXTRACT_TOOL,
  PDF_PAGES_INSERT_FILE_TOOL,
  PDF_PAGES_REPLACE_TOOL,
  PDF_PAGES_SPLIT_TOOL,
} from '../app/ai/page-file-tools';
import { pdfEditCatalog } from './edit-ops';
import {
  PDF_ATTACHMENT_ADD_TOOL,
  PDF_ATTACHMENT_REMOVE_TOOL,
  PDF_EXTRACT_TOOL,
} from '../app/ai/attachment-tools';

export type PdfOpGroup =
  | 'forms'
  | 'pages'
  | 'page-files'
  | 'markup'
  | 'signature'
  | 'decoration'
  | 'document'
  | 'redaction';

export interface PdfHeadlessOp {
  tool: AgentToolDef;
  group: PdfOpGroup;
  /** what the PDF must allow, as the in-app tool needs (checked before the op runs) */
  needs: Need[];
  examples: string[];
  /** former names the op is still accepted under (agent-editors.md, Op aliases) */
  aliases?: string[];
  fieldAliases?: Record<string, string>;
}

const GROUP_SUMMARY: Record<PdfOpGroup, string> = {
  forms: 'fill, create, change, delete, reset and flatten form fields',
  pages:
    'rotate, delete, insert blank, duplicate, reorder, reverse and resize pages; N-up and grid split into new files',
  'page-files':
    'insert pages of another PDF (merge), replace pages with them, extract pages, split into files, crop',
  markup:
    'text markup, shapes, text boxes, stamps, notes and replies, links; change or remove annotations',
  signature: 'place a signature picture on a page or in a signature field',
  decoration:
    'watermarks, headers and footers, page numbers, Bates numbers, backgrounds; remove a decoration',
  document:
    "the document's Info (set title, authors, description, keywords, language, creator, or remove it), the bookmark outline, the Tab order and the figures' alternative text (accessibility), a translation of the whole text, compress, recognize scanned pages (OCR); add, save and remove attached files; extract the images",
  redaction:
    'permanently remove exact text, areas, or the Redact marks saved in the file (refused on signed PDFs)',
};

type Need = keyof PdfAgentPermissions;

const pageDefinition = (name: string) =>
  PDF_PAGE_TOOL_CATALOG.find((entry) => entry.name === name)!;
const pageTool = (name: string): AgentToolDef => {
  const definition = pageDefinition(name);
  return {
    name: definition.name,
    description: definition.description,
    inputSchema: definition.inputSchema,
  };
};
/** a page tool's entry fields: its tool and the permission it needs */
const page = (name: string, tool = pageTool(name)) => ({
  tool,
  needs: [pageDefinition(name).permission],
});

/** An app tool that takes an attached PDF, with a file path in place of the Send attachment. */
function withPdfFile(
  tool: AgentToolDef,
  description: string,
  file = 'Path of the PDF to take pages from (absolute, or relative to the working directory); it must open without a password.',
): AgentToolDef {
  const input = tool.inputSchema as {
    properties: Record<string, unknown>;
    required: string[];
  };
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
          description: file,
        },
        ...rest,
      },
      required: input.required.map((key) => (key === 'attachment' ? 'file' : key)),
    },
  };
}

const written = (tool: AgentToolDef, description: string): AgentToolDef => ({
  ...tool,
  description,
});

let ops: readonly PdfHeadlessOp[] | undefined;

export function pdfHeadlessOps(): readonly PdfHeadlessOp[] {
  ops ??= [
    {
      tool: PDF_FIELDS_SET_TOOL,
      needs: ['fillForms'],
      group: 'forms',
      examples: [
        '{"op":"pdf_fields_set","page":1,"fieldIndex":0,"name":"FullName","value":"Ada Lovelace"}',
        '{"op":"pdf_fields_set","page":1,"fieldIndex":3,"name":"Agree","value":true}',
        '{"op":"pdf_fields_set","page":2,"fieldIndex":1,"name":"Country","value":"France"}',
      ],
    },
    {
      tool: PDF_FIELDS_RESET_TOOL,
      needs: ['fillForms'],
      group: 'forms',
      examples: ['{"op":"pdf_fields_reset"}'],
    },
    {
      tool: PDF_FIELDS_FLATTEN_TOOL,
      needs: ['modify'],
      group: 'forms',
      examples: ['{"op":"pdf_fields_flatten"}'],
    },
    {
      ...page('pdf_pages_rotate'),
      group: 'pages',
      examples: ['{"op":"pdf_pages_rotate","pages":[2,3],"quarterTurns":1}'],
    },
    {
      ...page('pdf_pages_delete'),
      group: 'pages',
      examples: ['{"op":"pdf_pages_delete","pages":[4]}'],
    },
    {
      ...page('pdf_pages_insert_blank'),
      group: 'pages',
      examples: [
        '{"op":"pdf_pages_insert_blank","beforePage":1,"count":1,"paper":{"width":595.28,"height":841.89}}',
      ],
    },
    {
      ...page('pdf_pages_duplicate'),
      group: 'pages',
      examples: ['{"op":"pdf_pages_duplicate","pages":[2]}'],
    },
    {
      ...page('pdf_pages_reorder'),
      group: 'pages',
      examples: ['{"op":"pdf_pages_reorder","order":[3,1,2,4,5,6,7,8]}'],
    },
    {
      ...page('pdf_pages_reverse'),
      group: 'pages',
      examples: ['{"op":"pdf_pages_reverse"}'],
    },
    {
      ...page('pdf_pages_resize'),
      group: 'pages',
      examples: ['{"op":"pdf_pages_resize","paper":{"width":612,"height":792}}'],
    },
    {
      ...page(
        'pdf_pages_nup',
        written(
          pageTool('pdf_pages_nup'),
          'Compose all pages, perSheet to a sheet, into a new PDF <name>-nup.pdf next to the output; read its path from detail.outputs. The PDF itself is unchanged.',
        ),
      ),
      group: 'pages',
      examples: ['{"op":"pdf_pages_nup","perSheet":4,"direction":"horizontal","separator":false}'],
    },
    {
      ...page(
        'pdf_pages_split_grid',
        written(
          pageTool('pdf_pages_split_grid'),
          'Split every page into 2, 4 or 9 cells, each a page of a new PDF <name>-grid.pdf next to the output; read its path from detail.outputs. The PDF itself is unchanged.',
        ),
      ),
      group: 'pages',
      examples: ['{"op":"pdf_pages_split_grid","count":4}'],
    },
    {
      tool: withPdfFile(
        PDF_PAGES_INSERT_FILE_TOOL,
        'Insert pages of another PDF file into this PDF, like Insert pages from file. after = 0 inserts before page 1; after = the page count appends (merge). pages picks one-based pages of the other PDF, in the given order; all pages when omitted.',
      ),
      needs: ['assemble'],
      group: 'page-files',
      examples: [
        '{"op":"pdf_pages_insert_file","file":"appendix.pdf","after":8}',
        '{"op":"pdf_pages_insert_file","file":"cover.pdf","after":0,"pages":[1]}',
      ],
    },
    {
      tool: withPdfFile(
        PDF_PAGES_REPLACE_TOOL,
        'Replace pages of this PDF with pages of another PDF file, like Replace pages. pages lists the one-based pages to replace; the new pages go where the lowest of them was. sourcePages picks one-based pages of the other PDF, in the given order; all pages when omitted.',
      ),
      needs: ['assemble'],
      group: 'page-files',
      examples: [
        '{"op":"pdf_pages_replace","file":"cover.pdf","pages":[1]}',
        '{"op":"pdf_pages_replace","file":"appendix.pdf","pages":[2,3],"sourcePages":[1,2]}',
      ],
    },
    {
      tool: written(
        PDF_PAGES_EXTRACT_TOOL,
        'Copy the listed pages, in the given order. A batch whose only output is this one file writes it to `--out` exactly (never over the input: given the input, it goes beside it as `<name>-pages.pdf`); with other changes it goes beside the output as `<name>-pages.pdf`. Read its path from `output_path` or `detail.outputs[0].path`.',
      ),
      needs: ['copy'],
      group: 'page-files',
      examples: ['{"op":"pdf_pages_extract","pages":[1,3]}'],
    },
    {
      tool: written(
        PDF_PAGES_SPLIT_TOOL,
        `Split the PDF into new files (at most ${MAX_OUTPUTS}), <name>-<first>-<last>.pdf next to the output: either every N pages, or explicit one-based page ranges. The PDF itself is unchanged.`,
      ),
      needs: ['copy'],
      group: 'page-files',
      examples: [
        '{"op":"pdf_pages_split","ranges":[{"first":1,"last":2},{"first":3,"last":8}]}',
        '{"op":"pdf_pages_split","every":1}',
      ],
    },
    ...pdfEditCatalog(),
    {
      tool: PDF_INFO_TOOL,
      needs: ['modify'],
      group: 'document',
      examples: [
        '{"op":"pdf_metadata_set","title":"Annual report","authors":[{"name":"Ada Lovelace"}],"language":["en"]}',
        '{"op":"pdf_metadata_set","keywords":[],"description":""}',
      ],
    },
    {
      tool: PDF_METADATA_REMOVE_TOOL,
      needs: ['modify'],
      group: 'document',
      examples: ['{"op":"pdf_metadata_remove"}'],
    },
    {
      tool: written(
        PDF_TEXTS_WRITE_TOOL,
        "Write a translation of the document's texts in their places. Read them with pdf read --texts (MCP: texts): texts maps their ids to the translations, with every <n>…</n> mark exactly once, moved with its words; lang is their language, such as fr. Comes first in its batch, as the ids are those of the file as it is. Texts left out stay. The letters get smaller where a translation is longer, and a warning names the texts that do not fit even so, another those that stayed because they cannot be drawn anew. Refuses a protected PDF.",
      ),
      needs: ['modify', 'copy'],
      group: 'document',
      examples: [
        '{"op":"pdf_texts_write","texts":{"p1.1":"Rapport annuel","p1.2":"<1>Voir </1><2>le tableau</2>"},"lang":"fr"}',
      ],
    },
    {
      tool: written(
        PDF_COMPRESS_TOOL,
        "Make the file smaller, like Compress. Images above the quality level's resolution (high 300, medium 150, low 96 dpi) are resampled and re-encoded as JPEG in a local Chrome, Chromium or Edge (needed only when an image is resampled). Optionally also removes metadata, or flattens annotations and form fields into page content. A result that is not smaller and removes nothing is dropped, with a warning.",
      ),
      needs: ['modify'],
      group: 'document',
      examples: [
        '{"op":"pdf_compress","quality":"medium"}',
        '{"op":"pdf_compress","quality":"low","removeMetadata":true,"flattenAnnotations":true}',
      ],
    },
    {
      tool: written(
        PDF_OCR_TOOL,
        "Recognize the text of scanned pages and add it as an invisible, selectable text layer, so the PDF can be searched and copied, like Convert > OCR. Takes several seconds per page. By default it recognizes every page that has no text yet, in English; give languages (Tesseract codes, at most three) for another language. Each language's data is downloaded once from gladoffice.com and checked (GLADOFFICE_TESSDATA_DIR reads a local folder instead).",
      ),
      needs: ['modify'],
      group: 'document',
      examples: ['{"op":"pdf_ocr"}', '{"op":"pdf_ocr","pages":[1,2],"languages":["deu","eng"]}'],
    },
    {
      tool: withPdfFile(
        PDF_ATTACHMENT_ADD_TOOL,
        "Attach a file to the PDF, like Attachments › Add. name defaults to the file's own name; a name the PDF already has is refused.",
        'Path of the file to attach (absolute, or relative to the working directory).',
      ),
      needs: ['modify'],
      group: 'document',
      examples: ['{"op":"pdf_attachment_add","file":"data.csv","description":"Raw figures"}'],
    },
    {
      tool: PDF_ATTACHMENT_REMOVE_TOOL,
      needs: ['modify'],
      group: 'document',
      examples: ['{"op":"pdf_attachment_remove","name":"data.csv"}'],
    },
    {
      tool: written(
        PDF_EXTRACT_TOOL,
        'Write an attached file or the page images next to the output; read the paths from detail.outputs. The PDF is unchanged. what "attachment" writes the file called name (pdf read --with attachments gives the names) as <name>-<its name>.<its extension>, its name with anything but letters, digits, _ and - as _. what "images" writes the images on pages (all when omitted) as <name>-page<P>-image<N>.jpg or .png, like Convert › Extract images: JPEGs as they are, the others as PNG, or every one as PNG with format "png"; skipSmall skips images under 64 px on both sides; dedupe keeps one of identical images; at most 500 images per op. name goes only with what "attachment" (and is needed there), the image fields only with what "images".',
      ),
      needs: ['copy'],
      group: 'document',
      examples: [
        '{"op":"pdf_extract","what":"attachment","name":"data.csv"}',
        '{"op":"pdf_extract","what":"images","pages":[2],"skipSmall":true,"dedupe":true}',
      ],
    },
    {
      // the app's text speaks of its confirmation and of not saving; a batch writes the file
      tool: written(
        PDF_REDACTION_TOOLS[0]!,
        'Permanently remove exact text: one unique occurrence on a one-based page (page and find), or several (targets). The result is reopened to check that no other text moved. Refuses a file with saved Redact marks (pdf_redactions_apply first) and a signed one. The edited PDF is written over the input unless --out names a copy.',
      ),
      needs: ['modify', 'copy'],
      group: 'redaction',
      examples: [
        '{"op":"pdf_redact_text","page":1,"find":"Jane Doe"}',
        '{"op":"pdf_redact_text","targets":[{"page":1,"find":"Jane Doe"},{"page":3,"find":"555-0100"}]}',
      ],
    },
    {
      tool: written(
        PDF_REDACT_AREA_TOOL,
        'Permanently remove everything inside rectangles of pages: text, images and drawings, as Redact area and Apply redactions do. Refuses a file with saved Redact marks (pdf_redactions_apply first) and a signed one. The edited PDF is written over the input unless --out names a copy.',
      ),
      needs: ['modify', 'copy'],
      group: 'redaction',
      examples: [
        '{"op":"pdf_redact_area","areas":[{"page":2,"rect":{"left":72,"bottom":600,"right":300,"top":640}}]}',
      ],
    },
    {
      tool: written(
        PDF_REDACTIONS_APPLY_TOOL,
        'Apply the Redact marks saved in the file (drawn in the PDF editor or another program): everything under them is permanently removed. rasterizePages also turns each redacted page into a picture (default false). Refuses when there are no marks and on signed documents.',
      ),
      needs: ['modify', 'copy'],
      group: 'redaction',
      examples: ['{"op":"pdf_redactions_apply"}'],
    },
  ];
  return ops;
}

let body: OpCatalogBody | undefined;

/** The catalogue `guide pdf` prints and `pdf_apply` advertises by name. */
export function pdfOpCatalogBody(): OpCatalogBody {
  body ??= {
    domain: 'pdf',
    groups: (Object.keys(GROUP_SUMMARY) as PdfOpGroup[]).map((name) => ({
      name,
      summary: GROUP_SUMMARY[name],
      ops: pdfHeadlessOps()
        .filter((op) => op.group === name)
        .map((op) => op.tool.name),
    })),
    ops: pdfHeadlessOps().map((op) => {
      const schema = op.tool.inputSchema as JsonSchema;
      return {
        op: op.tool.name,
        group: op.group,
        signature: signatureOf(schema),
        note: op.tool.description,
        schema,
        examples: op.examples,
        ...(op.aliases ? { aliases: op.aliases } : {}),
        ...(op.fieldAliases ? { fieldAliases: op.fieldAliases } : {}),
      };
    }),
  };
  return body;
}

/** One op's usage line, as a rejection gives it; the example shows what an object field holds. */
export function pdfOpUsage(op: PdfHeadlessOp): string {
  const example = op.examples[0] ? `, e.g. ${op.examples[0]}` : '';
  return `Usage: ${op.tool.name} ${signatureOf(op.tool.inputSchema as JsonSchema)}${example} (fields: guide pdf ${op.group})`;
}
