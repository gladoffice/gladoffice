// SPDX-License-Identifier: Apache-2.0
/** Document Security Store: embedded certificates and revocation evidence. */
import * as pki from 'pkijs';
import { RawPdf, spliceValue } from '../text/pdfdoc/raw';
import { appendRevision, streamObject, type RevisionObject } from '../text/pdfdoc/revision';
import { fromLatin1 } from '../text/pdfdoc/bytes';
import {
  asBuffer,
  certBytes,
  cmsData,
  emptyMaterials,
  TIMESTAMP_ATTRIBUTE,
  type ValidationMaterials,
} from './pki';
import { sha256Hex } from '@gladoffice/platform/sha256';

export interface ValidationFiles {
  certificates: Uint8Array[];
  crls: Uint8Array[];
  ocsps: Uint8Array[];
}
const MAX_BLOB = 5_000_000;

export function parseValidationFiles(files: Uint8Array[]): ValidationFiles {
  if (files.length > 100 || files.reduce((sum, b) => sum + b.length, 0) > 30_000_000)
    throw new Error('Too much validation data');
  const out: ValidationFiles = { certificates: [], crls: [], ocsps: [] };
  for (const bytes of files) {
    if (bytes.length > MAX_BLOB) throw new Error('Validation file exceeds the size limit');
    try {
      pki.Certificate.fromBER(asBuffer(bytes));
      out.certificates.push(bytes);
      continue;
    } catch {
      /* Try the next ASN.1 type. */
    }
    try {
      pki.CertificateRevocationList.fromBER(asBuffer(bytes));
      out.crls.push(bytes);
      continue;
    } catch {
      /* Try OCSP. */
    }
    parseOcsp(bytes);
    out.ocsps.push(bytes);
  }
  return out;
}

function parseOcsp(bytes: Uint8Array): pki.BasicOCSPResponse {
  try {
    const response = pki.OCSPResponse.fromBER(asBuffer(bytes));
    if (
      response.responseStatus.valueBlock.valueDec !== 0 ||
      response.responseBytes?.responseType !== '1.3.6.1.5.5.7.48.1.1'
    )
      throw new Error('Unsuccessful OCSP response');
    return pki.BasicOCSPResponse.fromBER(
      asBuffer(response.responseBytes.response.valueBlock.valueHexView),
    );
  } catch {
    return pki.BasicOCSPResponse.fromBER(asBuffer(bytes));
  }
}

const reference = (s: string | undefined) => s && /^(\d+)\s+\d+\s+R$/.exec(s.trim());
function dictionary(pdf: RawPdf, body: string, key: string): string | null {
  const span = pdf.valueSpan(body, key);
  if (!span) return null;
  const ref = reference(span.text);
  return ref ? pdf.objectBody(Number(ref[1])) : span.text;
}
function references(pdf: RawPdf, body: string, key: string): number[] {
  const value = dictionary(pdf, body, key);
  return value ? [...value.matchAll(/(\d+)\s+\d+\s+R\b/g)].map((m) => Number(m[1])) : [];
}
async function readFiles(pdf: RawPdf): Promise<ValidationFiles> {
  const root = pdf.objectBody(pdf.rootNum);
  const dss = root && dictionary(pdf, root, 'DSS');
  const out: ValidationFiles = { certificates: [], crls: [], ocsps: [] };
  if (!dss) return out;
  for (const [key, target] of [
    ['Certs', 'certificates'],
    ['CRLs', 'crls'],
    ['OCSPs', 'ocsps'],
  ] as const) {
    const refs = references(pdf, dss, key);
    if (refs.length > 100) throw new Error('Too many DSS entries');
    for (const num of refs) {
      const bytes = await pdf.streamData(num);
      if (!bytes || bytes.length > MAX_BLOB) throw new Error('Invalid DSS stream');
      out[target].push(bytes);
    }
  }
  return out;
}
export async function readValidationData(bytes: Uint8Array): Promise<ValidationMaterials> {
  const pdf = await RawPdf.parse(bytes);
  const materials = emptyMaterials();
  if (!pdf || pdf.encrypted) return materials;
  const files = await readFiles(pdf);
  materials.certificates = files.certificates.map((b) => pki.Certificate.fromBER(asBuffer(b)));
  materials.crls = files.crls.map((b) => pki.CertificateRevocationList.fromBER(asBuffer(b)));
  materials.ocsps = files.ocsps.map(parseOcsp);
  return materials;
}

export function certificatesInCms(bytes: Uint8Array, depth = 0): Uint8Array[] {
  if (depth > 3) throw new Error('Too many nested timestamp tokens');
  const cms = cmsData(bytes);
  const certificates: Uint8Array[] = (cms.certificates ?? [])
    .filter((c): c is pki.Certificate => c instanceof pki.Certificate)
    .map(certBytes);
  for (const attr of cms.signerInfos[0]?.unsignedAttrs?.attributes ?? []) {
    if (attr.type === TIMESTAMP_ATTRIBUTE && attr.values[0])
      certificates.push(
        ...certificatesInCms(new Uint8Array(attr.values[0].toBER(false)), depth + 1),
      );
  }
  return certificates;
}

/** Append only a DSS revision so all existing signature ByteRanges stay unchanged. */
export async function appendValidationData(
  bytes: Uint8Array,
  added: ValidationFiles,
): Promise<Uint8Array> {
  parseValidationFiles([...added.certificates, ...added.crls, ...added.ocsps]);
  const pdf = await RawPdf.parse(bytes);
  if (!pdf || pdf.encrypted)
    throw new Error('Validation data requires a readable, unencrypted PDF');
  const root = pdf.objectBody(pdf.rootNum);
  if (!root) throw new Error('Missing PDF catalog');
  const previous = await readFiles(pdf);
  let next = pdf.highestObjectNumber + 1;
  const objects: RevisionObject[] = [];
  const entries: string[] = [];
  for (const [key, target] of [
    ['Certs', 'certificates'],
    ['CRLs', 'crls'],
    ['OCSPs', 'ocsps'],
  ] as const) {
    const unique = new Map([...previous[target], ...added[target]].map((b) => [sha256Hex(b), b]));
    const refs: string[] = [];
    for (const evidence of unique.values()) {
      const num = next++;
      objects.push({ num, body: streamObject('<< >>', evidence) });
      refs.push(`${num} 0 R`);
    }
    entries.push(`/${key} [${refs.join(' ')}]`);
  }
  const dss = next++;
  objects.push({ num: dss, body: fromLatin1(`<< ${entries.join(' ')} >>`) });
  const span = pdf.valueSpan(root, 'DSS');
  objects.push({
    num: pdf.rootNum,
    body: fromLatin1(
      span ? spliceValue(root, span, `${dss} 0 R`) : root.replace(/>>\s*$/, `/DSS ${dss} 0 R >>`),
    ),
  });
  const result = appendRevision(pdf, objects);
  if (!result) throw new Error('Cannot append the validation data');
  return result;
}
