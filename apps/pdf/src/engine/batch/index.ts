// SPDX-License-Identifier: Apache-2.0
/** Sequential, isolated jobs; failed files never consume Bates numbers or produce partial PDFs. */
import { zip, strToU8 } from 'fflate';
import type { PdfDocument } from '../pdfium/document';
import { openToWrite } from '../text/pdfdoc/prepareForEditing';
import { rotatePages } from '../pdfium/pages';
import { flattenPage } from '../pdfium/annots';
import type { BatesOptions } from '../pdfium/bates';
import type { DecorationEdit } from '../pdfium/decorate';
import { compressDocument, type JpegEncoder } from '../pdfium/compress';
import { countSignatures } from '../pdfium/signatures';
import { isOwnerUnlocked, readPermissions } from '../pdfium/security';
import { yieldToMain } from '@gladoffice/platform/yield-to-main';

interface BatchInput {
  name: string;
  bytes: Uint8Array;
  password?: string;
}
export type BatchStep =
  | { kind: 'rotate'; turns: 1 | 2 | 3 }
  | { kind: 'watermark'; text: string }
  | { kind: 'bates'; options: Omit<BatesOptions, 'pages'> }
  | { kind: 'flatten' }
  | { kind: 'compress'; maxDpi: number; jpegQuality: number; removeMetadata: boolean };
export interface BatchRecord {
  input: string;
  status: 'done' | 'failed' | 'cancelled';
  output?: string;
  error?: string;
  pages?: number;
  firstBates?: number;
  lastBates?: number;
  signaturesInvalidated?: boolean;
}
export interface BatchResult {
  records: BatchRecord[];
  files: Record<string, Uint8Array>;
}
export interface BatchOptions {
  /** The file with the marks of a step on its pages (docs/spec/editors/pdf.md, Marks on many pages). */
  mark: (
    bytes: Uint8Array,
    password: string | undefined,
    edit: DecorationEdit,
  ) => Promise<Uint8Array>;
  signal?: AbortSignal;
  allowSigned?: boolean;
  encodeJpeg?: JpegEncoder;
  onProgress?: (
    records: BatchRecord[],
    current: number,
    total: number,
    page?: number,
    pages?: number,
  ) => void;
}
const MAX_BYTES = 256 * 1024 * 1024;
export function outputName(input: string, used: Set<string>): string {
  let base =
    Array.from(input.split(/[\\/]/).pop()!, (c) => (c.charCodeAt(0) < 32 ? '_' : c))
      .join('')
      .replace(/\.pdf$/i, '')
      .replace(/[<>:"|?*]/g, '_')
      .replace(/[. ]+$/g, '')
      .slice(0, 160) || 'document';
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(base)) base = `_${base}`;
  let name = `${base}-processed.pdf`,
    i = 2;
  while (used.has(name.toLowerCase())) name = `${base}-processed-${i++}.pdf`;
  used.add(name.toLowerCase());
  return name;
}
export async function processBatch(
  inputs: BatchInput[],
  steps: BatchStep[],
  options: BatchOptions,
): Promise<BatchResult> {
  if (
    !inputs.length ||
    inputs.length > 100 ||
    inputs.reduce((n, f) => n + f.bytes.length, 0) > MAX_BYTES
  )
    throw new Error('Choose 1–100 files with a combined size of at most 256 MB');
  if (!steps.length || steps.length > 5 || new Set(steps.map((s) => s.kind)).size !== steps.length)
    throw new Error('Choose each batch operation at most once');
  const bates = steps.find((s) => s.kind === 'bates');
  let nextBates = bates?.options.start ?? 0,
    outputBytes = 0;
  const result: BatchResult = { records: [], files: Object.create(null) },
    names = new Set<string>(['manifest.json']);
  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i]!;
    if (options.signal?.aborted) {
      result.records.push({ input: input.name, status: 'cancelled' });
      continue;
    }
    let doc: PdfDocument | undefined;
    options.onProgress?.([...result.records], i, inputs.length);
    try {
      doc = await openToWrite(input.bytes, input.password);
      const signed = countSignatures(doc) > 0;
      if (signed && !options.allowSigned)
        throw new Error('Signed PDF skipped: enable signature invalidation to process it');
      if (!isOwnerUnlocked(doc) && !readPermissions(doc).modify)
        throw new Error('The owner password is required to modify this PDF');
      let pendingNext = nextBates;
      const allPages = Array.from({ length: doc.pageCount }, (_, p) => p);
      const mark = async (edit: DecorationEdit, first: boolean) => {
        const before = first ? input.bytes : doc!.save();
        const after = await options.mark(before, input.password, edit);
        doc!.dispose();
        doc = await openToWrite(after, input.password);
      };
      for (const step of steps) {
        options.signal?.throwIfAborted();
        if (step.kind === 'compress')
          await compressDocument(doc, { ...step, signal: options.signal }, options.encodeJpeg);
        else if (step.kind === 'watermark') {
          if (!step.text.trim() || step.text.length > 500)
            throw new Error('Use a watermark of 1–500 characters');
          const look = { opacity: 0.25, rotation: 45, position: 'center' } as const;
          const spec = { kind: 'text', text: step.text, ...look, pages: allPages } as const;
          await mark({ kind: 'watermark', spec }, step === steps[0]);
        } else if (step.kind === 'bates') {
          const spec = { ...step.options, start: pendingNext, pages: allPages };
          await mark({ kind: 'bates', spec }, step === steps[0]);
          pendingNext += allPages.length;
        } else
          for (const page of allPages) {
            options.signal?.throwIfAborted();
            options.onProgress?.([...result.records], i, inputs.length, page + 1, doc.pageCount);
            if (step.kind === 'rotate') {
              if (![1, 2, 3].includes(step.turns)) throw new Error('Invalid rotation');
              rotatePages(doc, [page], step.turns);
            } else flattenPage(doc, page);
            doc.releasePage(page);
            await yieldToMain();
          }
      }
      options.signal?.throwIfAborted();
      const bytes = doc.save();
      if (outputBytes + bytes.length > MAX_BYTES)
        throw new Error('Batch output exceeds 256 MB; run smaller batches');
      const output = outputName(input.name, names);
      result.files[output] = bytes;
      outputBytes += bytes.length;
      result.records.push({
        input: input.name,
        status: 'done',
        output,
        pages: doc.pageCount,
        ...(signed ? { signaturesInvalidated: true } : {}),
        ...(bates ? { firstBates: nextBates, lastBates: pendingNext - 1 } : {}),
      });
      nextBates = pendingNext;
    } catch (e) {
      result.records.push({
        input: input.name,
        status: options.signal?.aborted ? 'cancelled' : 'failed',
        ...(options.signal?.aborted ? {} : { error: e instanceof Error ? e.message : String(e) }),
      });
    } finally {
      doc?.dispose();
    }
    options.onProgress?.([...result.records], i + 1, inputs.length);
    await yieldToMain();
  }
  options.onProgress?.([...result.records], inputs.length, inputs.length);
  return result;
}
export function batchArchive(result: BatchResult): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    zip(
      {
        ...result.files,
        'manifest.json': strToU8(
          JSON.stringify({ generatedAt: new Date().toISOString(), files: result.records }, null, 2),
        ),
      },
      { level: 0 },
      (error, data) => (error ? reject(error) : resolve(data)),
    ),
  );
}
