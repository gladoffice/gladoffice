// SPDX-License-Identifier: Apache-2.0
/** Digital IDs with an elliptic curve key: PKI.js and WebCrypto, as node-forge knows only RSA. */
import * as asn1 from 'asn1js';
import forge from 'node-forge';
import * as pki from 'pkijs';
import { PdfError } from '../errors';
import { asBuffer, certName, SIGNED_DATA } from './pki';
import type { EcDigitalId } from './pkcs12';

const EC_PUBLIC_KEY = '1.2.840.10045.2.1';
const ID_DATA = '1.2.840.113549.1.7.1';
/** RFC 5480's curves, each with the digest ISO/TS 32002 (5.1.3) allows for it and its width. */
const CURVES: Record<string, [name: string, hash: string, size: number]> = {
  '1.2.840.10045.3.1.7': ['P-256', 'SHA-256', 32],
  '1.3.132.0.34': ['P-384', 'SHA-384', 48],
  '1.3.132.0.35': ['P-521', 'SHA-512', 66],
};

/** The curve and private value of a PKCS#8 key; null for another algorithm or curve. */
function readKey(info: forge.asn1.Asn1) {
  const [, algorithm, key] = info.value as forge.asn1.Asn1[];
  const [type, curveId] = algorithm!.value as forge.asn1.Asn1[];
  if (forge.asn1.derToOid(type!.value as string) !== EC_PUBLIC_KEY) return null;
  if (curveId?.type !== forge.asn1.Type.OID) return null;
  const curve = CURVES[forge.asn1.derToOid(curveId.value as string)];
  if (!curve) return null;
  const [crv, hash, size] = curve;
  const secret = (forge.asn1.fromDer(key!.value as string).value as forge.asn1.Asn1[])[1]!;
  // a JWK needs the full width, which some writers of PKCS#8 do not keep
  const d = forge.util.encode64((secret.value as string).slice(-size).padStart(size, '\0'));
  return { crv, hash, d: d.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '') };
}

/** The digital ID of the first of `keys` (PKCS#8) that has its certificate among `ders`. */
export async function loadEcId(keys: forge.asn1.Asn1[], ders: Uint8Array[]): Promise<EcDigitalId> {
  const readable = keys.map(readKey).filter((key) => key !== null);
  if (!readable.length)
    throw new PdfError('UNSUPPORTED_KEY', 'The digital ID uses a key that is not supported');
  const certs = ders.map((der) => pki.Certificate.fromBER(asBuffer(der)));
  const { subtle } = crypto;
  for (const { crv, hash, d } of readable)
    for (const cert of certs) {
      const jwk = cert.subjectPublicKeyInfo.toJSON() as JsonWebKey;
      if (jwk.crv !== crv) continue;
      const ecdsa = { name: 'ECDSA', namedCurve: crv, hash };
      try {
        // The public half comes from the certificate: PKCS#8 may leave it out, and browsers
        // differ in the PKCS#8 forms they take. A trial signature shows that the halves match.
        const ecKey = await subtle.importKey('jwk', { ...jwk, d }, ecdsa, false, ['sign']);
        const shown = await subtle.importKey('jwk', jwk, ecdsa, false, ['verify']);
        const trial = await subtle.sign(ecdsa, ecKey, new Uint8Array(1));
        if (!(await subtle.verify(ecdsa, shown, trial, new Uint8Array(1)))) continue;
        const commonName = cert.subject.typesAndValues.find((v) => v.type === '2.5.4.3');
        return {
          ecKey,
          hash,
          certificates: await withIssuers(cert, certs),
          subject: commonName ? String(commonName.value.valueBlock.value) : certName(cert),
          selfSigned: cert.issuer.isEqual(cert.subject),
        };
      } catch {
        /* the key of another certificate */
      }
    }
  throw new PdfError('INVALID_FILE', 'The digital ID has no certificate for its private key');
}

/** `cert` and its issuers found in `certs`, nearest first. */
async function withIssuers(cert: pki.Certificate, certs: pki.Certificate[]) {
  const path = [cert];
  // the path grows while it is walked
  for (const child of path)
    for (const issuer of certs) {
      if (path.includes(issuer) || !issuer.subject.isEqual(child.issuer)) continue;
      if (!(await child.verify(issuer).catch(() => false))) continue;
      path.push(issuer);
      break;
    }
  return path;
}

/** PKI.js drops only one leading zero byte; DER allows no spare one, and OpenSSL refuses it. */
function minimal(n: asn1.BaseBlock) {
  const bytes = (n as asn1.Integer).valueBlock.valueHexView;
  let zeros = 0;
  while (!bytes[zeros] && bytes[zeros + 1]! < 0x80) zeros++;
  return new asn1.Integer({ valueHex: asBuffer(bytes.subarray(zeros)) });
}

/** Detached SignedData over `data` with ECDSA (RFC 5753), as `signDetached` makes it for RSA. */
export async function signDetachedEc(data: Uint8Array, id: EcDigitalId, signingTime: Date) {
  const digest = await crypto.subtle.digest(id.hash, asBuffer(data));
  const { issuer, serialNumber } = id.certificates[0]!;
  const attribute = (type: string, value: asn1.BaseBlock) =>
    new pki.Attribute({ type: `1.2.840.113549.1.9.${type}`, values: [value] });
  // in DER order, shortest first, as in cms.ts
  const attributes = [
    attribute('3', new asn1.ObjectIdentifier({ value: ID_DATA })),
    attribute('5', new asn1.UTCTime({ valueDate: signingTime })),
    attribute('4', new asn1.OctetString({ valueHex: digest })),
  ];
  const signer = new pki.SignerInfo({
    version: 1,
    sid: new pki.IssuerAndSerialNumber({ issuer, serialNumber }),
    signedAttrs: new pki.SignedAndUnsignedAttributes({ type: 0, attributes }),
  });
  const cms = new pki.SignedData({
    version: 1,
    encapContentInfo: new pki.EncapsulatedContentInfo({ eContentType: ID_DATA }),
    certificates: id.certificates,
    signerInfos: [signer],
  });
  await cms.sign(id.ecKey, 0, id.hash);
  const pair = asn1.fromBER(signer.signature.getValue()).result as asn1.Sequence;
  const value = pair.valueBlock.value.map(minimal);
  signer.signature = new asn1.OctetString({ valueHex: new asn1.Sequence({ value }).toBER(false) });
  // RFC 5754: SHA-2 identifiers are written without parameters; PKI.js writes NULL
  for (const used of [...cms.digestAlgorithms, signer.digestAlgorithm]) delete used.algorithmParams;
  const info = new pki.ContentInfo({ contentType: SIGNED_DATA, content: cms.toSchema(true) });
  return new Uint8Array(info.toSchema().toBER(false));
}
