// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF ops a file takes without the editor (docs/spec/pdf-agent.md, Command line and
 * MCP): the in-app tools and decoration commands. `pdf_pages_insert_file` changes a field:
 * it takes a PDF `file` path where the app takes a Send attachment, and extract and split
 * write files where the app opens tabs.
 */
import type { AgentToolDef } from '@gladoffice/platform';
import { signatureOf, type JsonSchema, type OpCatalogBody } from '@gladoffice/platform/op-catalog';
import {
  PDF_FIELDS_FLATTEN_TOOL,
  PDF_FIELDS_RESET_TOOL,
  PDF_FIELDS_SET_TOOL,
} from '../app/ai/form-fill';
import { MAX_PAGE_ARGUMENTS, PDF_PAGE_TOOL_CATALOG } from '../app/ai/page-operation-catalog';
import { PDF_WATERMARK_TOOL } from '../app/ai/op-schema';
import { PDF_INFO_TOOL, PDF_METADATA_REMOVE_TOOL } from '../app/ai/info-op';
import {
  PDF_REDACT_AREA_TOOL,
  PDF_REDACTION_TOOLS,
  PDF_REDACTIONS_APPLY_TOOL,
} from '../app/ai/redaction-tools';
import {
  MAX_OUTPUTS,
  PDF_PAGES_EXTRACT_TOOL,
  PDF_PAGES_INSERT_FILE_TOOL,
  PDF_PAGES_SPLIT_TOOL,
} from '../app/ai/page-file-tools';

export type PdfOpGroup = 'forms' | 'pages' | 'page-files' | 'document' | 'redaction';

export interface PdfHeadlessOp {
  tool: AgentToolDef;
  group: PdfOpGroup;
  examples: string[];
}

const GROUP_SUMMARY: Record<PdfOpGroup, string> = {
  forms: 'fill, reset and flatten form fields',
  pages: 'rotate, delete, reorder, number and watermark pages',
  'page-files': 'insert pages of another PDF (merge), extract pages and split into files',
  document:
    "the document's Info: set title, authors, description, keywords, language, creator, or remove it",
  redaction:
    'permanently remove exact text, areas, or the Redact marks saved in the file (refused on signed PDFs)',
};

export const ADD_NUMBERS = 'pdf_pages_add_numbers';
export const ADD_WATERMARK = 'pdf_pages_add_watermark';
const pages = {
  type: 'array',
  minItems: 1,
  maxItems: MAX_PAGE_ARGUMENTS,
  items: { type: 'integer', minimum: 1, description: 'One-based page numbers.' },
};
const fontSizePt = { type: 'number', minimum: 4, maximum: 144 };

const pageTool = (name: string): AgentToolDef => {
  const definition = PDF_PAGE_TOOL_CATALOG.find((entry) => entry.name === name)!;
  return {
    name: definition.name,
    description: definition.description,
    inputSchema: definition.inputSchema,
  };
};

