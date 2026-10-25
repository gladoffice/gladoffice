// SPDX-License-Identifier: Apache-2.0
import forge from 'node-forge';
import * as asn1 from 'asn1js';
import * as pki from 'pkijs';
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { signDocument, type DigitalId } from '@/engine/sign';
import { verifySignaturesDetailed } from '@/engine/sign/verifyDetailed';
import { asBuffer, requestTimestamp, SIGNED_DATA, TST_INFO } from '@/engine/sign/pki';
import { appendValidationData } from '@/engine/sign/ltv';
import { makeFixture } from './helpers/fixtures';

let root: forge.pki.Certificate, leaf: forge.pki.Certificate, tsa: forge.pki.Certificate;
let rootKey: forge.pki.rsa.PrivateKey,
  leafKey: forge.pki.rsa.PrivateKey,
  tsaKey: forge.pki.rsa.PrivateKey;
const der = (c: forge.pki.Certificate) =>
  Uint8Array.from(forge.asn1.toDer(forge.pki.certificateToAsn1(c)).getBytes(), (v) =>
    v.charCodeAt(0),
  );
async function cryptoKey(key: forge.pki.rsa.PrivateKey): Promise<CryptoKey> {
  const pkcs8 = forge.asn1
    .toDer(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(key)))
    .getBytes();
  return crypto.subtle.importKey(
    'pkcs8',
    asBuffer(Uint8Array.from(pkcs8, (v) => v.charCodeAt(0))),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}
function certificate(
  name: string,
  serial: string,
  issuer?: forge.pki.Certificate,
  key?: forge.pki.rsa.PrivateKey,
  timestamp = false,
) {
  const pair = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = pair.publicKey;
  cert.serialNumber = serial;
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 30 * 86_400_000);
  cert.setSubject([{ name: 'commonName', value: name }]);
  cert.setIssuer(issuer?.subject.attributes ?? cert.subject.attributes);
  cert.setExtensions([
    { name: 'basicConstraints', critical: true, cA: !issuer },
    {
      name: 'keyUsage',
      critical: true,
      digitalSignature: !!issuer,
      keyCertSign: !issuer,
      cRLSign: !issuer,
    },
    ...(timestamp ? [{ name: 'extKeyUsage', critical: true, timeStamping: true }] : []),
  ]);
  cert.sign(key ?? pair.privateKey, forge.md.sha256.create());
  return { cert, key: pair.privateKey };
}
function id(): DigitalId {
  return {
    certificate: leaf,
    privateKey: leafKey,
    chain: [root],
    subject: 'Test leaf',
    email: '',
    serialNumber: leaf.serialNumber,
    selfSigned: false,
  } as DigitalId;
}

beforeAll(() => {
  ({ cert: root, key: rootKey } = certificate('Test root', '01'));
  ({ cert: leaf, key: leafKey } = certificate('Test leaf', '02', root, rootKey));
  ({ cert: tsa, key: tsaKey } = certificate('Test TSA', '03', root, rootKey, true));
});
afterEach(() => vi.unstubAllGlobals());

async function timestampResponse(body: ArrayBuffer, wrongNonce = false) {
  const req = pki.TimeStampReq.fromBER(body);
  const cert = pki.Certificate.fromBER(asBuffer(der(tsa)));
  const info = new pki.TSTInfo({
    version: 1,
    policy: '1.2.3.4',
    messageImprint: req.messageImprint,
    nonce: wrongNonce ? new asn1.Integer({ value: 123 }) : req.nonce,
    serialNumber: new asn1.Integer({ value: 7 }),
    genTime: new Date(),
  });
  const payload = info.toSchema().toBER(false);
  const cms = new pki.SignedData({
    version: 3,
    encapContentInfo: new pki.EncapsulatedContentInfo({
      eContentType: TST_INFO,
      eContent: new asn1.OctetString({ valueHex: payload }),
    }),
    certificates: [cert, pki.Certificate.fromBER(asBuffer(der(root)))],
    signerInfos: [
      new pki.SignerInfo({
        version: 1,
        sid: new pki.IssuerAndSerialNumber({
          issuer: cert.issuer,
          serialNumber: cert.serialNumber,
        }),
        signedAttrs: new pki.SignedAndUnsignedAttributes({
          type: 0,
          attributes: [
            new pki.Attribute({
              type: '1.2.840.113549.1.9.3',
              values: [new asn1.ObjectIdentifier({ value: TST_INFO })],
            }),
            new pki.Attribute({
              type: '1.2.840.113549.1.9.4',
              values: [
                new asn1.OctetString({ valueHex: await crypto.subtle.digest('SHA-256', payload) }),
              ],
            }),
          ],
        }),
      }),
    ],
  });
  await cms.sign(await cryptoKey(tsaKey), 0, 'SHA-256');
  const response = new pki.TimeStampResp({
    status: new pki.PKIStatusInfo({ status: 0 }),
    timeStampToken: new pki.ContentInfo({ contentType: SIGNED_DATA, content: cms.toSchema(true) }),
  });
  return new Response(response.toSchema().toBER(false), {
    headers: { 'Content-Type': 'application/timestamp-reply' },
  });
}
const tsaFetch = (wrongNonce = false) =>
  vi.fn(async (_url: unknown, init?: RequestInit) =>
    timestampResponse(init!.body as ArrayBuffer, wrongNonce),
  );

