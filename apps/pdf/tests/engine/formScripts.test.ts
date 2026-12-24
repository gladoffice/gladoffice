// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it } from 'vitest';
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import './helpers/pdfium';
import { encryptFixture } from './helpers/fixtures';
import { formScriptPdf, SAMPLE_FIELDS } from './helpers/formScriptFixture';
import { PdfDocument } from '@/engine/pdfium/document';
import { allFields } from '@/engine/pdfium/forms';
import { evaluateFormScript, rangeAlert, type FormScriptRequest } from '@/engine/forms/sandbox';
import {
  calculationOrder,
  commitFieldValue,
  readFormScripts,
  runCalculations,
} from '@/engine/forms/scripts';
import type { FormScriptRunner } from '@/engine/forms/scriptRunner';

let quickjs: QuickJSWASMModule;
let run: FormScriptRunner;
beforeAll(async () => {
  quickjs = await newQuickJSWASMModuleFromVariant(releaseSync);
  run = async (req) => evaluateFormScript(quickjs, req);
});

const values = (doc: PdfDocument) =>
  Object.fromEntries(allFields(doc).map(({ field }) => [field.name, field.value]));
const widgetOf = (doc: PdfDocument, name: string) =>
  allFields(doc).find((f) => f.field.name === name)!;
const req = (script: string, extra: Partial<FormScriptRequest> = {}): FormScriptRequest => ({
  event: 'Calculate',
  script,
  target: 't',
  value: '',
  fields: { t: { value: '', type: 'text' }, x: { value: '4', type: 'text' } },
  ...extra,
});

