// SPDX-License-Identifier: Apache-2.0
/** Signature verification: PDFium reads the fields, node-forge checks the CMS. */
import forge from 'node-forge';
import type { PdfDocument } from '../pdfium/document';
import { readI32, readUtf16, readUtf8, withAlloc } from '../pdfium/memory';
import { decodeNames, displayName, fromBinary, toBinary } from './pkcs12';

export interface SignatureReport {
  index: number;
  fieldName?: string;
  signer: string;
  issuer: string;
  selfSigned: boolean;
  signingTime?: Date;
  reason: string;
  subFilter: string;
  /** Digest over the ByteRange matches the signed attribute and the RSA signature verifies. */
  intact: boolean;
  /** Certificate validity dates hold at the signing time (or now). */
  certificateValid: boolean;
  /** The ByteRange covers the whole file (no later changes). */
  coversWholeDocument: boolean;
  /** DocMDP permission level when the signature certifies the document. */
  docMdp: number;
  trusted?: boolean;
  chainError?: string;
  timestamp?: { time?: Date; valid: boolean; trusted: boolean; error?: string };
  ltv?: 'verified' | 'incomplete' | 'absent';
  error?: string;
}

interface SignerInfo {
  version: number;
  issuerAndSerial: forge.asn1.Asn1;
  digestAlgorithm: string;
  authenticatedAttributes?: forge.asn1.Asn1;
  signatureAlgorithm: string;
  signature: string;
}

/** Pull the first SignerInfo out of a SignedData ASN.1 structure. */
function parseSigner(signedData: forge.asn1.Asn1): SignerInfo | null {
  // SignedData ::= SEQUENCE { version, digestAlgorithms, contentInfo, [0] certs, [1] crls, signerInfos }
  const sd = signedData.value as forge.asn1.Asn1[];
  const signerInfos = sd[sd.length - 1]!.value as forge.asn1.Asn1[];
  const si = signerInfos[0];
  if (!si) return null;
  const v = si.value as forge.asn1.Asn1[];
  let i = 0;
  const version = forge.asn1.derToInteger(v[i++]!.value as string);
  const issuerAndSerial = v[i++]!;
  const digestAlgorithm = forge.asn1.derToOid(
    (v[i++]!.value as forge.asn1.Asn1[])[0]!.value as string,
  );
  let authenticatedAttributes: forge.asn1.Asn1 | undefined;
  if (v[i]!.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && v[i]!.type === 0)
    authenticatedAttributes = v[i++];
  const signatureAlgorithm = forge.asn1.derToOid(
    (v[i++]!.value as forge.asn1.Asn1[])[0]!.value as string,
  );
  const signature = v[i++]!.value as string;
  return {
    version,
    issuerAndSerial,
    digestAlgorithm,
    authenticatedAttributes,
    signatureAlgorithm,
    signature,
  };
}

function mdFor(oid: string): forge.md.MessageDigest | null {
  switch (oid) {
    case forge.pki.oids.sha256:
      return forge.md.sha256.create();
    case forge.pki.oids.sha384:
      return forge.md.sha384.create();
    case forge.pki.oids.sha512:
      return forge.md.sha512.create();
    case forge.pki.oids.sha1:
      return forge.md.sha1.create();
    default:
      return null;
  }
}

function attrValue(attrs: forge.asn1.Asn1, oid: string): forge.asn1.Asn1 | null {
  for (const a of attrs.value as forge.asn1.Asn1[]) {
    const [type, set] = a.value as forge.asn1.Asn1[];
    if (forge.asn1.derToOid(type!.value as string) === oid)
      return (set!.value as forge.asn1.Asn1[])[0] ?? null;
  }
  return null;
}

/**
 * RSASSA-PKCS1-v1_5 with exactly one accepted encoding: the decrypted block must be the
 * canonical DER DigestInfo of `digestOid` and `digest` (with NULL parameters, or without
 * them as some signers write it). node-forge's own check parses the block leniently and
 * lets extra data into the algorithm identifier, the room a forgery against a
 * small-exponent key needs (digitalbazaar/forge#1149); its 'NONE' scheme compares the
 * unpadded block byte for byte instead.
 */
