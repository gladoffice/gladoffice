// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, afterAll } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { FIELD, readFields } from '@/engine/pdfium/forms';
import { renderPage } from '@/engine/pdfium/render';
import {
  addSignatureField,
  countSignatures,
  createSelfSignedId,
  loadPkcs12,
  signDocument,
  verifySignatures,
  type DigitalId,
  type RsaDigitalId,
} from '@/engine/sign';
import { makeFixture } from './helpers/fixtures';

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

let cached: DigitalId | null = null;
async function testId(): Promise<DigitalId> {
  if (!cached)
    cached = (
      await createSelfSignedId({
        name: 'Test Signer',
        email: 'signer@example.com',
        password: 'pw',
        days: 30,
      })
    ).id;
  return cached;
}

function signatureCount(bytes: Uint8Array): Promise<number> {
  return PdfDocument.open(bytes).then((doc) => {
    const n = doc.m.FPDF_GetSignatureCount(doc.handle);
    doc.dispose();
    return n;
  });
}

function opensslVerify(bytes: Uint8Array): boolean {
  const text = Buffer.from(bytes).toString('latin1');
  const range = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(text)!;
  const [a, b, c, d] = range.slice(1).map(Number) as [number, number, number, number];
  const hexStart = text.indexOf('/Contents <', range.index) + '/Contents <'.length;
  const hex = text.slice(hexStart, text.indexOf('>', hexStart));
  const dir = tempDir('otp-sign-');
  writeFileSync(
    join(dir, 'data.bin'),
    Buffer.concat([Buffer.from(bytes.subarray(a, a + b)), Buffer.from(bytes.subarray(c, c + d))]),
  );
  writeFileSync(join(dir, 'sig.der'), Buffer.from(hex, 'hex'));
  try {
    execFileSync(
      'openssl',
      [
        'cms',
        '-verify',
        '-noverify',
        '-binary',
        '-inform',
        'DER',
        '-in',
        join(dir, 'sig.der'),
        '-content',
        join(dir, 'data.bin'),
        '-out',
        '/dev/null',
      ],
      { stdio: 'pipe' },
    );
    return true;
  } catch {
    return false;
  }
}

describe('digital IDs', () => {
  it('creates a self-signed ID and loads it back from PKCS#12', async () => {
    const { id, p12 } = await createSelfSignedId({
      name: 'Alice Example',
      email: 'alice@example.com',
      organization: 'Example Org',
      password: 'secret',
      days: 10,
    });
    expect(id.subject).toBe('Alice Example');
    expect(id.selfSigned).toBe(true);
    const loaded = (await loadPkcs12(p12, 'secret')) as RsaDigitalId;
    expect(loaded.subject).toBe('Alice Example');
    expect(loaded.email).toBe('alice@example.com');
    expect(loaded.serialNumber).toBe(id.serialNumber);
    await expect(loadPkcs12(p12, 'nope')).rejects.toThrow();
  });
});

