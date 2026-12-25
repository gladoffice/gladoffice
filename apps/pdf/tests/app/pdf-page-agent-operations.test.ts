// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PDF_PAGE_TOOL_CATALOG, preparePdfPageOperation } from '@/app/ai/page-operation-catalog';

describe('PDF page agent preparation', () => {
  it('PDF page catalog declares only read, source-edit and unsaved-output tools', () => {
    const sharedToolShape: readonly {
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
    }[] = PDF_PAGE_TOOL_CATALOG;
    expect(sharedToolShape).toBe(PDF_PAGE_TOOL_CATALOG);
    expect(PDF_PAGE_TOOL_CATALOG.map((tool) => tool.name)).toEqual([
      'pdf_pages_list',
      'pdf_pages_rotate',
      'pdf_pages_delete',
      'pdf_pages_insert_blank',
      'pdf_pages_duplicate',
      'pdf_pages_reorder',
      'pdf_pages_reverse',
      'pdf_pages_resize',
      'pdf_pages_nup',
      'pdf_pages_split_grid',
    ]);
    expect(PDF_PAGE_TOOL_CATALOG.map(({ effect, permission }) => [effect, permission])).toEqual([
      ['read', 'copy'],
      ...Array.from({ length: 6 }, () => ['source-edit', 'assemble']),
      ['source-edit', 'modify'],
      ['new-document', 'copy'],
      ['new-document', 'copy'],
    ]);
    for (const tool of PDF_PAGE_TOOL_CATALOG) {
      expect(tool.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
      expect(tool.description.length).toBeGreaterThan(20);
      expect(Object.isFrozen(tool)).toBe(true);
      expect(Object.isFrozen(tool.inputSchema)).toBe(true);
    }
    expect(JSON.parse(JSON.stringify(PDF_PAGE_TOOL_CATALOG))).toEqual(PDF_PAGE_TOOL_CATALOG);
  });

  it.each([
    ['pdf_pages_list', { pages: [3, 1] }, { kind: 'list', indices: [2, 0] }],
    [
      'pdf_pages_rotate',
      { pages: [3, 1], quarterTurns: -1 },
      { kind: 'rotate', indices: [2, 0], quarterTurns: -1 },
    ],
    ['pdf_pages_delete', { pages: [2] }, { kind: 'delete', indices: [1] }],
    [
      'pdf_pages_insert_blank',
      { beforePage: 4, count: 2, paper: { width: 400, height: 600 } },
      { kind: 'insertBlank', index: 3, count: 2, size: { width: 400, height: 600 } },
    ],
    ['pdf_pages_duplicate', { pages: [3, 1] }, { kind: 'duplicate', indices: [0, 2] }],
    ['pdf_pages_reorder', { order: [3, 1, 2] }, { kind: 'reorder', order: [2, 0, 1] }],
    ['pdf_pages_reverse', {}, { kind: 'reverse' }],
    [
      'pdf_pages_resize',
      { paper: { width: 842, height: 595 } },
      { kind: 'resize', size: { width: 842, height: 595 } },
    ],
    [
      'pdf_pages_nup',
      { perSheet: 3, direction: 'vertical', separator: true },
      { kind: 'nup', options: { perSheet: 3, direction: 'vertical', separator: true } },
    ],
    ['pdf_pages_split_grid', { count: 9 }, { kind: 'splitGrid', count: 9 }],
  ])(
    'PDF page numbers normalize once for %s without reading the live selection',
    (name, input, operation) => {
      expect(preparePdfPageOperation(name as string, input, 3)).toEqual({ ok: true, operation });
    },
  );

  it.each([
    ['pdf_pages_rotate', {}],
    ['pdf_pages_rotate', { pages: [1], quarterTurns: 0 }],
    ['pdf_pages_rotate', { pages: [1], quarterTurns: '1' }],
    ['pdf_pages_rotate', { pages: [1], quarterTurns: 0.5 }],
    ['pdf_pages_rotate', { pages: [0], quarterTurns: 1 }],
    ['pdf_pages_rotate', { pages: [4], quarterTurns: 1 }],
    ['pdf_pages_rotate', { pages: [1, 1], quarterTurns: 1 }],
    ['pdf_pages_rotate', { pages: [], quarterTurns: 1 }],
    ['pdf_pages_rotate', { pages: [1], quarterTurns: 1, path: '/private.pdf' }],
    ['pdf_pages_list', { pages: null }],
    ['pdf_pages_list', { pages: [NaN] }],
    ['pdf_pages_list', { pages: [Infinity] }],
    ['pdf_pages_list', { pages: [1.5] }],
    ['pdf_pages_insert_blank', { beforePage: 5, count: 1, paper: { width: 400, height: 600 } }],
    ['pdf_pages_insert_blank', { beforePage: 1, count: 101, paper: { width: 400, height: 600 } }],
    ['pdf_pages_insert_blank', { beforePage: 1, count: 0, paper: { width: 400, height: 600 } }],
    ['pdf_pages_resize', { paper: { width: 0, height: 600 } }],
    ['pdf_pages_resize', { paper: { width: 14401, height: 600 } }],
    ['pdf_pages_resize', { paper: { width: Infinity, height: 600 } }],
    ['pdf_pages_resize', { paper: { width: 400 } }],
    ['pdf_pages_resize', { paper: { width: 400, height: 600, url: 'https://example.com' } }],
    ['pdf_pages_nup', { perSheet: 17, direction: 'horizontal', separator: false }],
    ['pdf_pages_nup', { perSheet: 2, direction: 'across', separator: false }],
    ['pdf_pages_nup', { perSheet: 2, direction: 'horizontal', separator: 'false' }],
    ['pdf_pages_split_grid', { count: 3 }],
    ['pdf_pages_reverse', { save: true }],
    ['pdf_pages_reverse', []],
    ['pdf_pages_reverse', null],
  ])('PDF page arguments reject malformed input for %s: %j', (name, input) => {
    expect(preparePdfPageOperation(name, input, 3)).toMatchObject({
      ok: false,
      error: { code: 'invalid-arguments' },
    });
  });

  it('PDF page deletion retains a page and reorder requires a full permutation', () => {
    for (const [name, input] of [
      ['pdf_pages_delete', { pages: [1, 2, 3] }],
      ['pdf_pages_reorder', { order: [1, 2] }],
      ['pdf_pages_reorder', { order: [1, 2, 2] }],
      ['pdf_pages_reorder', { order: [1, 2, 4] }],
    ] as const)
      expect(preparePdfPageOperation(name, input, 3).ok).toBe(false);
    expect(preparePdfPageOperation('pdf_pages_delete', { pages: [1] }, 1).ok).toBe(false);
  });

  it('PDF page preparation bounds arrays and rejects invalid document page counts', () => {
    const pages = Array.from({ length: 1001 }, (_, i) => i + 1);
    expect(preparePdfPageOperation('pdf_pages_list', { pages }, 1001).ok).toBe(false);
    for (const count of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
      expect(preparePdfPageOperation('pdf_pages_reverse', {}, count)).toMatchObject({
        ok: false,
        error: { code: 'invalid-document' },
      });
  });

  it('PDF page preparation rejects unsupported save and external-resource tools', () => {
    for (const name of [
      'pdf_pages_extract',
      'pdf_pages_split',
      'pdf_pages_combine',
      'save',
      'fetch',
      '__proto__',
    ])
      expect(preparePdfPageOperation(name, {}, 3)).toMatchObject({
        ok: false,
        error: { code: 'unknown-tool' },
      });
  });

  it('PDF page preparation neither mutates caller input nor shares mutable arrays', () => {
    const input = { pages: [3, 1] };
    const result = preparePdfPageOperation('pdf_pages_duplicate', input, 3);
    expect(input.pages).toEqual([3, 1]);
    input.pages[0] = 2;
    expect(result).toEqual({ ok: true, operation: { kind: 'duplicate', indices: [0, 2] } });
    const paper = { width: 400, height: 600 };
    const resized = preparePdfPageOperation('pdf_pages_resize', { paper }, 3);
    paper.width = 100;
    expect(resized).toEqual({
      ok: true,
      operation: { kind: 'resize', size: { width: 400, height: 600 } },
    });
  });

  it('PDF page schema validation does not treat inherited properties as supplied arguments', () => {
    const input = Object.create({ pages: [1], quarterTurns: 1 });
    expect(preparePdfPageOperation('pdf_pages_rotate', input, 3).ok).toBe(false);
  });

  it('PDF page validation errors do not echo rejected argument values', () => {
    const result = preparePdfPageOperation('pdf_pages_reverse', { path: 'private-sentinel' }, 3);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('private-sentinel');
  });

  it('PDF page preparation accepts engine dimension and layout boundaries', () => {
    expect(
      preparePdfPageOperation('pdf_pages_resize', { paper: { width: 0.5, height: 14400 } }, 3).ok,
    ).toBe(true);
    for (let perSheet = 2; perSheet <= 16; perSheet++)
      expect(
        preparePdfPageOperation(
          'pdf_pages_nup',
          { perSheet, direction: 'horizontal', separator: false },
          3,
        ).ok,
      ).toBe(true);
  });
});
