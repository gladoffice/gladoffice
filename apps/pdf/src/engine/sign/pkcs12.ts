// SPDX-License-Identifier: Apache-2.0
/** Digital IDs: PKCS#12 loading and self-signed creation (node-forge). */
import forge from 'node-forge';
import type { Certificate } from 'pkijs';
import { PdfError } from '../errors';

export interface RsaDigitalId {
  privateKey: forge.pki.rsa.PrivateKey;
  certificate: forge.pki.Certificate;
  /** Issuer chain (excluding the signer certificate). */
  chain: forge.pki.Certificate[];
  subject: string;
  issuer: string;
  email?: string;
  notBefore: Date;
  notAfter: Date;
  serialNumber: string;
  selfSigned: boolean;
}

/** An ID with an elliptic curve key (ec.ts); `hash` is the digest that goes with its curve. */
export interface EcDigitalId extends Pick<RsaDigitalId, 'subject' | 'selfSigned'> {
  ecKey: CryptoKey;
  hash: string;
  /** The signer certificate, then its issuer chain. */
  certificates: Certificate[];
}

export type DigitalId = RsaDigitalId | EcDigitalId;

function attr(
  cert: forge.pki.Certificate,
  side: 'subject' | 'issuer',
  name: string,
): string | undefined {
  const f = cert[side].getField(name) as { value?: string } | null;
  return f?.value;
}

/**
 * forge keeps a parsed UTF8String name as its UTF-8 bytes but encodes the value again when it
 * writes the name (the CMS issuer, a certificate lookup): decode them once, after parsing.
 */
export function decodeNames(cert: forge.pki.Certificate): forge.pki.Certificate {
  for (const a of [...cert.subject.attributes, ...cert.issuer.attributes]) {
    // @types/node-forge types valueTagClass as a Class; forge stores the value's ASN.1 type
    if (Number(a.valueTagClass) !== forge.asn1.Type.UTF8 || typeof a.value !== 'string') continue;
    try {
      a.value = forge.util.decodeUtf8(a.value);
    } catch {
      /* not UTF-8 after all: keep the bytes */
    }
  }
  return cert;
}

export function displayName(
  cert: forge.pki.Certificate,
  side: 'subject' | 'issuer' = 'subject',
): string {
  return (
    attr(cert, side, 'CN') ??
    attr(cert, side, 'O') ??
    attr(cert, side, 'E') ??
    cert[side].attributes.map((a) => `${a.shortName ?? a.name}=${a.value}`).join(', ')
  );
}

/** Bytes as a forge binary string. */
export function toBinary(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  return s;
}

export function fromBinary(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/** Load a .p12/.pfx file. */
export async function loadPkcs12(bytes: Uint8Array, password: string): Promise<DigitalId> {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(toBinary(bytes));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new PdfError(
      /mac|password|invalid/i.test(msg) ? 'WRONG_PASSWORD' : 'INVALID_FILE',
      'Cannot open the digital ID: ' + msg,
    );
  }
  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  const keys = keyBags
    .map((b) => b.key as forge.pki.rsa.PrivateKey | undefined)
    .filter((k): k is forge.pki.rsa.PrivateKey => !!k);
  const certs = certBags
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => !!c)
    .map(decodeNames);
  if (!keyBags.length) throw new PdfError('INVALID_FILE', 'The digital ID contains no private key');
  for (const key of keys) {
    const signer = certs.find((c) => {
      const pub = c.publicKey as forge.pki.rsa.PublicKey;
      return !!pub.n && pub.n.equals(key.n) && pub.e.equals(key.e);
    });
    if (signer) return describe(key, signer, issuerChain(signer, certs));
  }
  // forge leaves the ASN.1 of a key or certificate that is not RSA in its bag
  const otherKeys = keyBags.flatMap((b) => (b.key ? [] : [b.asn1]));
  if (otherKeys.length) {
    const ders = certBags.map((b) => {
      const cert = b.cert ? forge.pki.certificateToAsn1(b.cert) : b.asn1;
      return fromBinary(forge.asn1.toDer(cert).getBytes());
    });
    return (await import('./ec')).loadEcId(otherKeys, ders);
  }
  throw new PdfError('INVALID_FILE', 'The digital ID has no certificate for its private key');
}

