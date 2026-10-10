// SPDX-License-Identifier: Apache-2.0
import { PdfDocument } from '../pdfium/document';
import {
  decorationObjectIdentity,
  decorationObjectAnchors,
  markDecorationAnchor,
  readDecorationGroups,
  removeDecorationGroup,
} from '../pdfium/decoration-groups';
import { generateContent } from '../pdfium/objects';
import { getPageBoxes } from '../pdfium/pages';
import { isEncrypted } from '../pdfium/security';
import { readCanonicalPdf, get } from './compact';
import {
  snapshotNativePageObject,
  AgentSnapshotWriter,
  NativeObjectSnapshotBudget,
  type NativeObjectSnapshot,
} from './agent-object-snapshots';

export class DecorationSnapshotConflict extends Error {
  constructor() {
    super('The saved decoration cannot be restored unambiguously');
  }
}
interface DecorationPageSnapshot {
  objectNumber: number;
  boxes: ReturnType<typeof getPageBoxes>;
  /** All surviving original objects, in their original order. */
  anchors: string[];
  members: {
    before: string | null;
    after: string | null;
    native: NativeObjectSnapshot;
  }[];
}
export interface DecorationRemovalSnapshot {
  groupId: string;
  pages: DecorationPageSnapshot[];
}
const conflict = (): never => {
  throw new DecorationSnapshotConflict();
};
/** Canonical object reassembly cannot preserve an encryption envelope or signed byte ranges. */
export function supportsDecorationSnapshot(doc: PdfDocument): boolean {
  return !isEncrypted(doc) && doc.m.FPDF_GetSignatureCount(doc.handle) === 0;
}
function objects(doc: PdfDocument, pageIndex: number): number[] {
  const page = doc.page(pageIndex);
  const count = doc.m.FPDFPage_CountObjects(page);
  if (count < 0 || count > 10_000) return conflict();
  return Array.from({ length: count }, (_, i) => doc.m.FPDFPage_GetObject(page, i));
}
function pageNumbers(doc: PdfDocument): number[] {
  const numbers = Array.from({ length: doc.pageCount }, (_, index) =>
    doc.m.EPDFPage_GetObjectNumber(doc.page(index)),
  );
  if (numbers.some((number) => number <= 0) || new Set(numbers).size !== numbers.length)
    return conflict();
  return numbers;
}

/** Only mutate an isolated staged document. The caller owns guarded live adoption. */
export async function removeDecorationWithSnapshot(
  doc: PdfDocument,
  groupId: string,
  assertCurrent: () => void = () => {},
): Promise<DecorationRemovalSnapshot> {
  if (
    !supportsDecorationSnapshot(doc) ||
    !readDecorationGroups(doc).some((group) => group.id === groupId)
  )
    return conflict();
  const sourceBytes = doc.save();
  if (get(readCanonicalPdf(sourceBytes).trailer, 'Encrypt')) return conflict();
  const budget = new NativeObjectSnapshotBudget();
  budget.assertCapacity(
    sourceBytes.length,
    readDecorationGroups(doc).find((group) => group.id === groupId)!.objectCount,
  );
  let retained = 0;
  const numbers = pageNumbers(doc);
  const pages: DecorationPageSnapshot[] = [];
  for (let pageIndex = 0; pageIndex < doc.pageCount; pageIndex++) {
    const entries = objects(doc, pageIndex);
    const members = entries.map((object) => decorationObjectIdentity(doc, object)?.id === groupId);
    if (!members.some(Boolean)) continue;
    const anchors = entries.map((object, i) =>
      members[i] ? null : markDecorationAnchor(doc, object),
    );
    const surviving = anchors.filter((anchor): anchor is string => anchor !== null);
    if (new Set(surviving).size !== surviving.length) return conflict();
    generateContent(doc, pageIndex);
    const page: DecorationPageSnapshot = {
      objectNumber: numbers[pageIndex]!,
      boxes: getPageBoxes(doc, pageIndex),
      anchors: surviving,
      members: [],
    };
    for (let i = 0; i < entries.length; i++) {
      if (!members[i]) continue;
      const native = await snapshotNativePageObject(doc, pageIndex, i, budget);
      assertCurrent();
      retained += JSON.stringify(native).length;
      if (retained > 64 * 1024 * 1024) return conflict();
      page.members.push({
        before: anchors.slice(0, i).findLast((anchor) => anchor !== null) ?? null,
        after: anchors.slice(i + 1).find((anchor) => anchor !== null) ?? null,
        native,
      });
    }
    pages.push(page);
  }
  if (
    removeDecorationGroup(doc, groupId) !==
    pages.reduce((count, page) => count + page.members.length, 0)
  )
    return conflict();
  return { groupId, pages };
}

