// SPDX-License-Identifier: Apache-2.0
import {
  restoreDecorationSnapshot,
  DecorationSnapshotConflict,
  type DecorationRemovalSnapshot,
} from '@/engine/pdfdoc/decoration-snapshot';
import {
  restorePageGeometryInverse,
  type PageGeometrySnapshot,
} from '@/engine/pdfdoc/page-tools-geometry-inverse';
import {
  restoreRedactionInverse,
  type RedactionInverseSnapshot,
} from '@/engine/pdfdoc/page-tools-redaction-inverse';
import { PdfError } from '@/engine/errors';
import {
  restorePageSequenceInverse,
  type PageSequenceSnapshot,
} from '@/engine/pdfdoc/page-tools-sequence-inverse';
import type { PdfImageInverse } from './image-executor';
import type { PdfTextInverse } from './text-executor';
import type { AgentErrorCode, AgentReceipt, DocumentStamp } from '@gladoffice/platform';
import { DocumentOpCancelled } from '@/app/document/runDocumentOp';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { PdfDocument } from '@/engine/pdfium/document';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import {
  identifyPageObjects,
  agentObjectIdentity,
  NativeObjectSnapshotBudget,
  nativeObjectFingerprint,
  snapshotNativePageObject,
} from '@/engine/pdfdoc/agent-object-snapshots';
import { supportsDecorationSnapshot } from '@/engine/pdfdoc/decoration-snapshot';
import { removeDecorationGroup, decorationObjectIdentity } from '@/engine/pdfium/decoration-groups';
import { reorderPages } from '@/engine/pdfdoc/reorder';
import { rotatePages } from '@/engine/pdfium/pages';
import { FIELD, readFields, setFieldValue, type FormField } from '@/engine/pdfium/forms';
import { saveDocument } from '@/app/document/saveDocument';
import { deleteAnnotation, readAnnotations, type AnnotationInfo } from '@/engine/pdfium/annots';

/** Safe application-owned messages only; never echo provider data or caught errors. */
export class PdfAgentFailure extends DocumentOpCancelled {
  constructor(
    readonly code: AgentErrorCode,
    readonly detail: string,
  ) {
    super();
  }
}

