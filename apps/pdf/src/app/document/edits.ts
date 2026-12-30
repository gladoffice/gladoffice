// SPDX-License-Identifier: Apache-2.0
import { cutTold } from '@gladoffice/platform/cut-text';
import { documentEdits } from '@gladoffice/platform/document-edits';
import { documentAllows } from '@/app/stores/documentStore';

/** The open PDF's changes (docs/spec/agent-rpc.md, Places); each mount counts its own. */
export let pdfEdits = documentEdits({ onDirty() {} });

export function countPdfEdits(...context: Parameters<typeof documentEdits>): void {
  pdfEdits = documentEdits(...context);
}

/** `page 3`, for a label that names what an operation changed. */
export const onPages = (indices: readonly number[]) =>
  `page ${indices.map((index) => index + 1).join(', ')}`;

/**
 * An annotation's label, with the words written in it: no AI has seen them yet. A PDF that
 * forbids copying gives an AI no note's words, so the label has none there.
 */
export const annotates = (pages: readonly number[], ...texts: (string | undefined)[]) => {
  const words = documentAllows('copy') ? texts.filter(Boolean).join(' | ') : '';
  return `annotate: ${onPages(pages)}${words && `, note "${cutTold(words, 200)}"`}`;
};