/** Reassemble exact serialized native members with separate resource namespaces. */
export async function restoreDecorationSnapshot(
  bytes: Uint8Array,
  snapshot: DecorationRemovalSnapshot,
  password?: string,
  assertCurrent: () => void = () => {},
): Promise<Uint8Array> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    assertCurrent();
    if (
      !supportsDecorationSnapshot(doc) ||
      readDecorationGroups(doc).some((group) => group.id === snapshot.groupId)
    )
      return conflict();
    const numbers = pageNumbers(doc);
    const plans = snapshot.pages.map((saved) => {
      const index = numbers.indexOf(saved.objectNumber);
      if (index < 0 || JSON.stringify(getPageBoxes(doc, index)) !== JSON.stringify(saved.boxes))
        return conflict();
      const entries = objects(doc, index);
      const wanted = new Set(saved.anchors);
      const current = entries.flatMap((object) => {
        const ids = decorationObjectAnchors(doc, object).filter((id) => wanted.has(id));
        if (ids.length > 1) return conflict();
        return ids;
      });
      if (JSON.stringify(current) !== JSON.stringify(saved.anchors)) return conflict();
      return { saved, index, entries };
    });
    // All target identity/order/geometry checks precede any staged reconstruction.
    const canonical = doc.save();
    const budget = new NativeObjectSnapshotBudget();
    budget.assertCapacity(
      canonical.length,
      plans.reduce((count, plan) => count + plan.entries.length, 0),
    );
    const writer = new AgentSnapshotWriter(readCanonicalPdf(canonical));
    for (const { saved, index, entries } of plans) {
      const ordered: { anchors: string[]; native: NativeObjectSnapshot }[] = [];
      for (let i = 0; i < entries.length; i++) {
        const native = await snapshotNativePageObject(doc, index, i, budget);
        assertCurrent();
        ordered.push({ anchors: decorationObjectAnchors(doc, entries[i]!), native });
      }
      let previous: (typeof ordered)[number] | undefined;
      let previousSlot: (typeof saved.members)[number] | undefined;
      for (const member of saved.members) {
        let at: number;
        if (
          previous &&
          previousSlot?.before === member.before &&
          previousSlot.after === member.after
        )
          at = ordered.indexOf(previous) + 1;
        else if (member.after)
          at = ordered.findIndex((entry) => entry.anchors.includes(member.after!));
        else if (member.before) {
          const anchor = ordered.findIndex((entry) => entry.anchors.includes(member.before!));
          if (anchor < 0) return conflict();
          at = anchor + 1;
        } else at = 0;
        if (at < 0) return conflict();
        previous = { anchors: [], native: member.native };
        previousSlot = member;
        ordered.splice(at, 0, previous);
      }
      writer.replacePageObjects(
        saved.objectNumber,
        ordered.map((entry) => entry.native),
      );
    }
    const output = writer.save();
    const reopened = await PdfDocument.open(output);
    try {
      assertCurrent();
      const restored = readDecorationGroups(reopened).find(
        (group) => group.id === snapshot.groupId,
      );
      if (
        reopened.pageCount !== doc.pageCount ||
        restored?.objectCount !==
          snapshot.pages.reduce((count, page) => count + page.members.length, 0)
      )
        return conflict();
    } finally {
      reopened.dispose();
    }
    return output;
  } finally {
    doc.dispose();
  }
}
