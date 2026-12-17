// SPDX-License-Identifier: Apache-2.0
/** X.509 path validation and RFC 3161 tokens. No ambient/system trust is assumed. */
import * as asn1 from 'asn1js';
import * as pki from 'pkijs';
import { sameBytes as equalBytes } from '@gladoffice/platform/same-bytes';

export const SIGNED_DATA = '1.2.840.113549.1.7.2';
export const TST_INFO = '1.2.840.113549.1.9.16.1.4';
export const TIMESTAMP_ATTRIBUTE = '1.2.840.113549.1.9.16.2.14';
export const asBuffer = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;
export const certBytes = (cert: pki.Certificate) =>
  new Uint8Array(cert.toSchema(true).toBER(false));
export const certName = (cert: pki.Certificate) =>
  cert.subject.typesAndValues.map((v) => String(v.value.valueBlock.value)).join(', ');

export function cmsData(bytes: Uint8Array): pki.SignedData {
  const info = pki.ContentInfo.fromBER(asBuffer(bytes));
  if (info.contentType !== SIGNED_DATA) throw new Error('Expected CMS SignedData');
  const cms = new pki.SignedData({ schema: info.content });
  // CMS permits constructed OCTET STRINGs; PKI.js's TSTInfo verifier expects
  // a primitive valueHexView. Flatten only the encapsulated content bytes.
  if (cms.encapContentInfo.eContent)
    cms.encapContentInfo.eContent = new asn1.OctetString({
      valueHex: cms.encapContentInfo.eContent.getValue(),
    });
  return cms;
}

export interface ValidationMaterials {
  certificates: pki.Certificate[];
  crls: pki.CertificateRevocationList[];
  ocsps: pki.BasicOCSPResponse[];
}
export const emptyMaterials = (): ValidationMaterials => ({
  certificates: [],
  crls: [],
  ocsps: [],
});

export async function validateChain(
  cert: pki.Certificate,
  certificates: pki.Certificate[],
  roots: pki.Certificate[],
  date: Date,
  materials = emptyMaterials(),
  revocation = false,
) {
  if (!roots.length) return { result: false, resultMessage: 'No trusted certificates configured' };
  if (!signs(cert, 0xc0))
    return { result: false, resultMessage: 'Certificate key usage does not permit signing' };
  const pinned = roots.some((root) => equalBytes(certBytes(root), certBytes(cert)));
  // PKI.js drops certificates with the leaf's TBS and then takes the last one as the leaf,
  // so a second copy of the leaf's TBS would hand it another certificate to validate.
  const all = [...certificates, ...materials.certificates].filter(
    (c) => !equalBytes(c.tbsView, cert.tbsView),
  );
  // The leaf goes last: this is PKI.js's explicit target convention. Revocation is checked
  // below, not by PKI.js: it trusts an OCSP response without checking who signed it, and a
  // "good" answer there skips the CRLs.
  const engine = new pki.CertificateChainValidationEngine({
    certs: [...all, cert],
    trustedCerts: roots.filter((root) => !equalBytes(root.tbsView, cert.tbsView)),
    checkDate: date,
  });
  const chain = await engine.verify().catch(() => ({ result: false, resultMessage: '' }));
  const path = 'certificatePath' in chain ? chain.certificatePath : undefined;
  if (!chain.result || !path || !equalBytes(certBytes(path[0]!), certBytes(cert))) {
    if (!pinned) return { result: false, resultMessage: chain.resultMessage };
    // Pinning a leaf trusts that exact certificate, not it as a CA; with no issuer path,
    // there is nothing to check its revocation against.
    const valid = cert.notBefore.value <= date && date <= cert.notAfter.value;
    return {
      result: valid && !revocation,
      resultMessage: !valid
        ? 'Trusted certificate is outside its validity period'
        : revocation
          ? 'A pinned certificate has no revocation path'
          : '',
    };
  }
  for (let i = 0; i < path.length - 1; i++) {
    const status = await revocationStatus(path[i]!, path[i + 1]!, materials, date);
    if (status === 'revoked')
      return { result: false, resultMessage: 'One of the certificates has been revoked' };
    if (status === 'unknown' && revocation)
      return { result: false, resultMessage: 'No verified revocation data for a certificate' };
  }
  return chain;
}

