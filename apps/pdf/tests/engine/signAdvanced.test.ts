// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import forge from 'node-forge';
import * as asn1 from 'asn1js';
import * as pki from 'pkijs';
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { loadFontPackage, serveOwnOrigin } from './helpers/ownOrigin';
import { resetFallbackFonts } from '@/engine/fonts/fallback';
import { configureFonts } from '@/web/fonts';
import { PdfDocument } from '@/engine/pdfium/document';
import { flattenPage } from '@/engine/pdfium/annots';
import { extractPageText } from '@/engine/pdfium/text';
import { setCjkFontSource, setCjkRegion, setFallbackFontSource } from '@/engine/text/config';
import {
  addSignatureField,
  createSelfSignedId,
  loadPkcs12,
  signDocument,
  verifySignatures,
  type RsaDigitalId,
} from '@/engine/sign';
import { signDetached } from '@/engine/sign/cms';
import { writeSignaturePlaceholder, type PlaceholderOptions } from '@/engine/sign/placeholder';
import { completedSignatureFields } from '@/app/forms/signature-completion';
import { verifySignaturesDetailed } from '@/engine/sign/verifyDetailed';
import { asBuffer, requestTimestamp, SIGNED_DATA, TST_INFO } from '@/engine/sign/pki';
import { appendValidationData } from '@/engine/sign/ltv';
import { makeFixture } from './helpers/fixtures';
import { EC_DIGITAL_ID } from './helpers/ec-digital-id';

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
function id(): RsaDigitalId {
  return {
    certificate: leaf,
    privateKey: leafKey,
    chain: [root],
    subject: 'Test leaf',
    email: '',
    serialNumber: leaf.serialNumber,
    selfSigned: false,
  } as RsaDigitalId;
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

async function crl(
  revoked = false,
  {
    target = leaf,
    nextUpdate = true,
  }: { target?: forge.pki.Certificate; nextUpdate?: boolean } = {},
): Promise<Uint8Array> {
  const issuer = pki.Certificate.fromBER(asBuffer(der(root)));
  const revocationList = new pki.CertificateRevocationList({
    version: 1,
    issuer: issuer.subject,
    thisUpdate: new pki.Time({ type: 0, value: new Date(Date.now() - 3600_000) }),
    ...(nextUpdate
      ? { nextUpdate: new pki.Time({ type: 0, value: new Date(Date.now() + 86400_000) }) }
      : {}),
    revokedCertificates: revoked
      ? [
          new pki.RevokedCertificate({
            userCertificate: pki.Certificate.fromBER(asBuffer(der(target))).serialNumber,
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

const pkiCert = (c: forge.pki.Certificate) => pki.Certificate.fromBER(asBuffer(der(c)));
const binary = (bytes: Uint8Array) => forge.util.binary.raw.encode(bytes);

/** Writes the CMS `build` makes into a fresh signature placeholder, as signDocument does. */
async function embed(
  build: (signed: Uint8Array) => Uint8Array | Promise<Uint8Array>,
  subFilter?: string,
  source?: Uint8Array,
  options: Partial<PlaceholderOptions> = {},
) {
  const placeholder = await writeSignaturePlaceholder(source ?? (await makeFixture('text')), {
    pageIndex: 0,
    ...options,
  });
  const out = placeholder.bytes;
  if (subFilter) {
    const detached = '/SubFilter /adbe.pkcs7.detached';
    const at = new TextDecoder('latin1').decode(out).lastIndexOf(detached);
    out.set(new TextEncoder().encode(`/SubFilter /${subFilter}`.padEnd(detached.length)), at);
  }
  const [, b, c, d] = placeholder.byteRange;
  const signed = new Uint8Array(b + d);
  signed.set(out.subarray(0, b), 0);
  signed.set(out.subarray(c, c + d), b);
  const hex = Array.from(await build(signed), (v) => v.toString(16).padStart(2, '0')).join('');
  out.set(
    new TextEncoder().encode(hex.padEnd(placeholder.contentsEnd - placeholder.contentsStart, '0')),
    placeholder.contentsStart,
  );
  return out;
}

/** A CMS that carries `content` inside it with a genuine signature by `key`. */
function attached(content: string, digestAlgorithm = forge.pki.oids.sha256): Uint8Array {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(content);
  p7.addCertificate(leaf);
  p7.addSigner({
    key: leafKey,
    certificate: leaf,
    digestAlgorithm,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
    ],
  });
  p7.sign();
  return Uint8Array.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), (v) => v.charCodeAt(0));
}

async function report(bytes: Uint8Array, roots = [der(root)]) {
  const doc = await PdfDocument.open(bytes);
  try {
    return {
      quick: verifySignatures(doc, bytes)[0]!,
      detailed: (await verifySignaturesDetailed(doc, bytes, roots))[0]!,
    };
  } finally {
    doc.dispose();
  }
}

type Target = { cert: forge.pki.Certificate; status?: 'good' | 'revoked' };
async function ocspResponse(
  targets: Target[],
  signer = root,
  signerKey = rootKey,
  times: { thisUpdate?: Date; nextUpdate?: Date } = {},
): Promise<Uint8Array> {
  const issuer = pkiCert(root);
  const basic = new pki.BasicOCSPResponse();
  basic.tbsResponseData.responderID = pkiCert(signer).subject;
  basic.tbsResponseData.producedAt = new Date();
  for (const target of targets) {
    const certID = new pki.CertID();
    await certID.createForCertificate(pkiCert(target.cert), {
      hashAlgorithm: 'SHA-256',
      issuerCertificate: issuer,
    });
    const certStatus =
      target.status === 'revoked'
        ? new asn1.Constructed({
            idBlock: { tagClass: 3, tagNumber: 1 },
            value: [new asn1.GeneralizedTime({ valueDate: new Date(Date.now() - 3600_000) })],
          })
        : new asn1.Primitive({ idBlock: { tagClass: 3, tagNumber: 0 } });
    basic.tbsResponseData.responses.push(
      new pki.SingleResponse({
        certID,
        certStatus,
        thisUpdate: times.thisUpdate ?? new Date(Date.now() - 60_000),
        nextUpdate: times.nextUpdate ?? new Date(Date.now() + 86_400_000),
      }),
    );
  }
  basic.certs = [pkiCert(signer)];
  await basic.sign(await cryptoKey(signerKey), 'SHA-256');
  const response = new pki.OCSPResponse({
    responseStatus: new asn1.Enumerated({ value: 0 }),
    responseBytes: new pki.ResponseBytes({
      responseType: '1.3.6.1.5.5.7.48.1.1',
      response: new asn1.OctetString({ valueHex: basic.toSchema().toBER(false) }),
    }),
  });
  return new Uint8Array(response.toSchema().toBER(false));
}

async function timestamped() {
  vi.stubGlobal('fetch', tsaFetch());
  return signDocument(await makeFixture('text'), {
    id: id(),
    pageIndex: 0,
    timestampUrl: 'https://tsa.test/',
    trustedCertificates: [der(root)],
  });
}

const evidence = (crls: Uint8Array[], ocsps: Uint8Array[]) => ({
  certificates: [der(root), der(leaf), der(tsa)],
  crls,
  ocsps,
});

describe('signature review (docs/spec/pdf-digital-signatures.md)', () => {
  it('a genuine CMS with embedded content over another document is invalid', async () => {
    const bytes = await embed(() => attached('another document the signer really signed'));
    const { quick, detailed } = await report(bytes);
    expect(quick.intact).toBe(false);
    expect(detailed.intact).toBe(false);
    expect(detailed.trusted).toBeFalsy();
  });

  it('a signature whose byte range was tampered with is invalid in both checks', async () => {
    const signed = await signDocument(await makeFixture('text'), { id: id(), pageIndex: 0 });
    const doc = await PdfDocument.open(signed);
    const tampered = signed.slice();
    tampered[signed.length - 20] ^= 1;
    expect(verifySignatures(doc, tampered)[0]!.intact).toBe(false);
    expect((await verifySignaturesDetailed(doc, tampered, [der(root)]))[0]).toMatchObject({
      intact: false,
      trusted: false,
    });
    doc.dispose();
  });

  it('an adbe.pkcs7.sha1 signature verifies only when its content is the byte-range digest', async () => {
    const sha1 = (bytes: Uint8Array) => {
      const md = forge.md.sha1.create();
      md.update(binary(bytes));
      return md.digest().getBytes();
    };
    const good = await embed(
      (signed) => attached(sha1(signed), forge.pki.oids.sha1),
      'adbe.pkcs7.sha1',
    );
    expect(await report(good)).toMatchObject({
      quick: { intact: true },
      detailed: { intact: true, trusted: true },
    });
    const forged = await embed(
      () => attached(sha1(new Uint8Array([1, 2, 3])), forge.pki.oids.sha1),
      'adbe.pkcs7.sha1',
    );
    const rejected = await report(forged);
    expect([rejected.quick.intact, rejected.detailed.intact]).toEqual([false, false]);
    expect(rejected.detailed.trusted).toBeFalsy();
  });

  it('a forged OCSP good response neither trusts a revoked signer nor verifies LTV', async () => {
    const signed = await timestamped();
    const impostor = certificate('Test root', '01');
    const forged = await ocspResponse([{ cert: leaf }, { cert: tsa }], impostor.cert, impostor.key);
    const bytes = await appendValidationData(signed, evidence([await crl(true)], [forged]));
    const { detailed } = await report(bytes);
    expect(detailed).toMatchObject({ intact: true, trusted: false });
    expect(detailed.ltv).not.toBe('verified');
    const onlyForged = await appendValidationData(signed, evidence([], [forged]));
    expect((await report(onlyForged)).detailed.ltv).not.toBe('verified');
  });

  it('a revoked CRL entry wins over an authentic OCSP good response', async () => {
    const signed = await timestamped();
    const bytes = await appendValidationData(
      signed,
      evidence([await crl(true)], [await ocspResponse([{ cert: leaf }, { cert: tsa }])]),
    );
    const { detailed } = await report(bytes);
    expect(detailed.trusted).toBe(false);
    expect(detailed.ltv).not.toBe('verified');
  });

  it('an authentic current OCSP response verifies LTV', async () => {
    const signed = await timestamped();
    const withOcsp = async (ocsp: Uint8Array) =>
      (await report(await appendValidationData(signed, evidence([], [ocsp])))).detailed;
    expect(await withOcsp(await ocspResponse([{ cert: leaf }, { cert: tsa }]))).toMatchObject({
      intact: true,
      trusted: true,
      ltv: 'verified',
    });
    const stale = await ocspResponse([{ cert: leaf }, { cert: tsa }], root, rootKey, {
      thisUpdate: new Date(Date.now() - 3 * 86_400_000),
      nextUpdate: new Date(Date.now() - 2 * 86_400_000),
    });
    expect((await withOcsp(stale)).ltv).not.toBe('verified');
    const revoked = await ocspResponse([{ cert: leaf, status: 'revoked' }, { cert: tsa }]);
    expect(await withOcsp(revoked)).toMatchObject({ trusted: false });
  });

  it('a certificate only for client authentication is not trusted for a signature', async () => {
    const client = certificate('Client only', '05', root, rootKey);
    client.cert.setExtensions([
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', critical: true, digitalSignature: true },
      { name: 'extKeyUsage', clientAuth: true },
    ]);
    client.cert.sign(rootKey, forge.md.sha256.create());
    const bytes = await signDocument(await makeFixture('text'), {
      id: { ...id(), certificate: client.cert, privateKey: client.key },
      pageIndex: 0,
    });
    expect((await report(bytes)).detailed).toMatchObject({ intact: true, trusted: false });
  });

  it('signed attributes are written in DER order', () => {
    const cms = signDetached(new Uint8Array([1, 2, 3]), id());
    const info = forge.asn1.fromDer(binary(cms));
    const signedData = ((info.value as forge.asn1.Asn1[])[1]!.value as forge.asn1.Asn1[])[0]!;
    const parts = signedData.value as forge.asn1.Asn1[];
    const signer = (parts[parts.length - 1]!.value as forge.asn1.Asn1[])[0]!;
    const attrs = (signer.value as forge.asn1.Asn1[]).find(
      (v) => v.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && v.type === 0,
    )!;
    const encoded = (attrs.value as forge.asn1.Asn1[]).map((a) => forge.asn1.toDer(a).getBytes());
    expect(encoded).toHaveLength(3);
    expect(encoded).toEqual([...encoded].sort());
  });

  it("a PKCS#12 file embeds only the signer's issuer chain and refuses a key without its certificate", async () => {
    const other = certificate('Someone else', '06', root, rootKey);
    const p12 = (certs: forge.pki.Certificate[]) =>
      Uint8Array.from(
        forge.asn1
          .toDer(forge.pkcs12.toPkcs12Asn1(leafKey, certs, 'pw', { algorithm: '3des' }))
          .getBytes(),
        (v) => v.charCodeAt(0),
      );
    const loaded = (await loadPkcs12(p12([other.cert, leaf, root]), 'pw')) as RsaDigitalId;
    expect(loaded.certificate.serialNumber).toBe(leaf.serialNumber);
    expect(loaded.chain.map((c) => c.serialNumber)).toEqual([root.serialNumber]);
    await expect(loadPkcs12(p12([other.cert, root]), 'pw')).rejects.toThrow();
  });

  it('a digital ID with an EC key signs with a trusted timestamp', async () => {
    await expect(loadPkcs12(EC_DIGITAL_ID, 'no')).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    vi.stubGlobal('fetch', tsaFetch());
    const bytes = await signDocument(await makeFixture('text'), {
      id: await loadPkcs12(EC_DIGITAL_ID, 'pw'),
      pageIndex: 0,
      timestampUrl: 'https://tsa.test/',
      trustedCertificates: [der(root)],
    });
    const { detailed } = await report(bytes);
    expect(detailed).toMatchObject({ intact: true, selfSigned: true });
    expect(detailed.timestamp).toMatchObject({ valid: true, trusted: true });
  });

  it('signing keeps non-Latin reason, location and signer name', async () => {
    const bytes = await signDocument(await makeFixture('text'), {
      id: { ...id(), subject: '张三' },
      pageIndex: 0,
      reason: '同意',
      location: 'Tōkyō 東京',
    });
    const utf16 = (s: string) =>
      'FEFF' +
      Array.from(s, (c) => c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()).join('');
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text).toContain(`/Name <${utf16('张三')}>`);
    expect(text).toContain(`/Location <${utf16('Tōkyō 東京')}>`);
    const doc = await PdfDocument.open(bytes);
    expect(verifySignatures(doc, bytes)[0]).toMatchObject({ intact: true, reason: '同意' });
    doc.dispose();
  });

  it('signing refuses a document certified with no changes', async () => {
    const certify = async (level: 1 | 2) =>
      signDocument(await makeFixture('text'), { id: id(), pageIndex: 0, certify: level });
    await expect(signDocument(await certify(1), { id: id(), pageIndex: 0 })).rejects.toThrow(
      /no changes/i,
    );
    await expect(
      signDocument(await certify(2), { id: id(), pageIndex: 0 }),
    ).resolves.toBeInstanceOf(Uint8Array);
  });

  it('a created digital ID has document purposes and UTF-8 names', async () => {
    const { id: created } = await createSelfSignedId({
      name: '李四',
      organization: 'Ünïcode Org',
      password: 'pw',
      days: 5,
    });
    const eku = created.certificate.getExtension('extKeyUsage') as Record<string, unknown>;
    expect(eku.emailProtection).toBe(true);
    expect(eku['1.3.6.1.5.5.7.3.36']).toBe(true);
    expect(eku.clientAuth).toBeFalsy();
    const cn = created.certificate.subject.getField('CN') as { valueTagClass: number };
    expect(cn.valueTagClass).toBe(forge.asn1.Type.UTF8);
    expect(created.subject).toBe('李四');
  });

  it('a required signature is incomplete after a later unsigned revision', async () => {
    const rect = { left: 100, bottom: 100, right: 200, top: 130 };
    const first = await signDocument(await makeFixture('blank'), {
      id: id(),
      pageIndex: 0,
      rect,
      fieldName: 'First',
    });
    const cosigned = await signDocument(first, {
      id: id(),
      pageIndex: 0,
      rect: { ...rect, bottom: 200, top: 230 },
      fieldName: 'Second',
    });
    const both = await PdfDocument.open(cosigned);
    expect((await completedSignatureFields(both, cosigned)).size).toBe(2);
    both.dispose();
    const changed = await addSignatureField(first, 0, { ...rect, bottom: 300, top: 330 }, 'Later');
    const doc = await PdfDocument.open(changed);
    expect((await completedSignatureFields(doc, changed)).size).toBe(0);
    doc.dispose();
  });

  it('a second copy of the signer certificate cannot hand trust to another certificate', async () => {
    const otherRoot = certificate('Other root', '11');
    const signer = certificate('Other leaf', '12', otherRoot.cert, otherRoot.key);
    const copy = forge.pki.certificateFromAsn1(forge.pki.certificateToAsn1(signer.cert));
    copy.sign(certificate('Anyone', '13').key, forge.md.sha256.create());
    const bytes = await signDocument(await makeFixture('text'), {
      id: { ...id(), certificate: signer.cert, privateKey: signer.key, chain: [copy, tsa] },
      pageIndex: 0,
    });
    expect((await report(bytes)).detailed).toMatchObject({ intact: true, trusted: false });
  });

  it('a timestamp by a revoked authority is not trusted', async () => {
    const signed = await timestamped();
    const bytes = await appendValidationData(
      signed,
      evidence([await crl(true, { target: tsa })], []),
    );
    expect((await report(bytes)).detailed.timestamp).toMatchObject({ trusted: false });
  });

  it('a CRL without nextUpdate does not verify LTV, and a pinned signer stays revocable', async () => {
    const signed = await timestamped();
    const open = await appendValidationData(
      signed,
      evidence([await crl(false, { nextUpdate: false })], []),
    );
    expect((await report(open)).detailed.ltv).not.toBe('verified');
    const revoked = await appendValidationData(signed, evidence([await crl(true)], []));
    expect((await report(revoked, [der(root), der(leaf)])).detailed.trusted).toBe(false);
  });

  it('a document timestamp verifies against its byte range', async () => {
    const token = async (signed: Uint8Array) => {
      const request = new pki.TimeStampReq({
        version: 1,
        certReq: true,
        messageImprint: await pki.MessageImprint.create('SHA-256', asBuffer(signed)),
      });
      const reply = pki.TimeStampResp.fromBER(
        await (await timestampResponse(request.toSchema().toBER(false))).arrayBuffer(),
      );
      return new Uint8Array(reply.timeStampToken!.toSchema().toBER(false));
    };
    const good = await embed(token, 'ETSI.RFC3161');
    expect((await report(good)).detailed).toMatchObject({ intact: true, trusted: true });
    const forged = await embed(() => token(new Uint8Array([1, 2, 3])), 'ETSI.RFC3161');
    const rejected = await report(forged);
    expect([rejected.quick.intact, rejected.detailed.intact]).toEqual([false, false]);
  });

  it('a digital ID with a non-Latin name signs and verifies after it is saved and loaded', async () => {
    const { p12 } = await createSelfSignedId({
      name: '王五',
      organization: '测试公司',
      password: 'pw',
      days: 5,
    });
    const loaded = (await loadPkcs12(p12, 'pw')) as RsaDigitalId;
    expect(loaded.subject).toBe('王五');
    const bytes = await signDocument(await makeFixture('text'), { id: loaded, pageIndex: 0 });
    const { quick, detailed } = await report(bytes, [
      Uint8Array.from(
        forge.asn1.toDer(forge.pki.certificateToAsn1(loaded.certificate)).getBytes(),
        (v) => v.charCodeAt(0),
      ),
    ]);
    expect(quick).toMatchObject({ intact: true, signer: '王五' });
    expect(detailed).toMatchObject({ intact: true, trusted: true });
    expect(detailed.signer).toContain('王五');
  });

  it('the visible box draws a Chinese name in an embedded subset font', async () => {
    setCjkRegion('SC');
    setFallbackFontSource({
      bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
    });
    setCjkFontSource({
      bytes: new Uint8Array(readFileSync('tests/fixtures/fonts/NotoSansSC-Test.ttf')),
    });
    // the test font has only some characters: these two lines use them
    const bytes = await signDocument(await makeFixture('blank'), {
      id: { ...id(), subject: '中文' },
      pageIndex: 0,
      rect: { left: 72, bottom: 600, right: 372, top: 680 },
      reason: '测试',
      date: new Date(Date.UTC(2026, 11, 17)),
    });
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text).toMatch(/\/Subtype \/Type0 .*\/Encoding \/Identity-H/);
    expect(text).toContain('/FontFile2');
    const doc = await PdfDocument.open(bytes);
    expect(verifySignatures(doc, bytes)[0]).toMatchObject({ intact: true });
    flattenPage(doc, 0);
    const drawn = extractPageText(doc, 0).replace(/\s+/g, ' ');
    expect(drawn).toContain('Digitally signed by 中文');
    expect(drawn).toContain('Reason: 测试');
    expect(drawn).not.toContain('?');
    doc.dispose();
  });

  it('the visible box draws Korean, Arabic, Hebrew and Thai names', async () => {
    await loadFontPackage();
    serveOwnOrigin();
    configureFonts(undefined, 'http://localhost/');
    resetFallbackFonts();
    try {
      for (const name of ['김민준', 'محمد', 'דוד', 'สมชาย']) {
        const bytes = await signDocument(await makeFixture('blank'), {
          id: { ...id(), subject: name },
          pageIndex: 0,
          rect: { left: 72, bottom: 600, right: 372, top: 680 },
        });
        const doc = await PdfDocument.open(bytes);
        flattenPage(doc, 0);
        const drawn = extractPageText(doc, 0);
        // the letters: a right-to-left name may come back in another order
        for (const letter of name) expect(drawn).toContain(letter);
        expect(drawn).not.toContain('?');
        doc.dispose();
      }
    } finally {
      vi.unstubAllGlobals();
      resetFallbackFonts();
    }
  }, 120_000);

  it("a delegated OCSP responder counts only with ocsp-nocheck or the issuer's own evidence", async () => {
    const responder = (serial: string, nocheck: boolean) => {
      const made = certificate('Test responder', serial, root, rootKey);
      made.cert.setExtensions([
        { name: 'basicConstraints', cA: false },
        { name: 'keyUsage', critical: true, digitalSignature: true },
        { name: 'extKeyUsage', '1.3.6.1.5.5.7.3.9': true },
        ...(nocheck
          ? [{ id: '1.3.6.1.5.5.7.48.1.5', value: String.fromCharCode(0x05, 0x00) }]
          : []),
      ]);
      made.cert.sign(rootKey, forge.md.sha256.create());
      return made;
    };
    const signed = await timestamped();
    const ltv = async (ocsps: Uint8Array[]) =>
      (await report(await appendValidationData(signed, evidence([], ocsps)))).detailed.ltv;
    const targets = [{ cert: leaf }, { cert: tsa }];
    const plain = responder('21', false);
    const delegated = await ocspResponse(targets, plain.cert, plain.key);
    expect(await ltv([delegated])).not.toBe('verified');
    const vouchesForItself = await ocspResponse(
      [...targets, { cert: plain.cert }],
      plain.cert,
      plain.key,
    );
    expect(await ltv([vouchesForItself])).not.toBe('verified');
    expect(await ltv([delegated, await ocspResponse([{ cert: plain.cert }])])).toBe('verified');
    const revoked = await ocspResponse([{ cert: plain.cert, status: 'revoked' }]);
    expect(await ltv([delegated, revoked])).not.toBe('verified');
    const exempt = responder('22', true);
    expect(await ltv([await ocspResponse(targets, exempt.cert, exempt.key)])).toBe('verified');
    // a responder that cannot be revoked itself still does not vouch for another one
    const cleared = await ocspResponse([{ cert: plain.cert }], exempt.cert, exempt.key);
    expect(await ltv([delegated, cleared])).not.toBe('verified');
    const leafRevoked = await ocspResponse(
      [{ cert: leaf, status: 'revoked' }, { cert: tsa }],
      plain.cert,
      plain.key,
    );
    const { detailed } = await report(
      await appendValidationData(signed, evidence([], [leafRevoked])),
    );
    expect(detailed).toMatchObject({ intact: true, trusted: false });
  });

  it('an ECDSA signature completes its required field', async () => {
    const keys = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    const cert = new pki.Certificate();
    cert.version = 2;
    cert.serialNumber = new asn1.Integer({ value: 31 });
    cert.issuer = pkiCert(root).subject;
    cert.subject.typesAndValues.push(
      new pki.AttributeTypeAndValue({
        type: '2.5.4.3',
        value: new asn1.Utf8String({ value: 'ECDSA signer' }),
      }),
    );
    cert.notBefore.value = new Date(Date.now() - 86_400_000);
    cert.notAfter.value = new Date(Date.now() + 30 * 86_400_000);
    await cert.subjectPublicKeyInfo.importKey(keys.publicKey);
    await cert.sign(await cryptoKey(rootKey), 'SHA-256');
    const ecdsa = async (signed: Uint8Array) => {
      const cms = new pki.SignedData({
        version: 1,
        encapContentInfo: new pki.EncapsulatedContentInfo({ eContentType: '1.2.840.113549.1.7.1' }),
        certificates: [cert],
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
                  values: [new asn1.ObjectIdentifier({ value: '1.2.840.113549.1.7.1' })],
                }),
                new pki.Attribute({
                  type: '1.2.840.113549.1.9.4',
                  values: [
                    new asn1.OctetString({
                      valueHex: await crypto.subtle.digest('SHA-256', asBuffer(signed)),
                    }),
                  ],
                }),
              ],
            }),
          }),
        ],
      });
      await cms.sign(keys.privateKey, 0, 'SHA-256');
      return new Uint8Array(
        new pki.ContentInfo({ contentType: SIGNED_DATA, content: cms.toSchema(true) })
          .toSchema()
          .toBER(false),
      );
    };
    const rect = { left: 100, bottom: 100, right: 200, top: 130 };
    const first = await signDocument(await makeFixture('blank'), {
      id: id(),
      pageIndex: 0,
      rect,
      fieldName: 'First',
    });
    const bytes = await embed(ecdsa, undefined, first, {
      rect: { ...rect, bottom: 200, top: 230 },
      fieldName: 'Second',
    });
    const doc = await PdfDocument.open(bytes);
    expect(verifySignatures(doc, bytes)[1]!.intact).toBe(false);
    expect((await verifySignaturesDetailed(doc, bytes))[1]).toMatchObject({ intact: true });
    expect((await completedSignatureFields(doc, bytes)).size).toBe(2);
    doc.dispose();
  });
});
