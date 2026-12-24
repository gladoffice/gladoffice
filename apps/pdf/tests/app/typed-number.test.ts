// SPDX-License-Identifier: Apache-2.0
// 1.500 typed into a field with a decimal comma (docs/spec/editors/pdf.md, Browser parity).
import '../engine/helpers/pdfium';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { formScriptPdf } from '../engine/helpers/formScriptFixture';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import { initI18n } from '@/app/i18n.svelte';
import { call, openAgent, send } from './helpers/agent-ops';
import { formActions } from '@/app/forms/formActions';
import { documentStore } from '@/app/stores/documentStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { readFields } from '@/engine/pdfium/forms';
import { applyPdfOps } from '@/headless/apply';

let agent: PdfAgentSurface | undefined;
beforeAll(() => initI18n());
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
});

const form = () =>
  formScriptPdf([
    { name: 'comma', format: 'AFNumber_Format(2, 2, 0, 0, "", true);' },
    { name: 'point', format: 'AFNumber_Format(2, 0, 0, 0, "", true);' },
    { name: 'text' },
  ]);
const value = (doc: PdfDocument, index: number) => readFields(doc, 0)[index]!.value;

it('a full stop typed before three digits groups thousands in a field with a decimal comma', async () => {
  await documentStore.getState().openBytes({ name: 'form.pdf', bytes: form() });
  const typed = async (index: number, text: string) => {
    expect(await formActions.setValue(0, index, text)).toBe(true);
    return value(documentStore.getState().doc!, index);
  };
  expect(await typed(0, '1.500')).toBe('1500');
  expect(await typed(0, '-12.500 €')).toBe('-12500 €');
  for (const same of ['1.5', '0.500', '1.500,25', '1.234.567', '1500.250', '24.12.2026'])
    expect(await typed(0, same)).toBe(same);
  expect(await typed(1, '1.500')).toBe('1.500');
  expect(await typed(2, '1.500')).toBe('1.500');
});

it('the assistant and the command line give a number as a number, and a text as typed', async () => {
  const bytes = form();
  agent = await openAgent(bytes);
  for (const [given, stored] of [
    ['12.125', '12125'],
    [12.125, '12.125'],
    [1500, '1500'],
  ] as const) {
    const op = { page: 1, fieldIndex: 0, name: 'comma', value: given };
    const result = await applyPdfOps(bytes, [{ op: 'pdf_fields_set', ...op }], {
      readFile: () => bytes,
    });
    if (!result.ok) throw new Error(result.failure.error);
    const doc = await PdfDocument.open(result.bytes!);
    expect(value(doc, 0)).toBe(stored);
    doc.dispose();
    expect(await send(agent, `run ${given}`, [call('pdf_fields_set', op)])).toMatchObject([
      { ok: true },
    ]);
    expect(value(documentStore.getState().doc!, 0)).toBe(stored);
  }
});