const OCSP_SIGNING = '1.3.6.1.5.5.7.3.9';
const OCSP_NOCHECK = '1.3.6.1.5.5.7.48.1.5';

/** The certificate's key usage, when it has one, includes `bit` of its first byte. */
function signs(cert: pki.Certificate, bit: number): boolean {
  const usage = cert.extensions?.find((e) => e.extnID === '2.5.29.15')?.parsedValue as
    asn1.BitString | undefined;
  return !usage || !!(usage.valueBlock.valueHexView[0]! & bit);
}
const hashName = (oid: string) => pki.getCrypto(true).getAlgorithmByOID(oid, true).name;

/**
 * What a response may say (RFC 6960 4.2.2.2): anything when the issuer signed it, or a
 * responder it delegated to that cannot be revoked itself (id-pkix-ocsp-nocheck) or that the
 * issuer's own evidence says is good; only "revoked" from another delegated responder, since
 * a revoked responder can only lie in the other direction. The responder's own status is
 * checked with `checkResponder` false, so no responder vouches for itself or another.
 */
async function ocspAuthority(
  ocsp: pki.BasicOCSPResponse,
  issuer: pki.Certificate,
  materials: ValidationMaterials,
  date: Date,
  checkResponder: boolean,
): Promise<'any' | 'revoked' | null> {
  const signed = (by: pki.Certificate) =>
    pki
      .getCrypto(true)
      .verifyWithPublicKey(
        asBuffer(ocsp.tbsResponseData.tbsView),
        ocsp.signature,
        by.subjectPublicKeyInfo,
        ocsp.signatureAlgorithm,
      )
      .catch(() => false);
  if (await signed(issuer)) return 'any';
  const producedAt = ocsp.tbsResponseData.producedAt;
  let authority: 'revoked' | null = null;
  for (const responder of ocsp.certs ?? []) {
    const purposes = responder.extensions?.find((e) => e.extnID === '2.5.29.37')?.parsedValue as
      pki.ExtKeyUsage | undefined;
    if (
      purposes?.keyPurposes.includes(OCSP_SIGNING) &&
      signs(responder, 0x80) &&
      responder.issuer.isEqual(issuer.subject) &&
      responder.notBefore.value <= producedAt &&
      producedAt <= responder.notAfter.value &&
      (await responder.verify(issuer).catch(() => false)) &&
      (await signed(responder))
    ) {
      if (
        responder.extensions?.some((e) => e.extnID === OCSP_NOCHECK) ||
        (checkResponder &&
          (await revocationStatus(responder, issuer, materials, date, false)) === 'good')
      )
        return 'any';
      authority = 'revoked';
    }
  }
  return authority;
}

/**
 * Authentic, current evidence only (docs/spec/pdf-digital-signatures.md, Revocation and
 * LTV): any counted "revoked" wins over any "good".
 */
