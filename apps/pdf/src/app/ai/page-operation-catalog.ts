// SPDX-License-Identifier: Apache-2.0
import { unknownFieldMessage } from '@gladoffice/platform/op-catalog';
import type { GridCount } from '../../engine/pdfdoc/page-tools-grid';
import type { NupOptions } from '../../engine/pdfdoc/page-tools-layout';
import type { PaperSize } from '../../engine/pdfdoc/page-tools-size';

/** Preparation only. A phase 9b executor must use the guarded manual authorities. */
export type PdfPageOperation =
  | { kind: 'list'; indices: number[] }
  | { kind: 'rotate'; indices: number[]; quarterTurns: number }
  | { kind: 'delete'; indices: number[] }
  | { kind: 'insertBlank'; index: number; count: number; size: PaperSize }
  | { kind: 'duplicate'; indices: number[] }
  | { kind: 'reorder'; order: number[] }
  | { kind: 'reverse' }
  | { kind: 'resize'; size: PaperSize }
  | { kind: 'nup'; options: NupOptions }
  | { kind: 'splitGrid'; count: GridCount };

interface PdfPageToolInputs {
  pdf_pages_list: { pages: number[] };
  pdf_pages_rotate: { pages: number[]; quarterTurns: -3 | -2 | -1 | 1 | 2 | 3 };
  pdf_pages_delete: { pages: number[] };
  pdf_pages_insert_blank: { beforePage: number; count: number; paper: PaperSize };
  pdf_pages_duplicate: { pages: number[] };
  pdf_pages_reorder: { order: number[] };
  pdf_pages_reverse: Record<string, never>;
  pdf_pages_resize: { paper: PaperSize };
  pdf_pages_nup: NupOptions;
  pdf_pages_split_grid: { count: GridCount };
}

type PdfPageToolName = keyof PdfPageToolInputs;
type PdfPageToolEffect = 'read' | 'source-edit' | 'new-document';

type Schema = {
  type: 'object' | 'array' | 'integer' | 'number' | 'string' | 'boolean';
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: false;
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  minimum?: number;
  exclusiveMinimum?: number;
  maximum?: number;
  enum?: readonly (string | number | boolean)[];
  description?: string;
};

/** name/description/inputSchema are structurally compatible with AgentToolDef. */
interface PdfPageToolDefinition {
  name: PdfPageToolName;
  description: string;
  inputSchema: Schema;
  effect: PdfPageToolEffect;
  permission: 'modify' | 'copy' | 'assemble';
}

export const MAX_PAGE_ARGUMENTS = 1000;
const pages: Schema = {
  type: 'array',
  items: { type: 'integer', minimum: 1, description: '1-based page number' },
  minItems: 1,
  maxItems: MAX_PAGE_ARGUMENTS,
  uniqueItems: true,
};
const dimension: Schema = {
  type: 'number',
  exclusiveMinimum: 0,
  maximum: 14400,
  description: 'PDF points',
};
const paper: Schema = {
  type: 'object',
  properties: { width: dimension, height: dimension },
  required: ['width', 'height'],
  additionalProperties: false,
};

function tool(
  name: PdfPageToolName,
  description: string,
  effect: PdfPageToolEffect,
  properties: Record<string, Schema>,
): PdfPageToolDefinition {
  return {
    name,
    description,
    effect,
    // as the page buttons: a new page size changes the content (docs/spec/editors/pdf.md)
    permission:
      effect !== 'source-edit' ? 'copy' : name === 'pdf_pages_resize' ? 'modify' : 'assemble',
    inputSchema: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  };
}

function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

