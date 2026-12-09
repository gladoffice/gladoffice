// SPDX-License-Identifier: Apache-2.0
// Reverse parity for the PDF assistant (docs/spec/agent-editors.md, Headless parity): every
// tool it offers runs headless (`@gladoffice/pdf/headless`), has a headless twin, or is a gap
// with its reason in packages/cli/tests/headless-parity.json, whose test checks the twins and
// that every listed gap is still one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pdfAgentToolDefs, pdfAgentToolNames } from '../../src/app/ai/agent-surface';
import { pdfHeadlessOps } from '../../src/headless/catalog';

const parity = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '../../../../packages/cli/tests/headless-parity.json'),
    'utf8',
  ),
) as {
  same: Record<string, string>;
  gaps: Record<string, string>;
  appGaps: Record<string, string>;
};

describe('PDF headless parity', () => {
  it('every PDF assistant tool runs headless, has a headless twin or is a listed gap', () => {
    const headless = new Set(pdfHeadlessOps().map((op) => op.tool.name));
    const names = pdfAgentToolNames();
    const listed = (name: string) => parity.same[`pdf:${name}`] || parity.gaps[`pdf:${name}`];
    expect(names.filter((name) => !headless.has(name) && !listed(name))).toEqual([]);
    // every pdf entry names a tool the assistant still has
    const keys = [...Object.keys(parity.same), ...Object.keys(parity.gaps)]
      .filter((key) => key.startsWith('pdf:'))
      .map((key) => key.slice(4));
    expect(keys.filter((name) => !names.includes(name))).toEqual([]);
  });

  it('a headless PDF op takes every field its assistant tool takes', () => {
    const fields = (schema: unknown) =>
      Object.keys((schema as { properties?: object }).properties ?? {});
    const headless = new Map(pdfHeadlessOps().map((op) => [op.tool.name, op.tool.inputSchema]));
    const narrowed = pdfAgentToolDefs()
      .filter((tool) => headless.has(tool.name))
      .flatMap((tool) => {
        // a Send attachment is a file path headless
        const own = new Set(
          fields(headless.get(tool.name)).map((f) => (f === 'file' ? 'attachment' : f)),
        );
        return fields(tool.inputSchema)
          .filter((field) => !own.has(field))
          .map((field) => `${tool.name}.${field}`);
      });
    expect(narrowed).toEqual([]);
  });

  it('every headless PDF op is a PDF assistant tool or a listed app gap', () => {
    const names = new Set(pdfAgentToolNames());
    const only = pdfHeadlessOps()
      .map((op) => `pdf:${op.tool.name}`)
      .filter((key) => !names.has(key.slice(4)));
    expect(only.filter((key) => !parity.appGaps[key])).toEqual([]);
    const listed = Object.keys(parity.appGaps).filter((key) => key.startsWith('pdf:'));
    expect(listed.filter((key) => !only.includes(key))).toEqual([]);
  });
});
