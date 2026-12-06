// SPDX-License-Identifier: Apache-2.0
/**
 * The redaction tools' definitions, without the editor: the in-app executors
 * (text-executor.ts, redaction-executor.ts) and the headless ops of the command line
 * (src/headless/redact.ts) share them (docs/spec/pdf-agent.md, Command line and MCP).
 */
import type { AgentToolDef } from '@gladoffice/platform';
import { opTool, schema } from './op-schema';

export const PDF_REDACTION_TOOLS: readonly AgentToolDef[] = [
  {
    name: 'pdf_redact_text',
    description:
      'Permanently remove exact text from a page. One unique occurrence on a one-based page of the working PDF: page and find, or targets (a list of them) to redact several in one step with one confirmation. Refuses while the user has pending redaction marks (apply them with pdf_redactions_apply first) and on signed documents. Never saves or exports.',
    inputSchema: {
      type: 'object',
      properties: {
        page: schema.page,
        find: { type: 'string', minLength: 1, maxLength: 4096 },
        targets: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: {
            type: 'object',
            properties: {
              page: schema.page,
              find: { type: 'string', minLength: 1, maxLength: 4096 },
            },
            required: ['page', 'find'],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pdf_redact_selection',
    description:
      'Permanently remove only the exact user-captured text from the working PDF. Refuses ambiguous scopes, other pending redactions and signed documents. Never saves or exports.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

export const PDF_REDACT_AREA_TOOL = opTool(
  'pdf_redact_area',
  'Permanently remove everything inside rectangles of pages. Text, images and drawings go, as Redact area and Apply redactions do, all in one step with one confirmation. Refuses while the user has pending redaction marks (apply them with pdf_redactions_apply first) and on signed documents.',
  {
    areas: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: {
        type: 'object',
        properties: { page: schema.page, rect: schema.rect },
        required: ['page', 'rect'],
        additionalProperties: false,
      },
    },
  },
);

export const PDF_REDACTIONS_APPLY_TOOL = opTool(
  'pdf_redactions_apply',
  'Apply the redaction marks the user drew. As Apply redactions does, everything under them is permanently removed. rasterizePages also turns each redacted page into a picture (default false). Refuses when there are no marks and on signed documents.',
  { rasterizePages: { type: 'boolean' } },
  ['rasterizePages'],
);

export const SIGNED_REDACTION =
  'Redaction is not available on a signed PDF: it would break the signatures.';
export const PENDING_MARKS =
  'The PDF has pending redaction marks. Apply them with pdf_redactions_apply (after the user agrees) or ask the user to remove them, then redact the area.';