export const PDF_PAGE_TOOL_CATALOG: readonly PdfPageToolDefinition[] = freeze([
  tool(
    'pdf_pages_list',
    'Read dimensions and rotation of explicit one-based pages; no document text.',
    'read',
    { pages },
  ),
  tool(
    'pdf_pages_rotate',
    'Rotate explicit one-based pages by nonzero clockwise quarter turns; negative turns rotate counterclockwise.',
    'source-edit',
    {
      pages,
      quarterTurns: {
        type: 'integer',
        enum: [-3, -2, -1, 1, 2, 3],
        description: 'Quarter turns of 90 degrees, clockwise; negative turns counterclockwise.',
      },
    },
  ),
  tool(
    'pdf_pages_delete',
    'Delete explicit one-based pages, retaining at least one page in the document.',
    'source-edit',
    { pages },
  ),
  tool(
    'pdf_pages_insert_blank',
    'Insert blank pages before a one-based page; pageCount + 1 appends. Paper dimensions are PDF points.',
    'source-edit',
    {
      beforePage: { type: 'integer', minimum: 1, description: '1-based page' },
      count: { type: 'integer', minimum: 1, maximum: 100, description: 'pages to insert' },
      paper,
    },
  ),
  tool(
    'pdf_pages_duplicate',
    'Duplicate explicit one-based pages in source order, immediately after the last selected page.',
    'source-edit',
    { pages },
  ),
  tool(
    'pdf_pages_reorder',
    'Reorder all current pages using a complete permutation of one-based page numbers.',
    'source-edit',
    {
      order: {
        ...pages,
        description: 'Every page number once, in the new order (one-based).',
      },
    },
  ),
  tool(
    'pdf_pages_reverse',
    'Reverse every page in the current document as one undoable source edit.',
    'source-edit',
    {},
  ),
  tool(
    'pdf_pages_resize',
    'Fit every page to the given displayed paper dimensions in PDF points, preserving vector content.',
    'source-edit',
    { paper },
  ),
  tool(
    'pdf_pages_nup',
    'Compose all pages into a new unsaved PDF tab. The source is unchanged; never save or download.',
    'new-document',
    {
      perSheet: { type: 'integer', minimum: 2, maximum: 16, description: 'pages per sheet' },
      direction: { type: 'string', enum: ['horizontal', 'vertical'] },
      separator: { type: 'boolean' },
    },
  ),
  tool(
    'pdf_pages_split_grid',
    'Split every page into cells in a new unsaved PDF tab. 2, 4 or 9 cells; the source is unchanged; never save or download.',
    'new-document',
    {
      count: { type: 'integer', enum: [2, 4, 9] },
    },
  ),
]);

type PdfPagePreparation =
  | { ok: true; operation: PdfPageOperation }
  | {
      ok: false;
      error: { code: 'unknown-tool' | 'invalid-arguments' | 'invalid-document'; message: string };
    };

function record(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Validate only our fixed schemas; never evaluate a schema supplied by the model. */
function violation(value: unknown, schema: Schema, path: string): string | undefined {
  if (schema.type === 'object') {
    if (!record(value)) return `${path} must be an object`;
    const properties = schema.properties ?? {};
    const unknown = Object.keys(value).find((key) => !Object.hasOwn(properties, key));
    // the root `input` is the op itself: its fields are named bare
    if (unknown !== undefined)
      return unknownFieldMessage(unknown, Object.keys(properties), path.replace(/^input\.?/, ''));
    for (const key of schema.required ?? [])
      if (!Object.hasOwn(value, key)) return `${path}.${key} is required`;
    for (const [key, child] of Object.entries(properties)) {
      const error = violation(value[key], child, `${path}.${key}`);
      if (error) return error;
    }
    return;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) return `${path} must be an array`;
    if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity))
      return `${path} has an invalid number of entries`;
    if (schema.uniqueItems && new Set(value).size !== value.length)
      return `${path} must contain unique entries`;
    for (let i = 0; i < value.length; i++) {
      const error = schema.items && violation(value[i], schema.items, `${path}[${i}]`);
      if (error) return error;
    }
    return;
  }
  if (schema.type === 'number' || schema.type === 'integer') {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      (schema.type === 'integer' && !Number.isSafeInteger(value))
    )
      return `${path} must be a finite ${schema.type}`;
    if (
      (schema.minimum !== undefined && value < schema.minimum) ||
      (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) ||
      (schema.maximum !== undefined && value > schema.maximum)
    )
      return `${path} is outside the allowed range`;
  } else if (typeof value !== schema.type) return `${path} must be a ${schema.type}`;
  if (schema.enum && !schema.enum.some((option) => option === value))
    return `${path} is not an allowed value`;
}

