/** Sign / certify a document. */
import { PdfError } from '../errors';
import { signDetached } from './cms';
import { writeSignaturePlaceholder, type PlaceholderOptions } from './placeholder';
import type { DigitalId } from './pkcs12';

export type { DigitalId } from './pkcs12';
export { loadPkcs12, createSelfSignedId, certificatePem, displayName } from './pkcs12';
export { addSignatureField } from './placeholder';
export { verifySignatures, countSignatures, type SignatureReport } from './verify';

export interface SignOptions extends Omit<PlaceholderOptions, 'signerName' | 'appearance'> {
  id: DigitalId;
  /** Lines for the visible appearance; defaults to name / date / reason. */
  appearanceLines?: string[];
}

function hex(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

/** Sign `bytes` (a complete, saved PDF) and return the signed document. */
export async function signDocument(bytes: Uint8Array, opts: SignOptions): Promise<Uint8Array> {
  const date = opts.date ?? new Date();
  const lines = opts.appearanceLines ?? [
    `Digitally signed by ${opts.id.subject}`,
    `Date: ${date.toISOString().replace('T', ' ').slice(0, 19)} UTC`,
    ...(opts.reason ? [`Reason: ${opts.reason}`] : []),
    ...(opts.location ? [`Location: ${opts.location}`] : []),
  ];
  const placeholder = await writeSignaturePlaceholder(bytes, { ...opts, date, signerName: opts.id.subject, appearance: { lines } }, true);
  const [, b, c, d] = placeholder.byteRange;
  const signed = new Uint8Array(b + d);
  signed.set(placeholder.bytes.subarray(0, b), 0);
  signed.set(placeholder.bytes.subarray(c, c + d), b);
  const cms = signDetached(signed, opts.id, date);
  const cmsHex = hex(cms);
  const room = placeholder.contentsEnd - placeholder.contentsStart;
  if (cmsHex.length > room) throw new PdfError('INTERNAL', 'Signature is larger than the reserved space');
  const out = placeholder.bytes;
  const enc = new TextEncoder().encode(cmsHex.padEnd(room, '0'));
  out.set(enc, placeholder.contentsStart);
  return out;
}
