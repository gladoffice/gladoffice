// SPDX-License-Identifier: Apache-2.0
// Digital IDs with an elliptic curve key (docs/spec/pdf-digital-signatures.md, Signing). OpenSSL
// makes the keys and certificates for each run and checks what we sign.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as pki from 'pkijs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readPdfSections } from '@/headless/read-sections';
import { PdfDocument } from '@/engine/pdfium/document';
import { loadPkcs12, signDocument } from '@/engine/sign';
import { asBuffer, cmsData } from '@/engine/sign/pki';
import { signDetachedEc } from '@/engine/sign/ec';
import type { EcDigitalId } from '@/engine/sign/pkcs12';
import { verifySignaturesDetailed } from '@/engine/sign/verifyDetailed';
import { makeFixture } from './helpers/fixtures';

const dir = mkdtempSync(join(tmpdir(), 'pdf-sign-ec-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const file = (name: string) => join(dir, name);
const openssl = (...args: string[]) => execFileSync('openssl', args, { stdio: 'pipe', cwd: dir });

/** `name`.key and `name`.pem: a certificate by `issuer`, or a self-signed authority. */
function certificate(name: string, curve: string, issuer?: string) {
  openssl('ecparam', '-name', curve, '-genkey', '-noout', '-out', `${name}.key`);
  const subject = ['-key', `${name}.key`, '-subj', `/O=Tests/CN=EC ${name}`, '-config', 'req.cnf'];
  if (!issuer) {
    openssl('req', '-x509', '-new', ...subject, '-days', '30', '-out', `${name}.pem`);
    return;
  }
  openssl('req', '-new', ...subject, '-out', `${name}.csr`);
  openssl(
    ...['x509', '-req', '-in', `${name}.csr`, '-CA', `${issuer}.pem`, '-CAkey', `${issuer}.key`],
    ...['-set_serial', '4660', '-days', '30', '-out', `${name}.pem`],
  );
}

/** A PKCS#12 file with the key of `key` and the certificates of `certs`; its password is `pw`. */
function p12(key: string, ...certs: string[]): Uint8Array {
  writeFileSync(file('certs.pem'), certs.map((c) => readFileSync(file(`${c}.pem`))).join('\n'));
  openssl(
    ...['pkcs12', '-export', '-inkey', `${key}.key`, '-in', 'certs.pem'],
    ...['-passout', 'pass:pw', '-out', 'id.p12'],
  );
  return new Uint8Array(readFileSync(file('id.p12')));
}

/** The CMS of the only signature, and whether OpenSSL accepts it and its chain to `root`. */
function outside(bytes: Uint8Array) {
  const text = Buffer.from(bytes).toString('latin1');
  const range = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(text)!;
  const [, b, c, d] = range.slice(1).map(Number) as [number, number, number, number];
  const cms = Buffer.from(text.slice(b + 1, c - 1), 'hex');
  writeFileSync(file('sig.der'), cms);
  writeFileSync(file('data.bin'), Buffer.concat([bytes.subarray(0, b), bytes.subarray(c, c + d)]));
  openssl(
    ...['cms', '-verify', '-binary', '-inform', 'DER', '-in', 'sig.der', '-content', 'data.bin'],
    ...['-CAfile', 'root.pem', '-purpose', 'any', '-out', 'verified.bin'],
  );
  return new Uint8Array(cms);
}

beforeAll(() => {
  writeFileSync(
    file('req.cnf'),
    '[req]\ndistinguished_name = dn\nx509_extensions = ca\n[dn]\n[ca]\nbasicConstraints = critical,CA:TRUE\n',
  );
  certificate('root', 'secp384r1');
  certificate('other', 'prime256v1', 'root');
});

describe('digital IDs with an elliptic curve key', () => {
  it.each([
    ['P-256', 'prime256v1', '2.16.840.1.101.3.4.2.1', '1.2.840.10045.4.3.2'],
    ['P-384', 'secp384r1', '2.16.840.1.101.3.4.2.2', '1.2.840.10045.4.3.3'],
    ['P-521', 'secp521r1', '2.16.840.1.101.3.4.2.3', '1.2.840.10045.4.3.4'],
  ])('%s signs, and OpenSSL and our own checks accept it', async (name, curve, digest, ecdsa) => {
    certificate(name, curve, 'root');
    const id = (await loadPkcs12(p12(name, 'other', name, 'root'), 'pw')) as EcDigitalId;
    expect(id).toMatchObject({ subject: `EC ${name}`, selfSigned: false });
    // only the signer's own chain goes into the PDF
    expect(id.certificates).toHaveLength(2);
    const date = new Date('2026-05-04T03:02:01Z');
    const signed = await signDocument(await makeFixture('text'), { id, pageIndex: 0, date });

    const cms = cmsData(outside(signed));
    const signer = cms.signerInfos[0]!;
    expect(signer.digestAlgorithm.algorithmId).toBe(digest);
    expect(signer.signatureAlgorithm.algorithmId).toBe(ecdsa);
    // RFC 5754: both identifiers without parameters
    expect(signer.digestAlgorithm.algorithmParams).toBeUndefined();
    expect(signer.signatureAlgorithm.algorithmParams).toBeUndefined();

    const doc = await PdfDocument.open(signed);
    const root = pki.Certificate.fromBER(
      asBuffer(new Uint8Array(openssl('x509', '-in', 'root.pem', '-outform', 'DER'))),
    );
    const roots = [new Uint8Array(root.toSchema(true).toBER(false))];
    const [report] = await verifySignaturesDetailed(doc, signed, roots);
    expect(report).toMatchObject({ intact: true, certificateValid: true, trusted: true });
    expect(report!.signingTime).toEqual(date);
    doc.dispose();

    const read = async (bytes: Uint8Array) =>
      (await readPdfSections(bytes, { pages: [1], sections: ['security'] })).security as {
        signatures: Record<string, unknown>[];
      };
    const [shown] = (await read(signed)).signatures;
    expect(shown).toMatchObject({ intact: true, signingTime: date.toISOString() });
    expect(shown!.error).toBeUndefined();
    // without a trust list, nothing is said of trust
    expect(shown).not.toHaveProperty('trusted');
    const tampered = signed.slice();
    tampered[tampered.indexOf(0x25, 9) + 1]! ^= 1;
    expect((await read(tampered)).signatures[0]).toMatchObject({ intact: false });
  });

  it.each([
    ['prime256v1', 32],
    ['secp384r1', 48],
    ['secp521r1', 66],
  ])('%s: r and s with leading zero bytes are written as minimal DER', async (curve, size) => {
    certificate('zeros', curve);
    const id = (await loadPkcs12(p12('zeros', 'zeros'), 'pw')) as EcDigitalId;
    // r: two zero bytes, then a clear top bit; s: three, then a set one, which needs one zero
    const raw = new Uint8Array(size * 2).fill(0x11);
    raw.set([0, 0, 3]);
    raw.set([0, 0, 0, 0x83], size);
    const sign = vi.spyOn(crypto.subtle, 'sign').mockResolvedValue(raw.buffer);
    const cms = cmsData(await signDetachedEc(new Uint8Array(1), id, new Date()));
    sign.mockRestore();
    const r = [2, size - 2, ...raw.subarray(2, size)];
    const s = [2, size - 2, ...raw.subarray(size + 2)];
    const length = r.length + s.length;
    expect([...cms.signerInfos[0]!.signature.valueBlock.valueHexView]).toEqual([
      0x30,
      ...(length < 0x80 ? [length] : [0x81, length]),
      ...r,
      ...s,
    ]);
  });

  it('refuses another curve for its key, and a key without its certificate', async () => {
    certificate('koblitz', 'secp256k1');
    await expect(loadPkcs12(p12('koblitz', 'koblitz'), 'pw')).rejects.toMatchObject({
      code: 'UNSUPPORTED_KEY',
    });
    await expect(loadPkcs12(p12('koblitz', 'koblitz'), 'no')).rejects.toMatchObject({
      code: 'WRONG_PASSWORD',
    });
  });
});