export function rsaSignatureVerifies(
  key: forge.pki.rsa.PublicKey,
  digestOid: string,
  digest: string,
  signature: string,
): boolean {
  const { asn1 } = forge;
  const encoding = (params: boolean) =>
    asn1
      .toDer(
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
          asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
            asn1.create(
              asn1.Class.UNIVERSAL,
              asn1.Type.OID,
              false,
              asn1.oidToDer(digestOid).getBytes(),
            ),
            ...(params ? [asn1.create(asn1.Class.UNIVERSAL, asn1.Type.NULL, false, '')] : []),
          ]),
          asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, digest),
        ]),
      )
      .getBytes();
  return [true, false].some((params) => {
    try {
      return key.verify(encoding(params), signature, 'NONE');
    } catch {
      return false;
    }
  });
}

/** The CMS encapsulated content (eContent), or null when the signature is detached. */
function encapsulatedContent(signedData: forge.asn1.Asn1): string | null {
  const info = (signedData.value as forge.asn1.Asn1[])[2]!.value as forge.asn1.Asn1[];
  const explicit = info[1];
  if (!explicit) return null;
  // BER allows a constructed OCTET STRING: its parts concatenated are the content.
  const octets = (node: forge.asn1.Asn1): string =>
    Array.isArray(node.value) ? node.value.map(octets).join('') : node.value;
  return octets((explicit.value as forge.asn1.Asn1[])[0]!);
}

/**
 * What the CMS must sign for this subfilter, in place of the byte range itself
 * (docs/spec/pdf-digital-signatures.md, Validation). A CMS can carry its own content and
 * verify over that: accepting it would let any genuine signature vouch for any PDF.
 */
function signedContent(subFilter: string, signedData: forge.asn1.Asn1, data: Uint8Array): string {
  const content = encapsulatedContent(signedData);
  switch (subFilter) {
    case 'adbe.pkcs7.detached':
    case 'ETSI.CAdES.detached':
      if (content !== null) throw new Error('The signature carries its own content');
      return toBinary(data);
    case 'adbe.pkcs7.sha1': {
      const md = forge.md.sha1.create();
      md.update(toBinary(data));
      if (content !== md.digest().getBytes()) throw new Error('Document digest mismatch');
      return content;
    }
    case 'ETSI.RFC3161': {
      if (content === null) throw new Error('Document timestamp has no TSTInfo');
      // TSTInfo ::= SEQUENCE { version, policy, messageImprint SEQUENCE { algorithm, digest }, ... }
      const imprint = (forge.asn1.fromDer(content).value as forge.asn1.Asn1[])[2]!
        .value as forge.asn1.Asn1[];
      const md = mdFor(
        forge.asn1.derToOid((imprint[0]!.value as forge.asn1.Asn1[])[0]!.value as string),
      );
      if (!md) throw new Error('Unsupported timestamp digest');
      md.update(toBinary(data));
      if (imprint[1]!.value !== md.digest().getBytes()) throw new Error('Document digest mismatch');
      return content;
    }
    default:
      throw new Error(`Unsupported signature format ${subFilter}`);
  }
}