describe('form script sandbox', () => {
  it('provides the Acrobat basics and nothing from the host', () => {
    expect(
      evaluateFormScript(quickjs, req('event.value = this.getField("x").value * 3;')).value,
    ).toBe('12');
    expect(evaluateFormScript(quickjs, req('event.value = 0.1 + 0.2;')).value).toBe('0.3');
    expect(
      evaluateFormScript(
        quickjs,
        req('event.value = util.printf("%.2f|%,1.1f|%,2.2f|%05d", 1234.5, 1234.5, 1234.5, -42);'),
      ).value,
    ).toBe('1,234.50|1234.5|1.234,50|-0042');
    expect(
      evaluateFormScript(
        quickjs,
        req(
          'event.value = [typeof fetch, typeof require, typeof process, typeof XMLHttpRequest, typeof importScripts].join();',
        ),
      ).value,
    ).toBe('undefined,undefined,undefined,undefined,undefined');
    const written = evaluateFormScript(
      quickjs,
      req('this.getField("x").value = 7; app.alert("hi");'),
    );
    expect(written.writes).toEqual({ x: '7' });
    expect(written.alerts).toEqual(['hi']);
  });

  it('a decimal comma counts as one, and a comma that groups thousands does not', () => {
    const total = (op: string, a: string, b: string, decimalComma?: true) =>
      evaluateFormScript(
        quickjs,
        req(`AFSimple_Calculate("${op}", new Array("a", "b"));`, {
          fields: {
            t: { value: '', type: 'text' },
            a: { value: a, type: 'text', decimalComma },
            b: { value: b, type: 'text', decimalComma },
          },
        }),
      ).value;
    expect(total('PRD', '12,50', '2')).toBe('25');
    expect(total('SUM', '12,50', '1,50')).toBe('14');
    expect(total('SUM', '-0,500', '1')).toBe('0.5');
    // both marks: the last one is the decimal mark
    expect(total('SUM', '1.234,56', '1')).toBe('1235.56');
    expect(total('SUM', '1,234.56', '1')).toBe('1235.56');
    expect(total('SUM', '1.234.567,5', '1')).toBe('1234568.5');
    // French groups with a (narrow) no-break space
    expect(total('SUM', '1\u202f234,50', '1\u00a0000')).toBe('2234.5');
    // three digits after a lone comma: thousands, unless the field's format has a decimal comma
    expect(total('SUM', '1,234', '1,234,567')).toBe('1235801');
    expect(total('SUM', '1,234', '1', true)).toBe('2.234');
    // a mark that repeats groups, in India by two
    expect(total('SUM', '12,34,567', '1.234.567')).toBe('2469134');
  });

  it('an amount is read with its currency, percent sign, spaces, apostrophes and minus', () => {
    const sum = (a: string, decimalComma?: true, type = 'text') =>
      evaluateFormScript(
        quickjs,
        req('AFSimple_Calculate("SUM", new Array("a", "b"));', {
          fields: {
            t: { value: '', type: 'text' },
            a: { value: a, type: type as 'text', decimalComma },
            b: { value: '1', type: 'text' },
          },
        }),
      ).value;
    for (const [typed, total] of [
      ["1'234.50", '1235.5'],
      ['CHF 1\u2019234.50', '1235.5'],
      ['12,50 €', '13.5'],
      ['€\u00a012,50', '13.5'],
      ['$1,234.50', '1235.5'],
      ['$.50', '1.5'],
      ['50 %', '51'],
      ['1\u2009234,50 kr.', '1235.5'],
      ['Rs.500', '501'],
      // the minus sign, before the currency too, and one after the amount
      ['\u221212,50', '-11.5'],
      ['-€12,50', '-11.5'],
      ['12,50-', '-11.5'],
      ['50,- €', '51'],
      ['1.500,- €', '1501'],
      ['1e-7', '1.0000001'],
      // no digit counts as 0, as in PDF.js
      ['', '1'],
      ['none', '1'],
      // digits that are no one amount leave the total empty
      ['12.05.2024', ''],
      ['3 x 4', ''],
      ['(12,50)', ''],
    ])
      expect([typed, sum(typed!)]).toEqual([typed, total]);
    expect(sum('1.234 €', true)).toBe('2.234');
    // the name of a ticked box is no amount
    expect(sum('Choice1', undefined, 'checkbox')).toBe('1');
  });

  it('event.value is a number in a field whose format has a decimal comma', () => {
    const own = (script: string, value: string, event: 'Validate' | 'Calculate') =>
      evaluateFormScript(
        quickjs,
        req(script, {
          event,
          value,
          fields: { t: { value, type: 'text', decimalComma: true } },
        }),
      );
    const limit = 'if (event.value > 100) event.rc = false;';
    expect(own(limit, '150,50', 'Validate').rc).toBe(false);
    expect(own(limit, '99,50', 'Validate').rc).toBe(true);
    expect(own('event.value = event.value * 2;', '12,50', 'Calculate').value).toBe('25');
    // a script that leaves it alone leaves the text alone
    expect(own('', '12,50', 'Calculate').value).toBe('12,50');
  });

  it('a script and a range check read a field whose format has a decimal comma', () => {
    const fields = {
      t: { value: '', type: 'text' as const, decimalComma: true as const },
      x: { value: '12,50', type: 'text' as const, decimalComma: true as const },
    };
    const script = 'event.value = this.getField("x").value * 2;';
    expect(evaluateFormScript(quickjs, req(script, { fields })).value).toBe('25');
    const inRange = (value: string) =>
      evaluateFormScript(
        quickjs,
        req('AFRange_Validate(true, 0, true, 100);', { event: 'Validate', value, fields }),
      ).rc;
    expect(inRange('12,50')).toBe(true);
    expect(inRange('99,999')).toBe(true);
    expect(inRange('100,5')).toBe(false);
  });

  it('a validation script sees the typed text', () => {
    const zip = (value: string) =>
      evaluateFormScript(
        quickjs,
        req('event.rc = /^\\d{5}$/.test(event.value);', { event: 'Validate', value }),
      ).rc;
    expect(zip('02108')).toBe(true);
    expect(zip('2108')).toBe(false);
    expect(
      evaluateFormScript(
        quickjs,
        req('app.alert(event.value);', { event: 'Validate', value: '12345678901234567890' }),
      ).alerts,
    ).toEqual(['12345678901234567890']);
  });

  it('stops runaway scripts and reports errors instead of throwing', () => {
    const started = Date.now();
    const loop = evaluateFormScript(quickjs, req('while (true) {}'), {
      memoryBytes: 16 << 20,
      stackBytes: 512 << 10,
      timeMs: 200,
      maxScriptLength: 1000,
    });
    expect(loop.error).toMatch(/interrupted/);
    // Hang guard: the 200 ms limit ends the loop; without it the loop never ends
    expect(Date.now() - started).toBeLessThan(5000);
    expect(
      evaluateFormScript(quickjs, req('var a = []; while (true) a.push(new Array(1e5).fill(1));'))
        .error,
    ).toMatch(/memory/);
    expect(
      evaluateFormScript(quickjs, req('function f() { return f(); } f();')).error,
    ).toBeTruthy();
    expect(evaluateFormScript(quickjs, req('throw new Error("nope")')).error).toContain('nope');
    expect(evaluateFormScript(quickjs, req('x'.repeat(100_000))).error).toMatch(/too long/);
  });
});

