// SPDX-License-Identifier: Apache-2.0
// The basic signature check accepts only the one canonical PKCS#1 v1.5 DigestInfo:
// node-forge's own parser lets extra data into the algorithm identifier, the room a
// forgery against a small-exponent key needs (digitalbazaar/forge#1149).
import forge from 'node-forge';
import { describe, expect, it } from 'vitest';
import { rsaSignatureVerifies } from '@/engine/sign/verify';

const { asn1 } = forge;
const keys = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 3 });
const digest = forge.md.sha256.create().update('the signed attributes').digest().getBytes();
const sha256 = forge.pki.oids.sha256!;

/** a DigestInfo, with `extra` appended to its algorithm identifier */
function digestInfo(extra: forge.asn1.Asn1[] = [], params = true): string {
  const algorithm = [
    asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, asn1.oidToDer(sha256).getBytes()),
    ...(params ? [asn1.create(asn1.Class.UNIVERSAL, asn1.Type.NULL, false, '')] : []),
    ...extra,
  ];
  return asn1
    .toDer(
      asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, algorithm),
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, digest),
      ]),
    )
    .getBytes();
}
/** the signature value over an arbitrary encoded block (PKCS#1 type 1 padding) */
// the raw RSA operation is in node-forge but not in its type definitions
const rawRsa = forge.pki.rsa as unknown as {
  encrypt(block: string, key: forge.pki.rsa.PrivateKey, blockType: number): string;
};
const sign = (block: string) => rawRsa.encrypt(block, keys.privateKey, 0x01);

describe('basic RSA signature check', () => {
  it('accepts the canonical DigestInfo, with or without NULL parameters', () => {
    expect(rsaSignatureVerifies(keys.publicKey, sha256, digest, sign(digestInfo()))).toBe(true);
    expect(rsaSignatureVerifies(keys.publicKey, sha256, digest, sign(digestInfo([], false)))).toBe(
      true,
    );
  });

  it('rejects extra data hidden in the algorithm identifier', () => {
    const junk = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, 'x'.repeat(40));
    const forged = sign(digestInfo([junk]));
    // node-forge's own check lets it through: this is what the strict check closes
    expect(keys.publicKey.verify(digest, forged)).toBe(true);
    expect(rsaSignatureVerifies(keys.publicKey, sha256, digest, forged)).toBe(false);
  });

  it('rejects another digest and another digest algorithm', () => {
    const other = forge.md.sha256.create().update('something else').digest().getBytes();
    expect(rsaSignatureVerifies(keys.publicKey, sha256, other, sign(digestInfo()))).toBe(false);
    expect(
      rsaSignatureVerifies(keys.publicKey, forge.pki.oids.sha1!, digest, sign(digestInfo())),
    ).toBe(false);
  });
});
