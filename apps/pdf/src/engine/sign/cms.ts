// SPDX-License-Identifier: Apache-2.0
/** Detached CMS/PKCS#7 signatures (node-forge). */
import forge from 'node-forge';
import type { RsaDigitalId } from './pkcs12';
import { fromBinary, toBinary } from './pkcs12';

/**
 * Detached SignedData over `data` (content omitted), SHA-256 + RSA PKCS#1 v1.5,
 * with contentType / messageDigest / signingTime signed attributes.
 */
export function signDetached(
  data: Uint8Array,
  id: RsaDigitalId,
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
    // DER orders a SET by encoding, and forge writes them as listed: shortest first
    // (contentType 24 bytes, signingTime 28 or 30, messageDigest 47).
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.signingTime, value: signingTime as unknown as string },
      { type: forge.pki.oids.messageDigest },
    ],
  });
  p7.sign({ detached: true });
  return fromBinary(forge.asn1.toDer(p7.toAsn1()).getBytes());
}