async function crl(revoked = false): Promise<Uint8Array> {
  const issuer = pki.Certificate.fromBER(asBuffer(der(root)));
  const revocationList = new pki.CertificateRevocationList({
    version: 1,
    issuer: issuer.subject,
    thisUpdate: new pki.Time({ type: 0, value: new Date(Date.now() - 3600_000) }),
    nextUpdate: new pki.Time({ type: 0, value: new Date(Date.now() + 86400_000) }),
    revokedCertificates: revoked
      ? [
          new pki.RevokedCertificate({
            userCertificate: pki.Certificate.fromBER(asBuffer(der(leaf))).serialNumber,
            revocationDate: new pki.Time({ type: 0, value: new Date(Date.now() - 7200_000) }),
          }),
        ]
      : [],
  });
  await revocationList.sign(await cryptoKey(rootKey), 'SHA-256');
  return new Uint8Array(revocationList.toSchema(true).toBER(false));
}

describe('signature trust, timestamps and embedded validation', () => {
  it('requires explicit trust and does not use a claimed signing date to validate an expired certificate', async () => {
    const signed = await signDocument(await makeFixture('text'), { id: id(), pageIndex: 0 });
    const doc = await PdfDocument.open(signed);
    expect((await verifySignaturesDetailed(doc, signed))[0]).toMatchObject({
      intact: true,
      trusted: false,
    });
    expect((await verifySignaturesDetailed(doc, signed, [der(root)]))[0]).toMatchObject({
      intact: true,
      trusted: true,
    });
    doc.dispose();
    const expired = certificate('Expired', '04', root, rootKey);
    expired.cert.validity.notBefore = new Date(Date.now() - 10 * 86400_000);
    expired.cert.validity.notAfter = new Date(Date.now() - 86400_000);
    expired.cert.sign(rootKey, forge.md.sha256.create());
    const bytes = await signDocument(await makeFixture('text'), {
      id: { ...id(), certificate: expired.cert, privateKey: expired.key },
      pageIndex: 0,
      date: new Date(Date.now() - 2 * 86400_000),
    });
    const old = await PdfDocument.open(bytes);
    expect((await verifySignaturesDetailed(old, bytes, [der(root)]))[0]).toMatchObject({
      intact: true,
      certificateValid: false,
      trusted: false,
    });
    old.dispose();
  });

  it('rejects a mismatched timestamp nonce and an untrusted authority', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    await expect(
      requestTimestamp(
        bytes,
        'https://tsa.test/',
        [pki.Certificate.fromBER(asBuffer(der(root)))],
        tsaFetch(true) as typeof fetch,
      ),
    ).rejects.toThrow('nonce');
    await expect(
      requestTimestamp(bytes, 'https://tsa.test/', [], tsaFetch() as typeof fetch),
    ).rejects.toThrow('trusted root');
  });

  it("sends the timestamp request through the host's fetch when it has one", async () => {
    const browser = vi.fn(async () => {
      throw new Error('the browser must not send it');
    });
    vi.stubGlobal('fetch', browser);
    const host = tsaFetch();
    const signed = await signDocument(await makeFixture('text'), {
      id: id(),
      pageIndex: 0,
      timestampUrl: 'https://tsa.test/',
      trustedCertificates: [der(root)],
      fetch: host as typeof fetch,
    });
    expect(host).toHaveBeenCalledOnce();
    expect(host.mock.calls[0]![0]).toBe('https://tsa.test/');
    expect(browser).not.toHaveBeenCalled();
    const doc = await PdfDocument.open(signed);
    expect((await verifySignaturesDetailed(doc, signed, [der(root)]))[0]).toMatchObject({
      timestamp: { trusted: true, valid: true },
    });
    doc.dispose();
    vi.unstubAllGlobals();
  });

  it('signs with a verified timestamp, embeds a CRL incrementally, and detects revocation', async () => {
    vi.stubGlobal('fetch', tsaFetch());
    const signed = await signDocument(await makeFixture('text'), {
      id: id(),
      pageIndex: 0,
      timestampUrl: 'https://tsa.test/',
      trustedCertificates: [der(root)],
    });
    const doc = await PdfDocument.open(signed);
    expect((await verifySignaturesDetailed(doc, signed, [der(root)]))[0]).toMatchObject({
      intact: true,
      trusted: true,
      timestamp: { trusted: true, valid: true },
      ltv: 'absent',
    });
    doc.dispose();
    const withEvidence = await appendValidationData(signed, {
      certificates: [der(root), der(leaf), der(tsa)],
      crls: [await crl()],
      ocsps: [],
    });
    expect(withEvidence.slice(0, signed.length)).toEqual(signed);
    const ltv = await PdfDocument.open(withEvidence);
    expect((await verifySignaturesDetailed(ltv, withEvidence, [der(root)]))[0]).toMatchObject({
      intact: true,
      trusted: true,
      ltv: 'verified',
    });
    ltv.dispose();
    const revoked = await appendValidationData(signed, {
      certificates: [der(root), der(leaf), der(tsa)],
      crls: [await crl(true)],
      ocsps: [],
    });
    const invalid = await PdfDocument.open(revoked);
    expect((await verifySignaturesDetailed(invalid, revoked, [der(root)]))[0]).toMatchObject({
      intact: true,
      trusted: false,
      ltv: 'incomplete',
    });
    invalid.dispose();
  });
});