/** The signer's issuers found in `certs`, nearest first; other identities stay out of the PDF. */
function issuerChain(
  cert: forge.pki.Certificate,
  certs: forge.pki.Certificate[],
): forge.pki.Certificate[] {
  const chain: forge.pki.Certificate[] = [];
  for (let current = cert; !current.isIssuer(current);) {
    const issuer = certs.find((c) => {
      try {
        return !chain.includes(c) && c !== cert && c.verify(current);
      } catch {
        return false;
      }
    });
    if (!issuer) break;
    chain.push(issuer);
    current = issuer;
  }
  return chain;
}

function describe(
  key: forge.pki.rsa.PrivateKey,
  cert: forge.pki.Certificate,
  chain: forge.pki.Certificate[],
): RsaDigitalId {
  return {
    privateKey: key,
    certificate: cert,
    chain,
    subject: displayName(cert),
    issuer: displayName(cert, 'issuer'),
    email: attr(cert, 'subject', 'E'),
    notBefore: cert.validity.notBefore,
    notAfter: cert.validity.notAfter,
    serialNumber: cert.serialNumber,
    selfSigned: cert.isIssuer(cert),
  };
}

interface SelfSignedOptions {
  name: string;
  email?: string;
  organization?: string;
  country?: string;
  /** Validity in days (default 5 years). */
  days?: number;
  password: string;
  /** RSA key size; 2048 by default (3072 is slower in pure JS). */
  bits?: 2048 | 3072 | 4096;
}

/** RSA key pair: WebCrypto when available (fast, native), pure-JS forge otherwise. */
async function generateKeyPair(bits: number): Promise<forge.pki.rsa.KeyPair> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const pair = await subtle.generateKey(
        {
          name: 'RSASSA-PKCS1-v1_5',
          modulusLength: bits,
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: 'SHA-256',
        },
        true,
        ['sign', 'verify'],
      );
      const pkcs8 = new Uint8Array(await subtle.exportKey('pkcs8', pair.privateKey));
      const privateKey = forge.pki.privateKeyFromAsn1(
        forge.asn1.fromDer(toBinary(pkcs8)),
      ) as forge.pki.rsa.PrivateKey;
      const publicKey = forge.pki.setRsaPublicKey(privateKey.n, privateKey.e);
      return { privateKey, publicKey };
    } catch {
      /* fall through to forge */
    }
  }
  return forge.pki.rsa.generateKeyPair({ bits, e: 0x10001 });
}

/** Create a self-signed digital ID and return it together with its .p12 bytes. */
export async function createSelfSignedId(
  opts: SelfSignedOptions,
): Promise<{ id: RsaDigitalId; p12: Uint8Array }> {
  const keys = await generateKeyPair(opts.bits ?? 2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = forge.util.bytesToHex(forge.random.getBytesSync(16)).replace(/^[89a-f]/, '1');
  const now = new Date();
  cert.validity.notBefore = new Date(now.getTime() - 60_000);
  cert.validity.notAfter = new Date(now.getTime() + (opts.days ?? 365 * 5) * 86_400_000);
  // forge writes PrintableString by default, which cannot hold most names.
  const utf8 = forge.asn1.Type.UTF8 as unknown as forge.asn1.Class;
  const attrs: forge.pki.CertificateField[] = [
    { name: 'commonName', value: opts.name, valueTagClass: utf8 },
  ];
  if (opts.email) attrs.push({ name: 'emailAddress', value: opts.email });
  if (opts.organization)
    attrs.push({ name: 'organizationName', value: opts.organization, valueTagClass: utf8 });
  if (opts.country) attrs.push({ name: 'countryName', value: opts.country });
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, nonRepudiation: true, keyEncipherment: true },
    // email protection for older readers, then document signing (RFC 9336)
    { name: 'extKeyUsage', emailProtection: true, '1.3.6.1.5.5.7.3.36': true },
    { name: 'subjectKeyIdentifier' },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], opts.password, {
    algorithm: 'aes256',
    friendlyName: opts.name,
    generateLocalKeyId: true,
  });
  const der = forge.asn1.toDer(p12Asn1).getBytes();
  return { id: describe(keys.privateKey, cert, []), p12: fromBinary(der) };
}
