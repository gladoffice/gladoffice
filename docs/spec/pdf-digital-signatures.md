<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF digital signatures

Sign, certify, timestamp and validate in the PDF editor (Protect tab, Sign dialog,
Signatures panel). Code: `apps/pdf/src/engine/sign/` (engine), `apps/pdf/src/app/protect/`
and the Sign, Create digital ID and Signatures components (UI). `gladoffice pdf read` and
`pdf_security_read` report the same `verifySignatures` result without the trust check
([pdf-agent.md](pdf-agent.md)); a signature the quick check cannot confirm, such as an ECDSA
one, gets the detailed check's answer there. The command line does not sign. The engine loads on
use ([editors/pdf.md](editors/pdf.md), Loaded on use).

## Validation

A signature is **valid** only when all three hold; anything less is shown as invalid,
changed or untrusted, never as valid:

1. **Byte range.** The `/ByteRange` starts at 0, stays inside the file and leaves out
   exactly the `/Contents` hex string. The digest of those bytes is what the CMS signs:
   - `adbe.pkcs7.detached` and `ETSI.CAdES.detached`: the CMS carries no encapsulated
     content, and its `messageDigest` equals the digest of the byte range. A CMS with
     encapsulated content is invalid, even when that content's own signature verifies.
   - `adbe.pkcs7.sha1`: the encapsulated content is exactly the SHA-1 digest of the byte
     range.
   - `ETSI.RFC3161` (a document timestamp): the encapsulated content is a TSTInfo whose
     message imprint is the digest of the byte range. The detailed check verifies it as a
     timestamp token over the byte range (`verifyTimestamp`: imprint, signature, an
     authority only for timestamping, its chain at the token's time).
   - Any other subfilter is invalid ("unsupported").
     The CMS is the first value in `/Contents`; the zero bytes after it are padding. It may be BER
     with open lengths, as LibreOffice writes it (`a signature whose CMS leaves its length open, as
LibreOffice writes it, is checked`).
2. **CMS signature.** The signer's signature over the signed attributes verifies, and their
   `messageDigest` is the digest of the content step 1 gave. The quick check (node-forge,
   RSA) and the detailed check of the Signatures panel (PKI.js, also ECDSA) both verify
   over that content; a signature that fails step 1 never reaches the detailed check.
3. **Chain.** The signer certificate chains to a certificate the user trusted, is inside its
   validity period at the trusted timestamp (or now), allows signing in its key usage, and,
   when it names extended key usages, names one for documents: any purpose, email
   protection, document signing (1.3.6.1.5.5.7.3.36), Microsoft document signing or Adobe
   Authentic Documents. A client-authentication-only or server-only certificate is not
   trusted for a signature. The path must start at the signer's own certificate (another
   certificate in the CMS, a copy of the signer's included, never stands in for it). A
   trusted certificate that is the signer itself (a pinned leaf) is trusted only when no
   issuer path exists; with one, the path and its revocation evidence decide. When the
   embedded validation data cannot be read, nothing is trusted.
   A signature timestamp sets the validation time only when its authority is trusted and
   not revoked by the embedded evidence.

The Signatures panel validates the document as it is now, edits included (the bytes the
next save would write), and validates again when any page changes.

### Revocation and LTV

Embedded revocation evidence (the DSS) counts only when it is authentic:

- An OCSP response counts only when its signature verifies and its responder is the
  certificate's issuer or a responder that issuer delegated (OCSP signing purpose, digital
  signature key usage, issued by it, valid when the response was produced). It must be
  current at the validation time: its `nextUpdate` is not before that time, or, without
  `nextUpdate`, its `thisUpdate` is not before it. Anything else is ignored, as if it were
  not there. A delegated responder's "good" counts only when the responder cannot be revoked
  itself: its certificate carries `id-pkix-ocsp-nocheck` (1.3.6.1.5.5.7.48.1.5), or a CRL
  or an OCSP response the issuer signed itself says it is good at the validation time (a
  delegated responder never vouches for itself or for another responder; RFC 6960,
  4.2.2.2.1). Its "revoked" always counts.
- A CRL counts only when the issuer signed it and its key usage, if any, includes CRL
  signing. A revoked entry always counts; a CRL says "good" only when it is complete (not a
  delta CRL, no issuing distribution point) and its `nextUpdate` is not before the
  validation time.
- A certificate listed as revoked in any counted CRL or OCSP response is revoked, even when
  another response says good.
- LTV is "verified" only when every certificate on the signer's and the timestamp
  authority's paths has counted evidence and none is revoked; with missing or unverifiable
  evidence the panel says the validation data is incomplete.

### Forms

Finish counts a required signature field as signed when its own signature is intact, its
certificate is valid, and the document has not changed since: it covers the whole file, or
a later signature that covers the whole file is intact too (co-signing). An edit after the
last signature leaves the field unsigned ([pdf-form-filling.md](pdf-form-filling.md)).
Finish uses the detailed check's integrity and validity results (PKI.js, so RSA and ECDSA
signatures both count), without the trust check.

## Signing

- A visible signature follows the selected page across page edits. Removing the page
  disables signing (`the sign dialog follows the selected page after reordering`).
- The CMS signed attributes are written in DER order (contentType, signingTime,
  messageDigest), so readers that re-encode them before verifying accept the signature.
- A document certified with "No changes" (DocMDP 1) is not signed again: the Sign dialog
  says no changes are allowed and Sign stays off, and the engine refuses it (it follows the
  catalog's `/Perms /DocMDP` signature to its `/Reference` and `/TransformParams`, each
  inline or indirect; `/P` defaults to 2).
