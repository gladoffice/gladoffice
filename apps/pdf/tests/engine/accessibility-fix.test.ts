// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part C: what the report names is mended in the file. The
// results are read back by pdf-lib, and by poppler where it is installed.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzlibSync } from 'fflate';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib';
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { applyPdfOps } from '@/headless/apply';
import { readAccessibility } from '@/engine/pdfium/accessibility';
import { PdfDocument } from '@/engine/pdfium/document';
import { renderPage } from '@/engine/pdfium/render';
import { encryptDocument } from '@/engine/pdfium/security';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { taggedPdf } from './helpers/tagged';

const env = { readFile: () => new Uint8Array() };
const run = (bytes: Uint8Array, op: object, password?: string) =>
  applyPdfOps(bytes, [{ op: 'pdf_accessibility_set', ...op }], {
    ...env,
    ...(password ? { password } : {}),
  });
async function apply(bytes: Uint8Array, op: object, password?: string) {
  const result = await run(bytes, op, password);
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  return result.bytes!;
}
async function refusal(bytes: Uint8Array, op: object, password?: string) {
  const result = await run(bytes, op, password);
  return result.ok ? 'applied' : result.failure.error;
}
async function report(bytes: Uint8Array, password?: string) {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return readAccessibility(doc);
  } finally {
    doc.dispose();
  }
}
async function pixels(bytes: Uint8Array, page: number) {
  const doc = await PdfDocument.open(bytes);
  try {
    return renderPage(doc, page, { scale: 1 }).data;
  } finally {
    doc.dispose();
  }
}

const hasPoppler = (() => {
  try {
    execFileSync('pdfinfo', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
/** The structure as poppler reads it. */
function popplerTree(bytes: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), 'pdf-access-'));
  try {
    writeFileSync(join(dir, 'a.pdf'), bytes);
    return execFileSync('pdfinfo', ['-struct-text', join(dir, 'a.pdf')], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true });
  }
}
const name = (key: string) => PDFName.of(key);
const element = (pdf: PDFDocument, id: number) => pdf.context.lookup(PDFRef.of(id), PDFDict);

it('the report lists the figures without alternative text, by role, in reading order, with their place', async () => {
  const { bytes, ids } = await taggedPdf();
  expect((await report(bytes)).figuresWithoutAlt).toEqual([
    {
      id: ids.photo,
      page: 1,
      rect: { left: 20, bottom: 100, right: 60, top: 140 },
      decorative: true,
    },
    {
      id: ids.chart,
      page: 1,
      // with its label
      rect: { left: 80, bottom: expect.closeTo(90, 0), right: 120, top: 140 },
      decorative: false,
    },
    {
      id: ids.ornament,
      page: 1,
      rect: { left: 140, bottom: 100, right: 180, top: 140 },
      decorative: true,
    },
  ]);
});

it('pdf_accessibility_set writes alternative text into the structure element', async () => {
  const { bytes, ids } = await taggedPdf();
  const after = await apply(bytes, {
    figures: [
      { id: ids.photo, alt: 'Ein Haus (rot) – 家' },
      { id: ids.chart, alt: 'Sales' },
    ],
  });
  expect((await report(after)).figuresWithoutAlt.map(({ id }) => id)).toEqual([ids.ornament]);
  const pdf = await PDFDocument.load(after);
  expect(element(pdf, ids.photo).lookup(name('Alt'), PDFHexString).decodeText()).toBe(
    'Ein Haus (rot) – 家',
  );
  expect(await pixels(after, 0)).toEqual(await pixels(bytes, 0));
  if (hasPoppler) {
    const tree = popplerTree(after);
    expect(tree).toContain('Ein Haus (rot) – 家');
    expect(tree).toContain('A paragraph (/X <</MCID 1>> BDC');
  }
});

it('a decorative figure leaves the structure and its contents become artifacts', async () => {
  const { bytes, ids } = await taggedPdf();
  const after = await apply(bytes, {
    figures: [
      { id: ids.photo, decorative: true },
      { id: ids.ornament, decorative: true },
    ],
  });
  expect((await report(after)).figuresWithoutAlt.map(({ id }) => id)).toEqual([ids.chart]);
  expect(await pixels(after, 0)).toEqual(await pixels(bytes, 0));
  const pdf = await PDFDocument.load(after);
  const page = pdf.getPage(0).node;
  const stream = page.lookup(name('Contents')) as PDFRawStream;
  const content = new TextDecoder().decode(unzlibSync(stream.contents));
  expect(content.match(/\/Artifact BMC/g)).toHaveLength(2);
  expect(content).toContain('(A paragraph \\(/X <</MCID 1>> BDC) Tj');
  expect(content).toContain('/Figure <</MCID 2>> BDC');
  const tree = pdf.catalog.lookup(name('StructTreeRoot'), PDFDict);
  const leaf = tree
    .lookup(name('ParentTree'), PDFDict)
    .lookup(name('Kids'), PDFArray)
    .lookup(0, PDFDict);
  const nums = leaf.lookup(name('Nums'), PDFArray);
  const held = nums.lookup(1, PDFArray).asArray();
  expect([1, 4].map((i) => held[i])).toEqual([PDFNull, PDFNull]);
  expect([0, 2, 3].every((i) => held[i] instanceof PDFRef)).toBe(true);
  expect(nums.lookup(3, PDFArray).size()).toBe(1);
  if (hasPoppler) expect(popplerTree(after)).not.toContain('Photo');
});

