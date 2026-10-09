/** Detached CMS/PKCS#7 signatures (node-forge). */
import forge from 'node-forge';
import type { DigitalId } from './pkcs12';
import { fromBinary } from './pkcs12';

function toBinary(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  return s;
}

/** SHA-256 of `data` as raw bytes. */
export function sha256(data: Uint8Array): Uint8Array {
  const md = forge.md.sha256.create();
  md.update(toBinary(data));
  return fromBinary(md.digest().getBytes());
}

/**
 * Detached SignedData over `data` (content omitted), SHA-256 + RSA PKCS#1 v1.5,
 * with contentType / messageDigest / signingTime signed attributes.
 */
export function signDetached(
  data: Uint8Array,
  id: DigitalId,
  signingTime = new Date(),
): Uint8Array {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(toBinary(data));
  p7.addCertificate(id.certificate);
  for (const c of id.chain) p7.addCertificate(c);
  p7.addSigner({
    key: id.privateKey,
    certificate: id.certificate,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: signingTime as unknown as string },
    ],
  });
  p7.sign({ detached: true });
  return fromBinary(forge.asn1.toDer(p7.toAsn1()).getBytes());
}