async function revocationStatus(
  cert: pki.Certificate,
  issuer: pki.Certificate,
  materials: ValidationMaterials,
  date: Date,
  checkResponder = true,
): Promise<'good' | 'revoked' | 'unknown'> {
  let good = false;
  for (const crl of materials.crls) {
    if (!crl.issuer.isEqual(cert.issuer) || !signs(issuer, 0x02)) continue;
    if (!(await crl.verify({ issuerCertificate: issuer }).catch(() => false))) continue;
    if (crl.isCertificateRevoked(cert)) return 'revoked';
    // A delta CRL or one for a single distribution point does not list every revocation;
    // without nextUpdate nothing says until when it holds.
    const partial = crl.crlExtensions?.extensions.some((e) =>
      ['2.5.29.27', '2.5.29.28'].includes(e.extnID),
    );
    if (!partial && crl.nextUpdate && crl.nextUpdate.value >= date) good = true;
  }
  for (const ocsp of materials.ocsps) {
    const matching = [];
    for (const single of ocsp.tbsResponseData.responses) {
      const id = new pki.CertID();
      try {
        await id.createForCertificate(cert, {
          hashAlgorithm: hashName(single.certID.hashAlgorithm.algorithmId),
          issuerCertificate: issuer,
        });
      } catch {
        continue;
      }
      const current = single.nextUpdate ? single.nextUpdate >= date : single.thisUpdate >= date;
      if (
        id.isEqual(single.certID) &&
        current &&
        single.thisUpdate.getTime() <= Date.now() + 300_000
      )
        matching.push(single);
    }
    const authority =
      matching.length && (await ocspAuthority(ocsp, issuer, materials, date, checkResponder));
    if (!authority) continue;
    for (const single of matching) {
      const tag = single.certStatus.idBlock.tagNumber;
      if (tag === 1) return 'revoked';
      if (tag === 0 && authority === 'any') good = true;
    }
  }
  return good ? 'good' : 'unknown';
}

export async function verifyTimestamp(
  token: Uint8Array,
  signature: Uint8Array,
  roots: pki.Certificate[],
  nonce?: asn1.Integer,
  materials?: ValidationMaterials,
) {
  const cms = cmsData(token);
  if (cms.encapContentInfo.eContentType !== TST_INFO || !cms.encapContentInfo.eContent)
    throw new Error('Timestamp has no TSTInfo');
  const info = pki.TSTInfo.fromBER(asBuffer(cms.encapContentInfo.eContent.valueBlock.valueHexView));
  if (nonce && (!info.nonce || !info.nonce.isEqual(nonce)))
    throw new Error('Timestamp nonce mismatch');
  if (info.genTime.getTime() > Date.now() + 300_000) throw new Error('Timestamp is in the future');
  // PKI.js verifies the token over its own TSTInfo, so the imprint is what ties it to `signature`.
  const imprint = await pki
    .getCrypto(true)
    .digest(hashName(info.messageImprint.hashAlgorithm.algorithmId), asBuffer(signature));
  if (
    !equalBytes(new Uint8Array(imprint), info.messageImprint.hashedMessage.valueBlock.valueHexView)
  )
    throw new Error('Timestamp message imprint mismatch');
  const verified = await cms.verify({
    signer: 0,
    data: asBuffer(signature),
    checkChain: false,
    extendedMode: true,
  });
  if (!verified.signatureVerified || !verified.signerCertificate)
    throw new Error('Timestamp signature or message imprint is invalid');
  const leaf = verified.signerCertificate;
  const eku = leaf.extensions?.find((e) => e.extnID === '2.5.29.37');
  const usages = eku?.parsedValue as pki.ExtKeyUsage | undefined;
  if (
    !eku?.critical ||
    usages?.keyPurposes.length !== 1 ||
    usages.keyPurposes[0] !== '1.3.6.1.5.5.7.3.8'
  )
    throw new Error('Certificate is not exclusively authorized for timestamping');
  const certificates = (cms.certificates ?? []).filter(
    (c): c is pki.Certificate => c instanceof pki.Certificate,
  );
  // a revoked authority's time must not become the validation date
  const chain = await validateChain(leaf, certificates, roots, info.genTime, materials);
  return {
    time: info.genTime,
    valid: true,
    trusted: chain.result,
    error: chain.result ? undefined : chain.resultMessage,
    certificates,
    signerCertificate: leaf,
  };
}

/**
 * The well-known timestamp servers the desktop app may reach over http (owner decision,
 * 2026-11-13; docs/spec/architecture.md, Connections narrowed at startup): exact addresses,
 * the same list as the desktop app's request check (`HTTP_TIMESTAMP_SERVERS` in
 * apps/desktop/native/core/src/fetch.rs; a test compares them). A web page keeps https only.
 */
