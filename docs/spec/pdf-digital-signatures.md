<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF digital signatures

Sign, certify, timestamp and validate in the PDF editor (Protect tab, Sign dialog,
Signatures panel). Code: `apps/pdf/src/engine/sign/` (engine), `apps/pdf/src/app/protect/`
and the Sign, Create digital ID and Signatures components (UI). `gladoffice pdf read` and
`pdf_security_read` report the same `verifySignatures` result without the trust check
([pdf-agent.md](pdf-agent.md)); the command line does not sign.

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
  not there. A delegated responder's own revocation is not checked (TODO.md).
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
Finish uses the quick check, so an ECDSA signature never completes a field, and an ECDSA
last signature leaves earlier fields incomplete (TODO.md).

## Signing

- The CMS signed attributes are written in DER order (contentType, signingTime,
  messageDigest), so readers that re-encode them before verifying accept the signature.
- A document certified with "No changes" (DocMDP 1) is not signed again: the Sign dialog
  says no changes are allowed and Sign stays off, and the engine refuses it (it follows the
  catalog's `/Perms /DocMDP` signature to its `/Reference` and `/TransformParams`, each
  inline or indirect; `/P` defaults to 2).
- `/Name`, `/Reason`, `/Location`, `/ContactInfo` and the field name keep every character
  (a UTF-16 text string when they are not plain ASCII). The visible appearance still uses
  Helvetica; characters it cannot draw show as `?` (TODO: embed a subset of the text's font).
- A created digital ID has the purposes digital signature and non-repudiation, extended key
  usages email protection and document signing, and UTF-8 names.
- A PKCS#12 file: the signer is the first private key with a matching certificate; a file
  without one is refused. Only that certificate's issuer chain (built from the file's
  certificates by name and signature) goes into the signature, never other identities.

## Private key lifetime

An unlocked digital ID is kept for one signing: a signature, cancelling or closing the Sign
dialog, or another document (open, close, or any operation that replaces it) forgets it. A
created ID waits for the next Sign dialog the same way. Creating an ID: when the user
cancels saving its `.p12` file, nothing is created and the dialog stays open (the key would
otherwise be lost with the session).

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
- `a digital ID with a non-Latin name signs and verifies after it is saved and loaded`

`apps/pdf/tests/app/protectActions.test.ts`: `validate sees edits that are not saved yet`;
`redacts, signs, and later changes are incremental so the signature survives` (the ID is
forgotten after signing).

`apps/pdf/tests/app/svelte-remaining-dialogs.test.ts`:

- `the sign dialog forgets the unlocked digital ID when it closes` (and on another document)
- `the sign dialog refuses a document certified with no changes`
- `cancelling the digital ID save creates nothing`