it('the Tab order follows the structure where it holds the fields, else the rows', async () => {
  const { bytes } = await taggedPdf();
  expect((await report(bytes)).pagesWithoutTabOrder).toEqual([2]);
  const tabs = async (file: Uint8Array) =>
    (await PDFDocument.load(file)).getPages().map(({ node }) => String(node.get(name('Tabs'))));
  const after = await apply(bytes, { tabOrder: 'auto' });
  expect(await tabs(after)).toEqual(['undefined', '/S']);
  expect((await report(after)).pagesWithoutTabOrder).toEqual([]);
  expect(await tabs(await apply(after, { tabOrder: 'rows', pages: [2] }))).toEqual([
    'undefined',
    '/R',
  ]);

  const plain = await PDFDocument.create();
  plain.getForm().createTextField('a').addToPage(plain.addPage());
  plain.getPage(0).node.delete(name('Tabs'));
  const untagged = await plain.save();
  expect(await tabs(await apply(untagged, { tabOrder: 'auto' }))).toEqual(['/R']);
  expect(await refusal(untagged, { tabOrder: 'structure' })).toMatch(/no tags/);
});

it('pdf_accessibility_set refuses what it cannot do and says why', async () => {
  const { bytes, ids } = await taggedPdf();
  const figure = (input: object) => refusal(bytes, { figures: [{ id: ids.photo, ...input }] });
  expect(await refusal(bytes, {})).toMatch(/Give tabOrder/);
  expect(await refusal(bytes, { pages: [1] })).toMatch(/Give tabOrder/);
  expect(await figure({})).toMatch(/either alt or decorative/);
  expect(await figure({ alt: 'a', decorative: true })).toMatch(/either alt or decorative/);
  expect(await figure({ alt: ' ' })).toMatch(/either alt or decorative/);
  expect(await figure({ id: 1, alt: 'a' })).toMatch(/no figure 1/);
  expect(await figure({ id: ids.chart, decorative: true })).toMatch(/tagged parts of its own/);
  expect(await refusal(bytes, { tabOrder: 'rows', pages: [3] })).toMatch(/past the end/);
});

it('a signed PDF is only added to: the signature stays intact and no longer covers the whole file', async () => {
  const { bytes, ids } = await taggedPdf();
  const { id } = await createSelfSignedId({ name: 'Test', password: 'test', days: 1 });
  const signed = await signDocument(bytes, { id, pageIndex: 0 });
  const result = await run(signed, {
    tabOrder: 'auto',
    figures: [
      { id: ids.photo, alt: 'A house' },
      { id: ids.ornament, decorative: true },
    ],
  });
  if (!result.ok) throw new Error(result.failure.error);
  const after = result.bytes!;
  expect(after.subarray(0, signed.length)).toEqual(signed);
  expect(result.warnings.map(({ code }) => code)).toContain('save_notice');
  expect((await report(after)).figuresWithoutAlt.map((figure) => figure.id)).toEqual([ids.chart]);
  const doc = await PdfDocument.open(after);
  const [signature] = verifySignatures(doc, after);
  doc.dispose();
  expect(signature).toMatchObject({ intact: true, coversWholeDocument: false });
});

it('a protected PDF takes a Tab order, and is not given alternative text', async () => {
  const { bytes, ids } = await taggedPdf();
  const doc = await PdfDocument.open(bytes);
  encryptDocument(doc, { userPassword: 'open', ownerPassword: 'owner' });
  const locked = doc.save();
  doc.dispose();
  const before = await report(locked, 'owner');
  expect(before.figuresWithoutAlt).toHaveLength(3);
  expect(await refusal(locked, { figures: [{ id: ids.photo, alt: 'A house' }] }, 'owner')).toMatch(
    /protected PDF/,
  );
  const after = await apply(locked, { tabOrder: 'auto' }, 'owner');
  await expect(PdfDocument.open(after)).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
  expect(await report(after, 'owner')).toEqual({ ...before, pagesWithoutTabOrder: [] });
});

it('a structure tree that is damaged or runs in circles is read to its end', async () => {
  const { bytes, ids } = await taggedPdf();
  const pdf = await PDFDocument.load(bytes);
  const photo = element(pdf, ids.photo);
  const root = pdf.catalog.get(name('StructTreeRoot'))!;
  photo.set(name('K'), pdf.context.obj([1, root, PDFRef.of(9999), 'x', [2]]));
  photo.set(name('S'), name('Loop'));
  element(pdf, ids.ornament).set(name('K'), PDFNumber.of(77));
  const broken = await pdf.save();
  const { figuresWithoutAlt } = await report(broken);
  expect(figuresWithoutAlt.map(({ id }) => id)).toEqual([ids.chart, ids.ornament]);
  expect(figuresWithoutAlt[1]!.rect).toBeUndefined();

  pdf.catalog.set(name('StructTreeRoot'), pdf.context.obj({ K: 'x', ParentTree: root }));
  expect((await report(await pdf.save())).figuresWithoutAlt).toEqual([]);
});

it('thousands of figures are read and described in one go', async () => {
  const { bytes, ids } = await taggedPdf({ figures: 5000 });
  const started = performance.now();
  expect((await report(bytes)).figuresWithoutAlt).toHaveLength(5003);
  const after = await apply(bytes, {
    figures: ids.more.slice(0, 1000).map((id) => ({ id, decorative: true })),
  });
  expect((await report(after)).figuresWithoutAlt).toHaveLength(4003);
  console.info(`5,000 figures: ${Math.round(performance.now() - started)} ms`);
});