export const DESKTOP_HTTP_TIMESTAMP_SERVERS: readonly string[] = [
  'http://timestamp.digicert.com/',
  'http://timestamp.globalsign.com/tsa/r45standard',
  'http://timestamp.sectigo.com/',
  'http://freetsa.org/tsr',
];

/** https, or (`native`: the desktop app sends it) one of the well-known http servers */
function timestampUrlAllowed(url: string, native: boolean): boolean {
  const u = new URL(url);
  if (u.protocol === 'https:') return true;
  return (
    native &&
    u.protocol === 'http:' &&
    !u.search &&
    !u.hash &&
    DESKTOP_HTTP_TIMESTAMP_SERVERS.includes(u.origin + u.pathname)
  );
}

/**
 * Sends only the signature hash; a trusted root must have been imported explicitly.
 * `native`: `fetcher` is the desktop app's own request, which may reach the well-known http
 * servers.
 */
export async function requestTimestamp(
  signature: Uint8Array,
  url: string,
  roots: pki.Certificate[],
  fetcher: typeof fetch = fetch,
  native = false,
): Promise<Uint8Array> {
  if (!timestampUrlAllowed(url, native)) throw new Error('The timestamp server must use HTTPS');
  if (!roots.length)
    throw new Error('Import the timestamp authority’s trusted root certificate first');
  const random = crypto.getRandomValues(new Uint8Array(16));
  random[0] = random[0]! & 0x7f;
  const nonce = new asn1.Integer({ valueHex: random.buffer });
  const request = new pki.TimeStampReq({
    version: 1,
    certReq: true,
    nonce,
    messageImprint: await pki.MessageImprint.create('SHA-256', asBuffer(signature)),
  });
  const response = await fetcher(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/timestamp-query',
      Accept: 'application/timestamp-reply',
    },
    body: request.toSchema().toBER(false),
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Timestamp server returned ${response.status}`);
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Timestamp server returned no body');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 2_000_000) throw new Error('Timestamp response exceeds the size limit');
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const reply = pki.TimeStampResp.fromBER(asBuffer(bytes));
  if (![0, 1].includes(reply.status.status) || !reply.timeStampToken)
    throw new Error('Timestamp request was rejected');
  const token = new Uint8Array(reply.timeStampToken.toSchema().toBER(false));
  const verification = await verifyTimestamp(token, signature, roots, nonce);
  if (!verification.trusted)
    throw new Error(verification.error ?? 'Timestamp certificate is not trusted');
  return token;
}

export async function timestampCms(
  cmsDer: Uint8Array,
  url: string,
  roots: Uint8Array[],
  fetcher?: typeof fetch,
): Promise<Uint8Array> {
  // a fetch of the host is the desktop app's own request (SignOptions.fetch)
  const native = fetcher !== undefined;
  const cms = cmsData(cmsDer);
  const signer = cms.signerInfos[0];
  if (!signer) throw new Error('No CMS signer');
  const token = await requestTimestamp(
    signer.signature.valueBlock.valueHexView,
    url,
    roots.map((b) => pki.Certificate.fromBER(asBuffer(b))),
    fetcher,
    native,
  );
  signer.unsignedAttrs ??= new pki.SignedAndUnsignedAttributes({ type: 1, attributes: [] });
  signer.unsignedAttrs.attributes = signer.unsignedAttrs.attributes.filter(
    (a) => a.type !== TIMESTAMP_ATTRIBUTE,
  );
  signer.unsignedAttrs.attributes.push(
    new pki.Attribute({
      type: TIMESTAMP_ATTRIBUTE,
      values: [pki.ContentInfo.fromBER(asBuffer(token)).toSchema()],
    }),
  );
  return new Uint8Array(
    new pki.ContentInfo({ contentType: SIGNED_DATA, content: cms.toSchema(true) })
      .toSchema()
      .toBER(false),
  );
}
