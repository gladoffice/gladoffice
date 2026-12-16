// SPDX-License-Identifier: Apache-2.0
/**
 * Raw-revision writer for signature fields: appends a widget (+ appearance),
 * a /Sig dictionary with a zero-filled /Contents placeholder, and updates the
 * page, AcroForm and (for certification) the catalog /Perms entry.
 */
import { PdfError } from '../errors';
import { RawPdf, spliceValue } from '../text/pdfdoc/raw';
import { appendRevision, streamObject, type RevisionObject } from '../text/pdfdoc/revision';
import { fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';

export interface SigRect {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

export interface Appearance {
  /** Lines drawn in the visible box (already formatted). */
  lines: string[];
  fontSize?: number;
  /** Optional background tint. */
  border?: boolean;
}

export interface PlaceholderOptions {
  pageIndex: number;
  /** Visible signature box (page space); omit for an invisible signature. */
  rect?: SigRect;
  fieldName?: string;
  reason?: string;
  location?: string;
  contactInfo?: string;
  signerName?: string;
  /** DocMDP permission: 1 = no changes, 2 = form fill + signatures, 3 = also annotations. Omit for an ordinary signature. */
  certify?: 1 | 2 | 3;
  appearance?: Appearance;
  date?: Date;
  /** Size of the /Contents placeholder in hex characters. */
  contentsHexLength?: number;
}

interface Placeholder {
  bytes: Uint8Array;
  /** [0, lengthBefore, offsetAfter, lengthAfter] */
  byteRange: [number, number, number, number];
  /** Offsets of the hex string inside `bytes` (excluding the angle brackets). */
  contentsStart: number;
  contentsEnd: number;
}

const HEX_LEN_DEFAULT = 16384;

/** Appearance text: WinAnsi Helvetica draws Latin-1 only. */
function pdfString(s: string): string {
  const clean = s.replace(/[^\x20-\xff]/g, '?').replace(/[\\()]/g, (c) => '\\' + c);
  return `(${clean})`;
}

/** A PDF text string: plain ASCII as a literal, anything else as UTF-16BE with a BOM. */
function textString(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/[\\()]/g, (c) => '\\' + c)})`;
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${hex.toUpperCase()}>`;
}

function pdfDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `(D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z)`;
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(3);
}

/** Append `entry` to a dictionary body's `/Key [ ... ]` array or add the key. */
function appendToArrayKey(
  pdf: RawPdf,
  body: string,
  key: string,
  entry: string,
): { body: string; indirect: number | null } {
  const span = pdf.valueSpan(body, key);
  if (!span) return { body: body.replace(/>>\s*$/, ` /${key} [ ${entry} ] >>`), indirect: null };
  const ref = span.text.match(/^(\d+)\s+\d+\s+R\b/);
  if (ref) return { body, indirect: parseInt(ref[1]!, 10) };
  const inner = span.text.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
  return {
    body: spliceValue(body, span, `[ ${inner}${inner ? ' ' : ''}${entry} ]`),
    indirect: null,
  };
}

function setKey(pdf: RawPdf, body: string, key: string, value: string): string {
  const span = pdf.valueSpan(body, key);
  return span ? spliceValue(body, span, value) : body.replace(/>>\s*$/, ` /${key} ${value} >>`);
}

/** The catalog's /Perms /DocMDP certification has P 1 (P defaults to 2). */
function certifiedWithoutChanges(pdf: RawPdf, root: string): boolean {
  const value = (body: string, key: string) => {
    const text = pdf.valueSpan(body, key)?.text.trim() ?? '';
    const ref = /^(\d+)\s+\d+\s+R$/.exec(text);
    return ref ? (pdf.objectBody(Number(ref[1])) ?? '') : text;
  };
  const signature = value(value(root, 'Perms'), 'DocMDP');
  // /Reference is an array of signature reference dictionaries, each inline or indirect.
  const references = value(signature, 'Reference').replace(
    /(\d+)\s+\d+\s+R\b/g,
    (ref, num: string) => pdf.objectBody(Number(num)) ?? ref,
  );
  return /^1\b/.test(value(value(references, 'TransformParams'), 'P') || '2');
}

/**
 * Write the signature field and placeholder. When `sign` is false only an
 * empty signature field (no /V) is created — the Forms tab's "signature field".
 */
