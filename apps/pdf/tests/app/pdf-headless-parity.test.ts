// SPDX-License-Identifier: Apache-2.0
// The command line's PDF ops against the in-app PDF agent's tools (docs/spec/pdf-agent.md,
// Command line and MCP): same names, same fields, one documented substitution (a `file` path
// for a Send attachment).
import { describe, expect, it } from 'vitest';
import { PDF_DOCUMENT_TOOLS } from '@/app/ai/document-executor';
import { PDF_OPS } from '@/app/ai/op-catalog';
import { PDF_PAGE_TOOL_CATALOG } from '@/app/ai/page-operation-catalog';
import { PDF_REDACTION_TOOLS } from '@/app/ai/redaction-tools';
import { pdfHeadlessOps, pdfOpCatalogBody } from '@/headless/catalog';

type Schema = { properties: Record<string, unknown>; required: string[] };

const inApp = new Map<string, Schema>([
  ...PDF_PAGE_TOOL_CATALOG.map((t) => [t.name, t.inputSchema as unknown as Schema] as const),
  ...PDF_DOCUMENT_TOOLS.map((d) => [d.tool.name, d.tool.inputSchema as Schema] as const),
  ...PDF_OPS.map((op) => [op.tool.name, op.tool.inputSchema as Schema] as const),
  ...PDF_REDACTION_TOOLS.map((t) => [t.name, t.inputSchema as Schema] as const),
]);

describe('PDF headless ops', () => {
  it("the headless PDF ops have the in-app tools' names and fields", () => {
    for (const { tool } of pdfHeadlessOps()) {
      const own = inApp.get(tool.name);
      expect(own, tool.name).toBeDefined();
      const headless = tool.inputSchema as Schema;
      if (own!.properties.attachment) {
        // a file path where the app takes a Send attachment
        const { file, ...rest } = headless.properties;
        const { attachment: _attachment, ...app } = own!.properties;
        expect(file).toMatchObject({ type: 'string' });
        expect(rest).toEqual(app);
        expect(headless.required).toEqual(
          own!.required.map((key) => (key === 'attachment' ? 'file' : key)),
        );
      } else expect(headless, tool.name).toEqual(own);
    }
    const body = pdfOpCatalogBody();
    expect(body.groups.map((g) => g.name)).toEqual([
      'forms',
      'pages',
      'page-files',
      'markup',
      'signature',
      'decoration',
      'document',
      'redaction',
    ]);
    expect(body.ops.every((op) => op.examples?.length)).toBe(true);
    // the former headless names stay accepted
    expect(body.ops.find((op) => op.op === 'pdf_watermark_add')).toMatchObject({
      aliases: ['pdf_pages_add_watermark'],
      fieldAliases: { fontSizePt: 'size' },
    });
    expect(body.ops.find((op) => op.op === 'pdf_page_numbers_add')).toMatchObject({
      aliases: ['pdf_pages_add_numbers'],
      fieldAliases: { fontSizePt: 'size', marginPt: 'margin' },
    });
  });

  it('the headless PDF ops need the permissions the in-app tools need', () => {
    const needs = new Map<string, readonly string[]>([
      ...PDF_PAGE_TOOL_CATALOG.map((t): [string, string[]] => [t.name, [t.permission]]),
      ...PDF_DOCUMENT_TOOLS.map((d): [string, string[]] => [d.tool.name, [d.permission]]),
      ...PDF_OPS.map((op): [string, readonly string[]] => [op.tool.name, op.needs]),
      // the surface's own entry (agent-surface.ts)
      [PDF_REDACTION_TOOLS[0]!.name, ['modify', 'copy']],
    ]);
    for (const op of pdfHeadlessOps())
      expect([...op.needs].sort(), op.tool.name).toEqual(
        [...(needs.get(op.tool.name) ?? [])].sort(),
      );
  });
});
