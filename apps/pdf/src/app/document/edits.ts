// SPDX-License-Identifier: Apache-2.0
import { documentEdits } from '@gladoffice/platform/document-edits';

/** The open PDF's changes (docs/spec/agent-rpc.md, Places); each mount counts its own. */
export let pdfEdits = documentEdits({ onDirty() {} });

export function countPdfEdits(...context: Parameters<typeof documentEdits>): void {
  pdfEdits = documentEdits(...context);
}

/** `page 3`, for a label that names what an operation changed. */
export const onPages = (indices: readonly number[]) =>
  `page ${indices.map((index) => index + 1).join(', ')}`;