/** Verify one CMS blob over the content `signedContent` gives for `subFilter`. */
function verifyCms(
  cmsDer: Uint8Array,
  data: Uint8Array,
): { intact: boolean; signer?: forge.pki.Certificate; signingTime?: Date; error?: string } {
  try {
    const contentInfo = forge.asn1.fromDer(toBinary(cmsDer));
    const ci = contentInfo.value as forge.asn1.Asn1[];
    const signedData = (ci[1]!.value as forge.asn1.Asn1[])[0]!;
    const p7 = forge.pkcs7.messageFromAsn1(contentInfo) as forge.pkcs7.PkcsSignedData;
    const signer = parseSigner(signedData);
    if (!signer) return { intact: false, error: 'No signer' };
    const certs = (p7.certificates ?? []).map(decodeNames);
    // A serial is only unique within its issuing CA.
    const serialAsn = (signer.issuerAndSerial.value as forge.asn1.Asn1[])[1]!;
    const serial = forge.util.bytesToHex(serialAsn.value as string).replace(/^0+(?=.)/, '');
    const issuer = (signer.issuerAndSerial.value as forge.asn1.Asn1[])[0]!;
    const cert = certs.find(
      (c) =>
        c.serialNumber.replace(/^0+(?=.)/, '').toLowerCase() === serial.toLowerCase() &&
        forge.asn1.toDer(forge.pki.distinguishedNameToAsn1(c.issuer)).getBytes() ===
          forge.asn1.toDer(issuer).getBytes(),
    );
    if (!cert) return { intact: false, error: 'No certificate' };
    const md = mdFor(signer.digestAlgorithm);
    if (!md)
      return { intact: false, signer: cert, error: `Unsupported digest ${signer.digestAlgorithm}` };
    md.update(toBinary(data));
    const contentDigest = md.digest().getBytes();
    let signingTime: Date | undefined;
    let signedBytes: string;
    if (signer.authenticatedAttributes) {
      const mdAttr = attrValue(signer.authenticatedAttributes, forge.pki.oids.messageDigest);
      if (!mdAttr || (mdAttr.value as string) !== contentDigest)
        return { intact: false, signer: cert, error: 'Document digest mismatch' };
      const timeAttr = attrValue(signer.authenticatedAttributes, forge.pki.oids.signingTime);
      if (timeAttr) {
        const raw = timeAttr.value as string;
        signingTime =
          timeAttr.type === forge.asn1.Type.UTCTIME
            ? forge.asn1.utcTimeToDate(raw)
            : forge.asn1.generalizedTimeToDate(raw);
      }
      // Signature is over the DER of the attributes as an explicit SET.
      const set = forge.asn1.create(
        forge.asn1.Class.UNIVERSAL,
        forge.asn1.Type.SET,
        true,
        signer.authenticatedAttributes.value as forge.asn1.Asn1[],
      );
      signedBytes = forge.asn1.toDer(set).getBytes();
    } else {
      signedBytes = toBinary(data);
    }
    const md2 = mdFor(signer.digestAlgorithm)!;
    md2.update(signedBytes);
    const pub = cert.publicKey as forge.pki.rsa.PublicKey;
    const ok = rsaSignatureVerifies(
      pub,
      signer.digestAlgorithm,
      md2.digest().getBytes(),
      signer.signature,
    );
    return {
      intact: ok,
      signer: cert,
      signingTime,
      error: ok ? undefined : 'Signature does not verify',
    };
  } catch (e) {
    return { intact: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Number of signed signature fields. PDFium counts every /Sig field,
 * including unsigned ones, so check for contents.
 */
export function countSignatures(doc: PdfDocument): number {
  const m = doc.m;
  let n = 0;
  const count = m.FPDF_GetSignatureCount(doc.handle);
  for (let i = 0; i < count; i++) {
    const sig = m.FPDF_GetSignatureObject(doc.handle, i);
    if (sig && m.FPDFSignatureObj_GetContents(sig, 0, 0) > 0) n++;
  }
  return n;
}

/** A certification signature allows no changes (DocMDP P 1), so nothing may be signed. */
export function certifiedWithoutChanges(doc: PdfDocument): boolean {
  const m = doc.m;
  for (let i = 0; i < m.FPDF_GetSignatureCount(doc.handle); i++) {
    const sig = m.FPDF_GetSignatureObject(doc.handle, i);
    if (sig && m.FPDFSignatureObj_GetDocMDPPermission(sig) === 1) return true;
  }
  return false;
}

/** Verify every signature in an open document against its bytes (unsigned fields are skipped). */
export function verifySignatures(
  doc: PdfDocument,
  bytes: Uint8Array,
  /** `content`: what the CMS must sign (signedContent); `range`: the byte range's bytes. */
  inspect?: (
    report: SignatureReport,
    cms: Uint8Array,
    content: Uint8Array,
    range: Uint8Array,
  ) => void,
): SignatureReport[] {
  const m = doc.m;
  const out: SignatureReport[] = [];
  const count = m.FPDF_GetSignatureCount(doc.handle);
  for (let i = 0; i < count; i++) {
    const sig = m.FPDF_GetSignatureObject(doc.handle, i);
    if (!sig) continue;
    const report: SignatureReport = {
      index: out.length,
      signer: '',
      issuer: '',
      selfSigned: false,
      reason: '',
      subFilter: '',
      intact: false,
      certificateValid: false,
      coversWholeDocument: false,
      docMdp: 0,
    };
    report.subFilter = readUtf8(m, (b, l) => m.FPDFSignatureObj_GetSubFilter(sig, b, l));
    report.reason = readUtf16(m, (b, l) => m.FPDFSignatureObj_GetReason(sig, b, l));
    report.docMdp = m.FPDFSignatureObj_GetDocMDPPermission(sig);
    const rangeCount = m.FPDFSignatureObj_GetByteRange(sig, 0, 0);
    const range = withAlloc(m, Math.max(4, rangeCount) * 4, (p) => {
      m.FPDFSignatureObj_GetByteRange(sig, p, rangeCount);
      return Array.from({ length: rangeCount }, (_, k) => readI32(m, p + k * 4));
    });
    const contentsLen = m.FPDFSignatureObj_GetContents(sig, 0, 0);
    const contents = withAlloc(m, Math.max(1, contentsLen), (p) => {
      m.FPDFSignatureObj_GetContents(sig, p, contentsLen);
      return new Uint8Array(
        (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
        p,
        contentsLen,
      ).slice();
    });
    if (contentsLen === 0) continue; // unsigned field
    if (range.length !== 4) {
      out.push({ ...report, error: 'Signature has no ByteRange' });
      continue;
    }
    const [a, b, c, d] = range as [number, number, number, number];
    if (
      a !== 0 ||
      !range.every((n) => Number.isSafeInteger(n) && n >= 0) ||
      b <= 0 ||
      c <= b ||
      c + d > bytes.length
    ) {
      out.push({ ...report, error: 'ByteRange outside the file' });
      continue;
    }
    // Only the signature hex string may be omitted, never a page or object.
    const gap = toBinary(bytes.subarray(b, c));
    if (
      !/^<[\da-f\s]*>$/i.test(gap) ||
      forge.util.hexToBytes(gap.slice(1, -1).replace(/\s/g, '')) !== toBinary(contents)
    ) {
      out.push({ ...report, error: 'ByteRange does not exclude exactly the signature Contents' });
      continue;
    }
    const data = new Uint8Array(b + d);
    data.set(bytes.subarray(a, a + b), 0);
    data.set(bytes.subarray(c, c + d), b);
    // Strip the DER padding zeros PDFium keeps from the hex placeholder.
    const trimmed = trimDer(contents);
    report.coversWholeDocument = c + d === bytes.length;
    let content: Uint8Array;
    try {
      const contentInfo = forge.asn1.fromDer(toBinary(trimmed));
      const signedData = (
        (contentInfo.value as forge.asn1.Asn1[])[1]!.value as forge.asn1.Asn1[]
      )[0]!;
      content = fromBinary(signedContent(report.subFilter, signedData, data));
    } catch (e) {
      out.push({ ...report, error: e instanceof Error ? e.message : String(e) });
      continue;
    }
    const v = verifyCms(trimmed, content);
    report.intact = v.intact;
    report.error = v.error;
    if (v.signer) {
      report.signer = displayName(v.signer);
      report.issuer = displayName(v.signer, 'issuer');
      report.selfSigned = v.signer.isIssuer(v.signer);
      // CMS signingTime is a claim; only a trusted timestamp can establish a
      // historical validation time (handled by verifySignaturesDetailed).
      const at = new Date();
      report.certificateValid =
        v.signer.validity.notBefore <= at && at <= v.signer.validity.notAfter;
    }
    report.signingTime = v.signingTime;
    inspect?.(report, trimmed, content, data);
    out.push(report);
  }
  return out;
}

/**
 * The first value of /Contents, without the zero bytes that pad it. LibreOffice writes BER, whose
 * length byte 0x80 leaves a value open until two zero bytes end it.
 */
function trimDer(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 2 || bytes[0] !== 0x30) return bytes;
  let at = 0;
  let open = 0;
  do {
    if (open && !bytes[at] && !bytes[at + 1]) {
      at += 2;
      open--;
      continue;
    }
    let length = bytes[at + 1]!;
    at += 2;
    if (length === 0x80) {
      open++;
      continue;
    }
    if (length > 0x80) {
      let size = 0;
      for (const end = at + length - 0x80; at < end; at++) size = size * 256 + bytes[at]!;
      length = size;
    }
    at += length;
  } while (open && at < bytes.length);
  return bytes.subarray(0, Math.min(bytes.length, at));
}