/** Pure decode: no selection/store access, engine mutation, provider or file I/O. */
export function preparePdfPageOperation(
  name: string,
  input: unknown,
  pageCount: number,
): PdfPagePreparation {
  const definition = PDF_PAGE_TOOL_CATALOG.find((entry) => entry.name === name);
  if (!definition)
    return { ok: false, error: { code: 'unknown-tool', message: 'Unknown PDF page tool' } };
  // a new PDF has no pages until blank ones are inserted (pdf-agent.md, A new PDF)
  if (!Number.isSafeInteger(pageCount) || pageCount < (name === 'pdf_pages_insert_blank' ? 0 : 1))
    return {
      ok: false,
      error: { code: 'invalid-document', message: 'The document has no valid page count' },
    };
  const invalid = (message: string): PdfPagePreparation => ({
    ok: false,
    error: { code: 'invalid-arguments', message },
  });
  const error = violation(input, definition.inputSchema, 'input');
  if (error) return invalid(error);
  // The fixed schema above checks every property before this typed dispatch.
  const args = input as PdfPageToolInputs[PdfPageToolName];
  const suppliedPages = 'pages' in args ? args.pages : 'order' in args ? args.order : undefined;
  if (Array.isArray(suppliedPages) && suppliedPages.some((page: number) => page > pageCount))
    return invalid('A page number exceeds the captured document page count');
  const success = (operation: PdfPageOperation): PdfPagePreparation => ({ ok: true, operation });
  switch (definition.name) {
    case 'pdf_pages_list':
      return success({
        kind: 'list',
        indices: (args as PdfPageToolInputs['pdf_pages_list']).pages.map((page) => page - 1),
      });
    case 'pdf_pages_rotate': {
      const { pages, quarterTurns } = args as PdfPageToolInputs['pdf_pages_rotate'];
      return success({ kind: 'rotate', indices: pages.map((page) => page - 1), quarterTurns });
    }
    case 'pdf_pages_delete': {
      const { pages } = args as PdfPageToolInputs['pdf_pages_delete'];
      if (pages.length >= pageCount) return invalid('At least one page must remain');
      return success({ kind: 'delete', indices: pages.map((page) => page - 1) });
    }
    case 'pdf_pages_insert_blank': {
      const { beforePage, count, paper } = args as PdfPageToolInputs['pdf_pages_insert_blank'];
      if (beforePage > pageCount + 1)
        return invalid('The insertion position exceeds the end of the document');
      return success({ kind: 'insertBlank', index: beforePage - 1, count, size: { ...paper } });
    }
    case 'pdf_pages_duplicate':
      return success({
        kind: 'duplicate',
        indices: (args as PdfPageToolInputs['pdf_pages_duplicate']).pages
          .map((page) => page - 1)
          .sort((a, b) => a - b),
      });
    case 'pdf_pages_reorder': {
      const { order } = args as PdfPageToolInputs['pdf_pages_reorder'];
      if (order.length !== pageCount)
        return invalid('The order must include every current page exactly once');
      return success({ kind: 'reorder', order: order.map((page) => page - 1) });
    }
    case 'pdf_pages_reverse':
      return success({ kind: 'reverse' });
    case 'pdf_pages_resize':
      return success({
        kind: 'resize',
        size: { ...(args as PdfPageToolInputs['pdf_pages_resize']).paper },
      });
    case 'pdf_pages_nup':
      return success({ kind: 'nup', options: { ...(args as NupOptions) } });
    case 'pdf_pages_split_grid':
      return success({
        kind: 'splitGrid',
        count: (args as PdfPageToolInputs['pdf_pages_split_grid']).count,
      });
  }
}