- A password-protected PDF is not signed: Sign and Certify are off, and their tip says to remove
  the security first; an empty signature field asked for there says the same
  (`a protected PDF is not signed and gets no signature field, and the reason is said`).
- `/Name`, `/Reason`, `/Location`, `/ContactInfo` and the field name keep every character
  (a UTF-16 text string when they are not plain ASCII). The visible box draws a line
  Helvetica can draw (WinAnsi) in Helvetica; any other line is drawn piece by piece in the
  editor's fallback fonts (Noto Sans, the regional Noto Sans CJK, the Rare Han, and the fonts for
  Arabic, Hebrew, Thai, Devanagari and Hangul, joined and in right-to-left order as fields draw
  them: editors/pdf.md, Text in any script), each embedded as the subset the editor has made of it in this session (as text edits embed it): a
  composite font (Identity-H) with its widths and a ToUnicode map, so the text can be copied.
  A character no font has shows as `?`; when a font the box needs cannot be downloaded, signing
  stops and says so.
- A created digital ID has the purposes digital signature and non-repudiation, extended key
  usages email protection and document signing, and UTF-8 names.
- A PKCS#12 file: the signer is the first private key with a matching certificate; a file
  without one is refused. Only that certificate's issuer chain (built from the file's
  certificates by name and signature) goes into the signature, never other identities.
- An RSA key signs with SHA-256 (PKCS#1 v1.5, node-forge). An elliptic curve key signs with ECDSA
  (WebCrypto and PKI.js, `ec.ts`, loaded for such a file only) and the digest ISO/TS 32002 (5.1.3)
  pairs with its curve: P-256 with SHA-256, P-384 with SHA-384, P-521 with SHA-512. The signature
  value is the DER `ECDSA-Sig-Value` (RFC 5753), with r and s as short as DER asks, and the algorithm identifiers have no parameters
  (RFC 5754). The subfilter stays `adbe.pkcs7.detached`, which ISO 32000-2 (Table 260) allows for
  ECDSA. ISO/TS 32002 (clause 4) asks for an `/Extensions` entry in files that use its additions;
  none is written, as ECDSA is already part of PDF 2.0 (its 5.1.1). A file with both kinds of key signs with its RSA key.
- For a key of any other kind, such as another curve or a curve given by its parameters, the Sign
  dialog says that the key is not supported.

## Private key lifetime

An unlocked digital ID is kept for one signing: a signature, cancelling or closing the Sign
dialog, or another document (open, close, or any operation that replaces it) forgets it. A
created ID waits for the next Sign dialog the same way. Creating an ID: when the user
cancels saving its `.p12` file, nothing is created and the dialog stays open (the key would
otherwise be lost with the session). The file is offered under the person's name, in any
script (`cancelling the digital ID save creates nothing`,
`apps/pdf/tests/app/svelte-remaining-dialogs.test.ts`).

## Acceptance

`apps/pdf/tests/engine/signAdvanced.test.ts`:

- `a genuine CMS with embedded content over another document is invalid`
- `a signature whose byte range was tampered with is invalid in both checks`
- `an adbe.pkcs7.sha1 signature verifies only when its content is the byte-range digest`
- `a forged OCSP good response neither trusts a revoked signer nor verifies LTV`
- `a revoked CRL entry wins over an authentic OCSP good response`
- `an authentic current OCSP response verifies LTV`
- `a certificate only for client authentication is not trusted for a signature`
- `signed attributes are written in DER order`
- `a PKCS#12 file embeds only the signer's issuer chain and refuses a key without its certificate`
- `signing keeps non-Latin reason, location and signer name`
- `signing refuses a document certified with no changes`
- `a created digital ID has document purposes and UTF-8 names`
- `a required signature is incomplete after a later unsigned revision`
- `a second copy of the signer certificate cannot hand trust to another certificate`
- `a timestamp by a revoked authority is not trusted`
- `a CRL without nextUpdate does not verify LTV, and a pinned signer stays revocable`
- `a document timestamp verifies against its byte range`
- `a digital ID with an EC key signs with a trusted timestamp`
- `a digital ID with a non-Latin name signs and verifies after it is saved and loaded`
- `the visible box draws a Chinese name in an embedded subset font`
- `a delegated OCSP responder counts only with ocsp-nocheck or the issuer's own evidence`
- `an ECDSA signature completes its required field`

`apps/pdf/tests/engine/sign-ec.test.ts` (keys, certificates and an outside check by OpenSSL):

- `P-256 signs, and OpenSSL and our own checks accept it` (also P-384, P-521)
- `secp521r1: r and s with leading zero bytes are written as minimal DER` (also the other curves)
- `refuses another curve for its key, and a key without its certificate`

`apps/pdf/tests/app/protectActions.test.ts`: `validate sees edits that are not saved yet`;
`redacts, signs, and later changes are incremental so the signature survives` (the ID is
forgotten after signing).

`apps/pdf/tests/app/svelte-remaining-dialogs.test.ts`:

- `"create a new ID" in the sign dialog opens that dialog, and the new ID comes back to the same place`
- `the sign dialog says that a key of another kind is not supported`
- `the sign dialog takes a digital ID with an EC key, and forgets one that opens after it closed`
- `the sign dialog forgets the unlocked digital ID when it closes` (and on another document)
- `the sign dialog refuses a document certified with no changes`
- `cancelling the digital ID save creates nothing`
