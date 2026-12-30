// SPDX-License-Identifier: Apache-2.0
// A signed source edited without the editor (docs/spec/pdf-agent.md, Command line and MCP:
// "a signed source is saved incrementally, as in the app").
import { expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { signed, withDoc } from './helpers/headless';
import { readAnnotations } from '@/engine/pdfium/annots';
import { verifySignatures } from '@/engine/sign';
import { en } from '@/locales/en';
import { applyPdfOps } from '@/headless/apply';

const env = { readFile: () => new Uint8Array() };

it('pdf apply saves a signed source incrementally, so its signature still verifies', async () => {
  const source = await signed();
  const result = await applyPdfOps(
    source,
    [
      {
        op: 'pdf_notes_add',
        page: 1,
        rect: { left: 500, bottom: 700, right: 520, top: 720 },
        contents: 'Checked after signing',
      },
    ],
    env,
  );
  expect(result).toMatchObject({
    ok: true,
    warnings: [{ code: 'save_notice', message: en['app.signedSaveKeeps'] }],
  });
  const bytes = (result as { bytes: Uint8Array }).bytes;
  expect(bytes.length).toBeGreaterThan(source.length);
  expect(Buffer.from(bytes.subarray(0, source.length)).equals(Buffer.from(source))).toBe(true);
  await withDoc(bytes, (doc) => {
    expect(readAnnotations(doc, 0).map((note) => note.contents)).toContain('Checked after signing');
    const [report] = verifySignatures(doc, bytes);
    expect(report).toMatchObject({ intact: true, coversWholeDocument: false });
  });
});