export async function writeSignaturePlaceholder(
  bytes: Uint8Array,
  opts: PlaceholderOptions,
  sign = true,
): Promise<Placeholder> {
  const pdf = await RawPdf.parse(bytes);
  if (!pdf) throw new PdfError('INVALID_FILE', 'Cannot parse the document structure');
  if (pdf.encrypted)
    throw new PdfError('UNSUPPORTED', 'Signing encrypted documents is not supported');
  const pageNum = pdf.pageNumberAt(opts.pageIndex);
  const pageBody = pageNum !== null ? pdf.objectBody(pageNum) : null;
  if (pageNum === null || !pageBody)
    throw new PdfError('INVALID_ARGUMENT', `Page ${opts.pageIndex + 1} not found`);
  const root = pdf.objectBody(pdf.rootNum);
  if (!root) throw new PdfError('INVALID_FILE', 'No catalog');
  if (certifiedWithoutChanges(pdf, root))
    throw new PdfError('UNSUPPORTED', 'The document is certified with no changes allowed');

  let next = pdf.highestObjectNumber + 1;
  const objects: RevisionObject[] = [];
  const hexLen = opts.contentsHexLength ?? HEX_LEN_DEFAULT;
  const rect = opts.rect ?? { left: 0, bottom: 0, right: 0, top: 0 };
  const visible = !!opts.rect && rect.right > rect.left && rect.top > rect.bottom;
  const fieldName = opts.fieldName?.trim() || `Signature${Date.now().toString(36)}`;
  const date = opts.date ?? new Date();

  // Helvetica for appearances and /DA.
  const fontNum = next++;
  objects.push({
    num: fontNum,
    body: fromLatin1(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ),
  });

  let apNum: number | null = null;
  if (visible) {
    const w = rect.right - rect.left;
    const h = rect.top - rect.bottom;
    const lines = opts.appearance?.lines ?? [];
    const size =
      opts.appearance?.fontSize ?? Math.max(6, Math.min(11, h / Math.max(2, lines.length + 1)));
    const parts: string[] = [];
    if (opts.appearance?.border !== false)
      parts.push(`0.85 0.85 0.85 RG 0.5 w 0.25 0.25 ${fmt(w - 0.5)} ${fmt(h - 0.5)} re S`);
    parts.push(
      'BT',
      `/Helv ${fmt(size)} Tf`,
      '0 0 0 rg',
      `${fmt(size * 1.2)} TL`,
      `4 ${fmt(h - size - 4)} Td`,
    );
    for (const line of lines) parts.push(`${pdfString(line)} Tj T*`);
    parts.push('ET');
    const content = fromLatin1(parts.join('\n'));
    apNum = next++;
    objects.push({
      num: apNum,
      body: streamObject(
        `<< /Type /XObject /Subtype /Form /FormType 1 /BBox [0 0 ${fmt(w)} ${fmt(h)}] /Resources << /Font << /Helv ${fontNum} 0 R >> >> >>`,
        content,
      ),
    });
  }

  let sigNum: number | null = null;
  if (sign) {
    sigNum = next++;
    const entries = [
      '/Type /Sig',
      '/Filter /Adobe.PPKLite',
      '/SubFilter /adbe.pkcs7.detached',
      `/ByteRange [0 0000000000 0000000000 0000000000]`,
      `/Contents <${'0'.repeat(hexLen)}>`,
      `/M ${pdfDate(date)}`,
    ];
    if (opts.signerName) entries.push(`/Name ${textString(opts.signerName)}`);
    if (opts.reason) entries.push(`/Reason ${textString(opts.reason)}`);
    if (opts.location) entries.push(`/Location ${textString(opts.location)}`);
    if (opts.contactInfo) entries.push(`/ContactInfo ${textString(opts.contactInfo)}`);
    if (opts.certify) {
      entries.push(
        `/Reference [ << /Type /SigRef /TransformMethod /DocMDP /TransformParams << /Type /TransformParams /P ${opts.certify} /V /1.2 >> >> ]`,
      );
    }
    objects.push({ num: sigNum, body: fromLatin1(`<< ${entries.join(' ')} >>`) });
  }

  const widgetNum = next++;
  const widgetEntries = [
    '/Type /Annot',
    '/Subtype /Widget',
    '/FT /Sig',
    `/T ${textString(fieldName)}`,
    `/F ${visible ? 132 : 132}`,
    `/Rect [${fmt(rect.left)} ${fmt(rect.bottom)} ${fmt(rect.right)} ${fmt(rect.top)}]`,
    `/P ${pageNum} 0 R`,
    `/DA (/Helv 0 Tf 0 g)`,
  ];
  if (sigNum !== null) widgetEntries.push(`/V ${sigNum} 0 R`);
  if (apNum !== null) widgetEntries.push(`/AP << /N ${apNum} 0 R >>`);
  objects.push({ num: widgetNum, body: fromLatin1(`<< ${widgetEntries.join(' ')} >>`) });

  // Page /Annots.
  const annots = appendToArrayKey(pdf, pageBody, 'Annots', `${widgetNum} 0 R`);
  if (annots.indirect !== null) {
    const arrBody = pdf.objectBody(annots.indirect) ?? '[ ]';
    const inner = arrBody.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
    objects.push({
      num: annots.indirect,
      body: fromLatin1(`[ ${inner}${inner ? ' ' : ''}${widgetNum} 0 R ]`),
    });
  } else {
    objects.push({ num: pageNum, body: fromLatin1(annots.body) });
  }

  // AcroForm: existing (indirect or inline) or new.
  let rootBody = root;
  const acroSpan = pdf.valueSpan(root, 'AcroForm');
  const acroRef = acroSpan?.text.match(/^(\d+)\s+\d+\s+R\b/);
  if (acroRef) {
    const acroNum = parseInt(acroRef[1]!, 10);
    let acro = pdf.objectBody(acroNum) ?? '<< >>';
    const fields = appendToArrayKey(pdf, acro, 'Fields', `${widgetNum} 0 R`);
    if (fields.indirect !== null) {
      const arrBody = pdf.objectBody(fields.indirect) ?? '[ ]';
      const inner = arrBody.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
      objects.push({
        num: fields.indirect,
        body: fromLatin1(`[ ${inner}${inner ? ' ' : ''}${widgetNum} 0 R ]`),
      });
    } else {
      acro = fields.body;
    }
    if (sign) acro = setKey(pdf, acro, 'SigFlags', '3');
    if (!pdf.valueSpan(acro, 'DR'))
      acro = acro.replace(/>>\s*$/, ` /DR << /Font << /Helv ${fontNum} 0 R >> >> >>`);
    if (!pdf.valueSpan(acro, 'DA')) acro = acro.replace(/>>\s*$/, ` /DA (/Helv 0 Tf 0 g) >>`);
    objects.push({ num: acroNum, body: fromLatin1(acro) });
  } else if (acroSpan) {
    // Inline AcroForm dictionary inside the catalog: move it into its own object.
    let acro = acroSpan.text;
    const fields = appendToArrayKey(pdf, acro, 'Fields', `${widgetNum} 0 R`);
    if (fields.indirect !== null) {
      const arrBody = pdf.objectBody(fields.indirect) ?? '[ ]';
      const inner = arrBody.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
      objects.push({
        num: fields.indirect,
        body: fromLatin1(`[ ${inner}${inner ? ' ' : ''}${widgetNum} 0 R ]`),
      });
    } else {
      acro = fields.body;
    }
    if (sign) acro = setKey(pdf, acro, 'SigFlags', '3');
    const acroNum = next++;
    objects.push({ num: acroNum, body: fromLatin1(acro) });
    rootBody = spliceValue(rootBody, acroSpan, `${acroNum} 0 R`);
  } else {
    const acroNum = next++;
    objects.push({
      num: acroNum,
      body: fromLatin1(
        `<< /Fields [ ${widgetNum} 0 R ] ${sign ? '/SigFlags 3 ' : ''}/DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv ${fontNum} 0 R >> >> >>`,
      ),
    });
    rootBody = rootBody.replace(/>>\s*$/, ` /AcroForm ${acroNum} 0 R >>`);
  }
  if (sign && opts.certify && sigNum !== null) {
    rootBody = setKey(pdf, rootBody, 'Perms', `<< /DocMDP ${sigNum} 0 R >>`);
  }
  if (rootBody !== root) objects.push({ num: pdf.rootNum, body: fromLatin1(rootBody) });

  const out = appendRevision(pdf, objects);
  if (!out) throw new PdfError('UNSUPPORTED', 'This file structure cannot be extended');
  if (!sign || sigNum === null)
    return {
      bytes: out,
      byteRange: [0, out.length, out.length, 0],
      contentsStart: -1,
      contentsEnd: -1,
    };

  // Locate the placeholder in the appended revision and patch the ByteRange.
  const text = toLatin1(out.subarray(bytes.length));
  const objAt = text.lastIndexOf(`\n${sigNum} 0 obj`);
  const contentsAt = text.indexOf('/Contents <', objAt);
  const contentsStart = bytes.length + contentsAt + '/Contents <'.length;
  const contentsEnd = contentsStart + hexLen;
  const rangeAt = bytes.length + text.indexOf('/ByteRange [', objAt);
  const before = contentsStart - 1; // up to and including the '<'... the range excludes '<' + hex + '>'
  const after = contentsEnd + 1;
  const byteRange: [number, number, number, number] = [0, before, after, out.length - after];
  const rangeText = `/ByteRange [0 ${String(byteRange[1]).padStart(10, '0')} ${String(byteRange[2]).padStart(10, '0')} ${String(byteRange[3]).padStart(10, '0')}]`;
  out.set(fromLatin1(rangeText), rangeAt);
  return { bytes: out, byteRange, contentsStart, contentsEnd };
}

/** An unsigned signature field (for the Forms tab). */
export async function addSignatureField(
  bytes: Uint8Array,
  pageIndex: number,
  rect: SigRect,
  fieldName?: string,
): Promise<Uint8Array> {
  const p = await writeSignaturePlaceholder(bytes, { pageIndex, rect, fieldName }, false);
  return p.bytes;
}