export function sameStamp(a: DocumentStamp, b: DocumentStamp): boolean {
  return (
    a.sessionId === b.sessionId &&
    a.sourceGeneration === b.sourceGeneration &&
    a.revision === b.revision
  );
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

export interface PdfFieldSnapshot {
  pageObjectNumber: number;
  widgetObjectNumber: number;
  field: FormField;
}

export function capturePdfFields(doc: PdfDocument, pageNumbers: number[]): PdfFieldSnapshot[] {
  return pageNumbers.flatMap((pageObjectNumber, index) =>
    readFields(doc, index).map((field) => {
      const annot = doc.m.FPDFPage_GetAnnot(doc.page(index), field.index);
      try {
        return {
          pageObjectNumber,
          widgetObjectNumber: doc.m.EPDFAnnot_GetObjectNumber(annot),
          field: structuredClone(field),
        };
      } finally {
        doc.m.FPDFPage_CloseAnnot(annot);
      }
    }),
  );
}

export function fieldFingerprint(field: FormField): string {
  const { index: _index, ...value } = field;
  return JSON.stringify(value);
}

export type PdfMetadataKey = 'title' | 'author' | 'subject' | 'keywords' | 'creator';

/** Exact saved native evidence, including blend, clips, fonts and resource graphs. */
export async function capturePdfDecoration(
  doc: PdfDocument,
  pageNumbers: number[],
  groupId: string,
  assertCurrent: () => void = () => {},
  createIdentities = false,
): Promise<string> {
  if (!supportsDecorationSnapshot(doc))
    throw new PdfAgentFailure('unsupported', 'Protected decoration snapshots are unavailable');
  const budget = new NativeObjectSnapshotBudget();
  const members: { pageObjectNumber: number; id: string; fingerprint: string }[] = [];
  for (let pageIndex = 0; pageIndex < doc.pageCount; pageIndex++) {
    const page = doc.page(pageIndex);
    const indices = Array.from(
      { length: doc.m.FPDFPage_CountObjects(page) },
      (_, index) => index,
    ).filter(
      (index) =>
        decorationObjectIdentity(doc, doc.m.FPDFPage_GetObject(page, index))?.id === groupId,
    );
    if (!indices.length) continue;
    identifyPageObjects(doc, pageIndex, createIdentities);
    budget.assertCapacity(doc.save().length, indices.length);
    for (const index of indices) {
      const id = agentObjectIdentity(doc.m, doc.m.FPDFPage_GetObject(page, index));
      if (!id) throw new PdfAgentFailure('conflict', 'The original decoration identity changed');
      const native = await snapshotNativePageObject(doc, pageIndex, index, budget);
      assertCurrent();
      members.push({
        pageObjectNumber: pageNumbers[pageIndex]!,
        id,
        fingerprint: nativeObjectFingerprint(native),
      });
    }
  }
  if (!members.length) throw new PdfAgentFailure('conflict', 'The decoration group was removed');
  const result = JSON.stringify(members);
  if (result.length > 64 * 1024 * 1024)
    throw new PdfAgentFailure('unsupported', 'The decoration receipt exceeds its budget');
  return result;
}

export type PdfInverse =
  | { kind: 'order'; before: number[]; after: number[] }
  | { kind: 'geometry'; snapshot: PageGeometrySnapshot }
  | { kind: 'sequence'; snapshot: PageSequenceSnapshot }
  | { kind: 'redaction'; snapshot: RedactionInverseSnapshot }
  | { kind: 'metadata'; changes: { key: PdfMetadataKey; before: string; after: string }[] }
  | { kind: 'decoration'; groupId: string; expected: string }
  | { kind: 'decoration-restore'; snapshot: DecorationRemovalSnapshot }
  | PdfImageInverse
  | PdfTextInverse
  | { kind: 'rotation'; pages: { objectNumber: number; before: number; after: number }[] }
  | { kind: 'fields'; changes: { before: PdfFieldSnapshot; after: PdfFieldSnapshot }[] }
  | { kind: 'snapshot'; before: Uint8Array; after: Uint8Array; permission?: 'fillForms' }
  | {
      kind: 'annotation';
      pageObjectNumber: number;
      name: string;
      expected: Omit<AnnotationInfo, 'index'>;
    };

export interface PdfReceiptEntry {
  receipt: AgentReceipt;
  inverse?: PdfInverse;
  undone: boolean;
}

/** Receipt metadata and inverse material annotate the existing manual history. */
export class PdfRunReceipts {
  private readonly entries = new Map<string, PdfReceiptEntry>();

  add(receipt: AgentReceipt, inverse?: PdfInverse): void {
    if (this.entries.has(receipt.id)) throw new Error('Duplicate receipt');
    this.entries.set(receipt.id, { receipt: structuredClone(receipt), inverse, undone: false });
  }

  forRun(runId: string): AgentReceipt[] {
    return [...this.entries.values()]
      .filter((entry) => entry.receipt.runId === runId)
      .map((entry) => structuredClone(entry.receipt));
  }

  select(target: { runId: string } | { receiptId: string }): PdfReceiptEntry[] {
    return [...this.entries.values()].filter((entry) =>
      'runId' in target
        ? entry.receipt.runId === target.runId
        : entry.receipt.id === target.receiptId,
    );
  }

  markUndone(entries: PdfReceiptEntry[]): void {
    entries.forEach((entry) => {
      entry.undone = true;
    });
  }
  clear(): void {
    this.entries.clear();
  }
}

export async function pageObjectNumbers(
  bytes: Uint8Array,
  assertCurrent: () => void,
): Promise<number[]> {
  const raw = await RawPdf.parse(bytes);
  assertCurrent();
  const numbers = raw?.pageNumbers();
  if (!numbers?.length || new Set(numbers).size !== numbers.length)
    throw new PdfAgentFailure(
      'unsupported',
      'This PDF does not expose unambiguous page identities',
    );
  return numbers;
}

/** Prepare every inverse in isolation. The caller installs the single result via runBytesOp. */
export async function preparePdfUndo(
  current: Uint8Array,
  entries: PdfReceiptEntry[],
  password: string | undefined,
  assertCurrent: () => void,
): Promise<Uint8Array> {
  let bytes = current;
  for (const entry of [...entries].reverse()) {
    const inverse = entry.inverse;
    if (!inverse)
      throw new PdfAgentFailure('conflict', 'This output requires host-coordinated undo');
    if (inverse.kind === 'image') {
      const { undoPdfImage } = await import('./image-executor');
      assertCurrent();
      bytes = await undoPdfImage(bytes, inverse, password, assertCurrent);
      assertCurrent();
      continue;
    }
    if (inverse.kind === 'text') {
      const { undoPdfText } = await import('./text-executor');
      assertCurrent();
      bytes = await undoPdfText(bytes, inverse, password, assertCurrent);
      assertCurrent();
      continue;
    }
    if (inverse.kind === 'order') {
      const numbers = await pageObjectNumbers(bytes, assertCurrent);
      assertCurrent();
      const original = new Set(inverse.after);
      const remaining = numbers.filter((number) => original.has(number));
      if (
        remaining.length !== inverse.after.length ||
        remaining.some((number, index) => number !== inverse.after[index])
      )
        throw new PdfAgentFailure(
          'conflict',
          'The page order changed or an original page was replaced',
        );
      let next = 0;
      const order = numbers.map((number, index) =>
        original.has(number) ? numbers.indexOf(inverse.before[next++]!) : index,
      );
      bytes = await reorderPages(bytes, order);
      assertCurrent();
      continue;
    }
    if (inverse.kind === 'redaction') {
      try {
        bytes = await restoreRedactionInverse(bytes, inverse.snapshot, password, assertCurrent);
        assertCurrent();
      } catch (error) {
        if (error instanceof PdfError && error.code === 'UNSUPPORTED')
          throw new PdfAgentFailure(
            'conflict',
            'The redacted content or related document graph changed',
          );
        throw error;
      }
      continue;
    }
    if (inverse.kind === 'sequence') {
      try {
        bytes = await restorePageSequenceInverse(bytes, inverse.snapshot, password);
        assertCurrent();
      } catch (error) {
        if (error instanceof PdfError && error.code === 'UNSUPPORTED')
          throw new PdfAgentFailure(
            'conflict',
            'The page sequence or its related document graph changed',
          );
        throw error;
      }
      continue;
    }
    if (inverse.kind === 'geometry') {
      try {
        bytes = await restorePageGeometryInverse(bytes, inverse.snapshot, password);
        assertCurrent();
      } catch (error) {
        if (error instanceof PdfError && error.code === 'UNSUPPORTED')
          throw new PdfAgentFailure('conflict', 'The resized objects or page geometry changed');
        throw error;
      }
      continue;
    }
    if (inverse.kind === 'decoration-restore') {
      try {
        bytes = await restoreDecorationSnapshot(bytes, inverse.snapshot, password, assertCurrent);
        assertCurrent();
      } catch (error) {
        if (error instanceof DecorationSnapshotConflict)
          throw new PdfAgentFailure(
            'conflict',
            'The removed decoration overlaps later document changes',
          );
        throw error;
      }
      continue;
    }
    if (inverse.kind === 'snapshot') {
      if (!sameBytes(bytes, inverse.after))
        throw new PdfAgentFailure('conflict', 'Later edits overlap this tail-only operation');
      bytes = inverse.before.slice();
      continue;
    }
    const numbers = await pageObjectNumbers(bytes, assertCurrent);
    assertCurrent();
    const doc = await PdfDocument.open(bytes, password);
    try {
      assertCurrent();
      if (inverse.kind === 'metadata') {
        const metadata = readMetadata(doc);
        if (inverse.changes.some((change) => metadata[change.key] !== change.after))
          throw new PdfAgentFailure('conflict', 'The metadata changed after the agent edited it');
        writeMetadata(
          doc,
          Object.fromEntries(inverse.changes.map((change) => [change.key, change.before])),
        );
        bytes = saveDocument(doc);
        continue;
      }
      if (inverse.kind === 'decoration') {
        let expected: string;
        try {
          expected = await capturePdfDecoration(doc, numbers, inverse.groupId, assertCurrent);
        } catch (error) {
          if (error instanceof PdfError && error.code === 'UNSUPPORTED')
            throw new PdfAgentFailure('conflict', 'The decoration native evidence changed');
          throw error;
        }
        if (expected !== inverse.expected)
          throw new PdfAgentFailure(
            'conflict',
            'The decoration changed after the agent created it',
          );
        if (!removeDecorationGroup(doc, inverse.groupId))
          throw new PdfAgentFailure('conflict', 'The decoration could not be removed');
        bytes = saveDocument(doc);
        continue;
      }
      if (inverse.kind === 'fields') {
        const fields = capturePdfFields(doc, numbers);
        const targets = inverse.changes.map(({ before, after }) => {
          const matches = fields.filter(
            (field) =>
              field.pageObjectNumber === after.pageObjectNumber &&
              field.widgetObjectNumber === after.widgetObjectNumber,
          );
          if (
            matches.length !== 1 ||
            fieldFingerprint(matches[0]!.field) !== fieldFingerprint(after.field)
          )
            throw new PdfAgentFailure('conflict', 'A form field changed after the agent filled it');
          return { before, current: matches[0]! };
        });
        // Clear old toggle selections before restoring the selected widget in a radio group.
        targets.sort(
          (a, b) =>
            Number(a.before.field.checked === true) - Number(b.before.field.checked === true),
        );
        for (const target of targets) {
          const previous = target.before.field;
          const value =
            previous.type === FIELD.CHECKBOX || previous.type === FIELD.RADIOBUTTON
              ? !!previous.checked
              : previous.type === FIELD.LISTBOX
                ? (previous.options ?? [])
                    .filter((option) => option.selected)
                    .map((option) => option.label)
                : previous.value;
          setFieldValue(
            doc,
            numbers.indexOf(target.current.pageObjectNumber),
            target.current.field.index,
            value,
          );
        }
        bytes = saveDocument(doc);
        continue;
      }
      if (inverse.kind === 'annotation') {
        const index = numbers.indexOf(inverse.pageObjectNumber);
        if (index < 0) throw new PdfAgentFailure('conflict', 'The annotated page was removed');
        const notes = readAnnotations(doc, index);
        const matches = notes.filter((note) => note.name === inverse.name);
        if (matches.length !== 1 || notes.some((note) => note.inReplyTo === inverse.name))
          throw new PdfAgentFailure('conflict', 'The note was removed, duplicated or replied to');
        const { index: annotationIndex, ...actual } = matches[0]!;
        if (JSON.stringify(actual) !== JSON.stringify(inverse.expected))
          throw new PdfAgentFailure('conflict', 'The note was changed after the agent created it');
        deleteAnnotation(doc, index, annotationIndex);
        bytes = saveDocument(doc);
        continue;
      }
      const targets = inverse.pages.map((page) => {
        const index = numbers.indexOf(page.objectNumber);
        if (index < 0 || index >= doc.pageCount || doc.pageInfo(index).rotation !== page.after)
          throw new PdfAgentFailure('conflict', 'A rotated page was removed, replaced or edited');
        return { index, ...page };
      });
      for (const page of targets) rotatePages(doc, [page.index], page.before - page.after);
      bytes = saveDocument(doc);
    } finally {
      doc.dispose();
    }
    assertCurrent();
  }
  return bytes;
}
