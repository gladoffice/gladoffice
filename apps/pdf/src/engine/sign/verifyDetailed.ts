// SPDX-License-Identifier: Apache-2.0
import type { UTCTime } from 'asn1js';
import * as pki from 'pkijs';
import type { PdfDocument } from '../pdfium/document';
import { verifySignatures, type SignatureReport } from './verify';
import {
  asBuffer,
  certName,
  cmsData,
  emptyMaterials,
  TIMESTAMP_ATTRIBUTE,
  validateChain,
  verifyTimestamp,
} from './pki';
import { readValidationData } from './ltv';
import { sameBytes as equalBytes } from '@gladoffice/platform/same-bytes';

const SIGNING_TIME = '1.2.840.113549.1.9.5';
// Any purpose, email protection, document signing, Microsoft document signing, Adobe
// Authentic Documents Trust: the purposes PDF readers accept for a document signature.
const DOCUMENT_PURPOSES = [
  '2.5.29.37.0',
  '1.3.6.1.5.5.7.3.4',
  '1.3.6.1.5.5.7.3.36',
  '1.3.6.1.4.1.311.10.3.12',
  '1.2.840.113583.1.1.5',
];
/** Why the certificate's extended key usage rules out a document signature, if it does. */
function purposeError(cert: pki.Certificate): string | undefined {
  const purposes = (
    cert.extensions?.find((e) => e.extnID === '2.5.29.37')?.parsedValue as
      pki.ExtKeyUsage | undefined
  )?.keyPurposes;
  if (purposes && !purposes.some((p) => DOCUMENT_PURPOSES.includes(p)))
    return 'Certificate purposes do not include document signing';
  return undefined;
}

/** Offline verification against explicitly configured roots and embedded DSS data. */
export async function verifySignaturesDetailed(
  doc: PdfDocument,
  bytes: Uint8Array,
  trusted: Uint8Array[] = [],
): Promise<SignatureReport[]> {
  const jobs: { report: SignatureReport; cms: Uint8Array; data: Uint8Array; range: Uint8Array }[] =
    [];
  const reports = verifySignatures(doc, bytes, (report, cms, data, range) =>
    jobs.push({ report, cms, data, range }),
  );
  const roots = trusted.map((b) => pki.Certificate.fromBER(asBuffer(b)));
  let materials = emptyMaterials();
  let materialsError: string | undefined;
  try {
    materials = await readValidationData(bytes);
  } catch (e) {
    materialsError = e instanceof Error ? e.message : String(e);
  }
  for (const { report, cms: der, data, range } of jobs) {
    report.trusted = false;
    report.ltv =
      materials.crls.length || materials.ocsps.length || materialsError ? 'incomplete' : 'absent';
    try {
      if (report.subFilter === 'ETSI.RFC3161') {
        // A document timestamp: the token's imprint is the byte range's digest.
        const stamp = await verifyTimestamp(der, range, roots, undefined, materials);
        report.intact = true;
        report.error = undefined;
        report.signer = certName(stamp.signerCertificate);
        report.signingTime = stamp.time;
        report.certificateValid = true;
        report.trusted = stamp.trusted && !materialsError;
        report.chainError = report.trusted ? undefined : (stamp.error ?? materialsError);
        continue;
      }
      const cms = cmsData(der);
      // `data` is what verifySignatures established the CMS must sign; PKI.js verifies
      // encapsulated content instead of `data` whenever the CMS has some.
      const content = cms.encapContentInfo.eContent?.getValue();
      if (content && !equalBytes(new Uint8Array(content), data))
        throw new Error('The signature carries its own content');
      const result = await cms.verify({
        signer: 0,
        data: asBuffer(data),
        checkChain: false,
        extendedMode: true,
      });
      report.intact = !!result.signatureVerified;
      if (!report.intact || !result.signerCertificate)
        throw new Error('Signature verification failed');
      report.error = undefined;
      const cert = result.signerCertificate;
      report.signer = certName(cert);
      report.issuer = cert.issuer.typesAndValues
        .map((v) => String(v.value.valueBlock.value))
        .join(', ');
      report.selfSigned = cert.issuer.isEqual(cert.subject) && (await cert.verify(cert));
      let date = new Date();
      let tsa: Awaited<ReturnType<typeof verifyTimestamp>> | undefined;
      const signer = cms.signerInfos[0]!;
      const claimed = signer.signedAttrs?.attributes.find((a) => a.type === SIGNING_TIME);
      // the quick check reads it for RSA only
      report.signingTime ??= (claimed?.values[0] as UTCTime | undefined)?.toDate();
      const stamps =
        signer.unsignedAttrs?.attributes.filter((a) => a.type === TIMESTAMP_ATTRIBUTE) ?? [];
      if (stamps.length) {
        try {
          if (stamps.length !== 1 || stamps[0]!.values.length !== 1)
            throw new Error('Ambiguous signature timestamp');
          tsa = await verifyTimestamp(
            new Uint8Array(stamps[0]!.values[0]!.toBER(false)),
            signer.signature.valueBlock.valueHexView,
            roots,
            undefined,
            materials,
          );
          report.timestamp = {
            time: tsa.time,
            valid: tsa.valid,
            trusted: tsa.trusted,
            error: tsa.error,
          };
          if (report.timestamp.trusted && report.timestamp.time) date = report.timestamp.time;
        } catch (e) {
          report.timestamp = {
            valid: false,
            trusted: false,
            error: e instanceof Error ? e.message : String(e),
          };
        }
      }
      report.certificateValid = cert.notBefore.value <= date && date <= cert.notAfter.value;
      const certificates = (cms.certificates ?? []).filter(
        (c): c is pki.Certificate => c instanceof pki.Certificate,
      );
      // Evidence that cannot be read may hold a revocation: trust nothing then.
      const refused = purposeError(cert) ?? materialsError;
      const chain = refused
        ? { result: false, resultMessage: refused }
        : await validateChain(cert, certificates, roots, date, materials);
      report.trusted = chain.result;
      report.chainError = chain.result ? undefined : chain.resultMessage;
      if (
        chain.result &&
        report.timestamp?.trusted &&
        (materials.crls.length || materials.ocsps.length) &&
        !materialsError
      ) {
        const longTerm = await validateChain(cert, certificates, roots, date, materials, true);
        const tsaChain =
          tsa &&
          (await validateChain(
            tsa.signerCertificate,
            tsa.certificates,
            roots,
            date,
            materials,
            true,
          ));
        if (longTerm.result && tsaChain?.result && !report.selfSigned) report.ltv = 'verified';
        else report.chainError = longTerm.resultMessage;
      }
    } catch (e) {
      report.intact = false;
      report.error = e instanceof Error ? e.message : String(e);
    }
  }
  return reports;
}
