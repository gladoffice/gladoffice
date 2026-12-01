// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF ops a file takes without the editor (docs/spec/pdf-agent.md, Command line and
 * MCP): the in-app tools of the same name, with their own schemas (app/ai/*-tools,
 * form-fill.ts, page-operation-catalog.ts). Only `pdf_pages_insert_file` changes a field:
 * it takes a PDF `file` path where the app takes a Send attachment, and extract and split
 * write files where the app opens tabs.
 */
import type { AgentToolDef } from '@gladoffice/platform';
import { isLang } from '@gladoffice/i18n';
import { signatureOf, type JsonSchema, type OpCatalogBody } from '@gladoffice/platform/op-catalog';
import {
  PDF_FIELDS_FLATTEN_TOOL,
  PDF_FIELDS_RESET_TOOL,
  PDF_FIELDS_SET_TOOL,
} from '../app/ai/form-fill';
import { PDF_PAGE_TOOL_CATALOG } from '../app/ai/page-operation-catalog';
import { PDF_WATERMARK_TOOL } from '../app/ai/op-schema';
import {
  MAX_OUTPUTS,
  PDF_PAGES_EXTRACT_TOOL,
  PDF_PAGES_INSERT_FILE_TOOL,
  PDF_PAGES_SPLIT_TOOL,
} from '../app/ai/page-file-tools';

export type PdfOpGroup = 'forms' | 'pages' | 'page-files';

export interface PdfHeadlessOp {
  tool: AgentToolDef;
  group: PdfOpGroup;
  examples: string[];
}

const GROUP_SUMMARY: Record<PdfOpGroup, string> = {
  forms: 'fill, reset and flatten form fields',
  pages: 'rotate, delete and reorder pages',
  'page-files': 'insert pages of another PDF (merge), extract pages and split into files',
};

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
        'Copy the listed pages, in the given order, into one new PDF written as <name>-pages.pdf next to the output. The PDF itself is unchanged; delete pages separately when asked to move them.',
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

/** An editor-only op the outside guide documents and the exact label the PDF editor uses. */
export { PDF_WATERMARK_TOOL };

export async function pdfWatermarkLabel(lang: string): Promise<string | undefined> {
  if (!isLang(lang) || lang === 'en') return undefined;
  const { default: labels } = await import(`../locales/${lang}.ts`);
  return labels['ribbon.layout.watermark'];
}

/** One op's usage line, as a rejection gives it. */
export function pdfOpUsage(op: PdfHeadlessOp): string {
  return `Usage: ${op.tool.name} ${signatureOf(op.tool.inputSchema as JsonSchema)} (fields: guide pdf ${op.group})`;
}