/** The app's insert tool with a file path in place of the Send attachment. */
function insertFileTool(): AgentToolDef {
  const input = PDF_PAGES_INSERT_FILE_TOOL.inputSchema as {
    properties: Record<string, unknown>;
    required: string[];
  };
  const { attachment: _attachment, ...rest } = input.properties;
  return {
    name: PDF_PAGES_INSERT_FILE_TOOL.name,
    description:
      'Insert pages of another PDF file into this PDF, like Insert pages from file. after = 0 inserts before page 1; after = the page count appends (merge). pages picks one-based pages of the other PDF, in the given order; all pages when omitted.',
    inputSchema: {
      ...input,
      properties: {
        file: {
          type: 'string',
          minLength: 1,
          description:
            'Path of the PDF to take pages from (absolute, or relative to the working directory); it must open without a password.',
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
      group: 'forms',
      examples: [
        '{"op":"pdf_fields_set","page":1,"fieldIndex":0,"name":"FullName","value":"Ada Lovelace"}',
        '{"op":"pdf_fields_set","page":1,"fieldIndex":3,"name":"Agree","value":true}',
        '{"op":"pdf_fields_set","page":2,"fieldIndex":1,"name":"Country","value":"France"}',
      ],
    },
    {
      tool: PDF_FIELDS_RESET_TOOL,
      group: 'forms',
      examples: ['{"op":"pdf_fields_reset"}'],
    },
    {
      tool: PDF_FIELDS_FLATTEN_TOOL,
      group: 'forms',
      examples: ['{"op":"pdf_fields_flatten"}'],
    },
    {
      tool: pageTool('pdf_pages_rotate'),
      group: 'pages',
      examples: ['{"op":"pdf_pages_rotate","pages":[2,3],"quarterTurns":1}'],
    },
    {
      tool: pageTool('pdf_pages_delete'),
      group: 'pages',
      examples: ['{"op":"pdf_pages_delete","pages":[4]}'],
    },
    {
      tool: pageTool('pdf_pages_reorder'),
      group: 'pages',
      examples: ['{"op":"pdf_pages_reorder","order":[3,1,2,4,5,6,7,8]}'],
    },
    {
      tool: {
        name: ADD_NUMBERS,
        description:
          'Omit `pages` to number every page. The first selected page gets `start`, which defaults to 1. Position is relative to each page as it is viewed.',
        inputSchema: {
          type: 'object',
          properties: {
            pages,
            start: {
              type: 'integer',
              minimum: 0,
              maximum: 1000000,
              description: 'Number on the first selected page.',
            },
            position: { type: 'string', enum: ['bottom-center', 'bottom-left', 'bottom-right'] },
            fontSizePt,
            marginPt: { type: 'number', minimum: 0, maximum: 720 },
          },
          additionalProperties: false,
        },
      },
      group: 'pages',
      examples: ['{"op":"pdf_pages_add_numbers","start":1,"position":"bottom-center"}'],
    },
    {
      tool: {
        name: ADD_WATERMARK,
        description:
          'Omit `pages` to stamp all pages. The watermark stays within each visible page. If the text cannot be rendered, the op reports the unsupported characters.',
        inputSchema: {
          type: 'object',
          properties: {
            pages,
            text: {
              type: 'string',
              minLength: 1,
              maxLength: 4096,
              description: 'Watermark text without control characters.',
            },
            opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Opacity fraction.' },
            rotation: {
              type: 'number',
              minimum: -360,
              maximum: 360,
              description: 'Degrees counter-clockwise.',
            },
            fontSizePt,
            color: {
              type: 'string',
              pattern: '^#[0-9a-fA-F]{6}$',
              description: 'A #RRGGBB colour.',
            },
          },
          required: ['text'],
          additionalProperties: false,
        },
      },
      group: 'pages',
      examples: ['{"op":"pdf_pages_add_watermark","text":"内部资料","opacity":0.25,"rotation":45}'],
    },
    {
      tool: insertFileTool(),
      group: 'page-files',
      examples: [
        '{"op":"pdf_pages_insert_file","file":"appendix.pdf","after":8}',
        '{"op":"pdf_pages_insert_file","file":"cover.pdf","after":0,"pages":[1]}',
      ],
    },
    {
      tool: written(
        PDF_PAGES_EXTRACT_TOOL,
        'Copy the listed pages, in the given order. For extract-only batches, `--out out/last.pdf` supplies the directory and stem. The actual file is `out/last-pages.pdf`; read its path from `detail.outputs[0].path`.',
      ),
      group: 'page-files',
      examples: ['{"op":"pdf_pages_extract","pages":[1,3]}'],
    },
    {
      tool: written(
        PDF_PAGES_SPLIT_TOOL,
        `Split the PDF into new files (at most ${MAX_OUTPUTS}), <name>-<first>-<last>.pdf next to the output: either every N pages, or explicit one-based page ranges. The PDF itself is unchanged.`,
      ),
      group: 'page-files',
      examples: [
        '{"op":"pdf_pages_split","ranges":[{"first":1,"last":2},{"first":3,"last":8}]}',
        '{"op":"pdf_pages_split","every":1}',
      ],
    },
    {
      tool: PDF_INFO_TOOL,
      group: 'document',
      examples: [
        '{"op":"pdf_metadata_set","title":"Annual report","authors":[{"name":"Ada Lovelace"}],"language":["en"]}',
        '{"op":"pdf_metadata_set","keywords":[],"description":""}',
      ],
    },
    {
      tool: PDF_METADATA_REMOVE_TOOL,
      group: 'document',
      examples: ['{"op":"pdf_metadata_remove"}'],
    },
    {
      // the app's text speaks of its confirmation and of not saving; a batch writes the file
      tool: written(
        PDF_REDACTION_TOOLS[0]!,
        'Permanently remove exact text: one unique occurrence on a one-based page (page and find), or several (targets). The result is reopened to check that no other text moved. Refuses a file with saved Redact marks (pdf_redactions_apply first) and a signed one. The edited PDF is written over the input unless --out names a copy.',
      ),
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
      };
    }),
  };
  return body;
}

/** An editor-only op the outside guide documents. */
export { PDF_WATERMARK_TOOL };

/** One op's usage line, as a rejection gives it. */
export function pdfOpUsage(op: PdfHeadlessOp): string {
  return `Usage: ${op.tool.name} ${signatureOf(op.tool.inputSchema as JsonSchema)} (fields: guide pdf ${op.group})`;
}