describe('signing', () => {
  it('signs invisibly: PDFium sees the signature, forge and openssl accept it', async () => {
    const id = await testId();
    const signed = await signDocument(await makeFixture('text'), {
      id,
      pageIndex: 0,
      reason: 'Approved',
    });
    expect(await signatureCount(signed)).toBe(1);
    const doc = await PdfDocument.open(signed);
    const [report] = verifySignatures(doc, signed);
    expect(report).toMatchObject({
      intact: true,
      coversWholeDocument: true,
      signer: 'Test Signer',
      selfSigned: true,
      reason: 'Approved',
      subFilter: 'adbe.pkcs7.detached',
      docMdp: 0,
    });
    expect(report!.certificateValid).toBe(true);
    expect(report!.signingTime).toBeInstanceOf(Date);
    // The field is a signature field too.
    const fields = readFields(doc, 0);
    expect(fields.map((f) => f.type)).toContain(FIELD.SIGNATURE);
    doc.dispose();
    expect(opensslVerify(signed)).toBe(true);
  });

  it('certifies with a visible appearance and DocMDP', async () => {
    const id = await testId();
    const signed = await signDocument(await makeFixture('text'), {
      id,
      pageIndex: 0,
      rect: { left: 50, bottom: 50, right: 250, top: 110 },
      certify: 2,
      location: 'Paris',
    });
    const doc = await PdfDocument.open(signed);
    const [report] = verifySignatures(doc, signed);
    expect(report!.intact).toBe(true);
    expect(report!.docMdp).toBe(2);
    // The appearance draws dark text inside the box.
    const bmp = renderPage(doc, 0, { scale: 1 });
    const info = doc.pageInfo(0);
    let dark = 0;
    for (let y = info.height - 110; y < info.height - 50; y++) {
      for (let x = 50; x < 250; x++) {
        const i = (y * bmp.width + x) * 4;
        if (bmp.data[i]! < 100 && bmp.data[i + 1]! < 100 && bmp.data[i + 2]! < 100) dark++;
      }
    }
    expect(dark).toBeGreaterThan(50);
    doc.dispose();
  });

  it('signs twice incrementally and both signatures stay valid', async () => {
    const id = await testId();
    const first = await signDocument(await makeFixture('text'), {
      id,
      pageIndex: 0,
      fieldName: 'SigA',
    });
    const second = await signDocument(first, {
      id,
      pageIndex: 0,
      fieldName: 'SigB',
      rect: { left: 300, bottom: 50, right: 500, top: 100 },
    });
    expect(second.length).toBeGreaterThan(first.length);
    expect(Buffer.from(second.subarray(0, first.length)).equals(Buffer.from(first))).toBe(true);
    const doc = await PdfDocument.open(second);
    const reports = verifySignatures(doc, second);
    expect(reports).toHaveLength(2);
    expect(reports.every((r) => r.intact)).toBe(true);
    expect(reports.filter((r) => r.coversWholeDocument)).toHaveLength(1);
    doc.dispose();
  });

  it('a signature whose CMS leaves its length open, as LibreOffice writes it, is checked', async () => {
    const signed = await signDocument(await makeFixture('text'), {
      id: await testId(),
      pageIndex: 0,
    });
    // `30 82 length … ` as `30 80 … 00 00`: the same signature, in the room the zeros filled
    const text = Buffer.from(signed).toString('latin1');
    const [, before, length, rest] = /^(.*\/Contents <30)82(.{4})(.*)$/is.exec(text)!;
    const size = 2 * parseInt(length!, 16);
    const open = `${before}80${rest!.slice(0, size)}0000${rest!.slice(size)}`;
    expect(open).toHaveLength(text.length);
    const bytes = new Uint8Array(Buffer.from(open, 'latin1'));
    const doc = await PdfDocument.open(bytes);
    const [report] = verifySignatures(doc, bytes);
    doc.dispose();
    expect(report).toMatchObject({ intact: true, signer: 'Test Signer' });
  });

  it('detects tampering', async () => {
    const id = await testId();
    const signed = await signDocument(await makeFixture('text'), { id, pageIndex: 0 });
    const tampered = signed.slice();
    // Flip a byte inside the first (compressed) content stream.
    const at = Buffer.from(tampered).indexOf('stream\n') + 10;
    tampered[at] = tampered[at]! ^ 0x55;
    const doc = await PdfDocument.open(tampered);
    const [report] = verifySignatures(doc, tampered);
    expect(report!.intact).toBe(false);
    doc.dispose();
    expect(opensslVerify(tampered)).toBe(false);
  });

  it('adds an unsigned signature field the forms engine can read', async () => {
    const bytes = await addSignatureField(
      await makeFixture('text'),
      0,
      { left: 100, bottom: 100, right: 300, top: 150 },
      'Signer',
    );
    const doc = await PdfDocument.open(bytes);
    const fields = readFields(doc, 0);
    expect(fields).toHaveLength(1);
    expect(fields[0]!.type).toBe(FIELD.SIGNATURE);
    expect(fields[0]!.name).toBe('Signer');
    expect(countSignatures(doc)).toBe(0);
    expect(verifySignatures(doc, bytes)).toEqual([]);
    // Signing into a document that already has a signature field still works.
    const signed = await signDocument(bytes, { id: await testId(), pageIndex: 0 });
    const doc2 = await PdfDocument.open(signed);
    expect(countSignatures(doc2)).toBe(1);
    const reports = verifySignatures(doc2, signed);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.intact).toBe(true);
    doc2.dispose();
    doc.dispose();
  });
});