describe('form calculations and validation', () => {
  it('reads field scripts and the /CO order', async () => {
    const doc = await PdfDocument.open(formScriptPdf(SAMPLE_FIELDS, ['total', 'double']));
    const form = readFormScripts(doc);
    expect(form.hasScripts).toBe(true);
    expect(form.byName.get('total')?.calculate).toContain('AFSimple_Calculate');
    expect(form.byName.get('age')?.validate).toContain('AFRange_Validate');
    expect(calculationOrder(doc).map((n) => form.fields.get(n)?.name)).toEqual(['total', 'double']);
    doc.dispose();
  });

  it('recalculates dependants in /CO order and keeps the results after saving', async () => {
    const doc = await PdfDocument.open(formScriptPdf(SAMPLE_FIELDS, ['total', 'double']));
    const a = widgetOf(doc, 'a');
    const out = await commitFieldValue(doc, a.pageIndex, a.field.index, '10', run);
    expect(out).toMatchObject({ accepted: true, errors: [], changed: ['total', 'double'] });
    expect(values(doc)).toMatchObject({ a: '10', total: '13', double: '26' });
    const reopened = await PdfDocument.open(doc.save());
    expect(values(reopened)).toMatchObject({ a: '10', total: '13', double: '26' });
    reopened.dispose();
    doc.dispose();
  });

  it('reads the decimal comma from the format of a field', async () => {
    const doc = await PdfDocument.open(
      formScriptPdf([
        { name: 'a', value: '1,234', format: 'AFNumber_Format(3, 2, 0, 0, "", true);' },
        { name: 'b', value: '1,234', format: 'AFNumber_Format(2, 0, 0, 0, "", true);' },
        { name: 'total', calculate: 'AFSimple_Calculate("SUM", new Array("a", "b"));' },
      ]),
    );
    await runCalculations(doc, run);
    expect(values(doc).total).toBe('1235.234');
    doc.dispose();
  });

  it('honours the document order even when it is not the dependency order', async () => {
    const doc = await PdfDocument.open(formScriptPdf(SAMPLE_FIELDS, ['double', 'total']));
    const a = widgetOf(doc, 'a');
    await commitFieldValue(doc, a.pageIndex, a.field.index, '10', run);
    // `double` ran first, against the old (empty) total — as Acrobat does.
    expect(values(doc)).toMatchObject({ total: '13', double: '0' });
    doc.dispose();
  });

  it('falls back to page order without /CO', async () => {
    const doc = await PdfDocument.open(formScriptPdf(SAMPLE_FIELDS));
    await runCalculations(doc, run);
    expect(values(doc)).toMatchObject({ total: '5', double: '10' });
    doc.dispose();
  });

  it('rejects values that fail validation without touching the document', async () => {
    const doc = await PdfDocument.open(formScriptPdf(SAMPLE_FIELDS, ['total', 'double']));
    const age = widgetOf(doc, 'age');
    const before = doc.save();
    const rejected = await commitFieldValue(doc, age.pageIndex, age.field.index, '150', run);
    expect(rejected.accepted).toBe(false);
    expect(rangeAlert(rejected.rejection![0]!)).toEqual({ min: 0, max: 120 });
    expect(values(doc).age).toBe('');
    expect(doc.save()).toEqual(before);
    const accepted = await commitFieldValue(doc, age.pageIndex, age.field.index, '30', run);
    expect(accepted.accepted).toBe(true);
    expect(values(doc).age).toBe('30');
    doc.dispose();
  });

  it('reports a failing calculation and still runs the others', async () => {
    const doc = await PdfDocument.open(
      formScriptPdf([
        { name: 'a', value: '1' },
        { name: 'broken', calculate: 'while (true) {}' },
        { name: 'total', calculate: 'AFSimple_Calculate("SUM", "a");' },
      ]),
    );
    const slow: FormScriptRunner = async (r) =>
      evaluateFormScript(quickjs, r, {
        memoryBytes: 16 << 20,
        stackBytes: 512 << 10,
        timeMs: 100,
        maxScriptLength: 1000,
      });
    const out = await runCalculations(doc, slow);
    expect(out.errors.map((e) => e.field)).toEqual(['broken']);
    expect(values(doc).total).toBe('1');
    doc.dispose();
  });

  it('works on encrypted documents', async () => {
    const encrypted = await encryptFixture(
      formScriptPdf(SAMPLE_FIELDS, ['total', 'double']),
      'user',
      'owner',
    );
    const doc = await PdfDocument.open(encrypted, 'user');
    expect(readFormScripts(doc).byName.get('total')?.calculate).toContain('SUM');
    const b = widgetOf(doc, 'b');
    await commitFieldValue(doc, b.pageIndex, b.field.index, '8', run);
    const reopened = await PdfDocument.open(doc.save(), 'user');
    expect(values(reopened)).toMatchObject({ total: '10', double: '20' });
    reopened.dispose();
    doc.dispose();
  });
});
