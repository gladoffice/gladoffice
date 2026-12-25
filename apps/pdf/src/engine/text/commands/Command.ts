// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { EditorDocument } from '@/engine/text/model/EditorDocument';

// Every user-initiated mutation goes through a Command so it can be recorded,
// replayed, and reverted by the HistoryStack.
export interface Command {
  /** Stable identifier for telemetry / debugging. */
  readonly type: string;
  apply(doc: EditorDocument): void;
  revert(doc: EditorDocument): void;
  // Optional - some commands describe themselves for the UI (e.g. "Type in run
  // 'A1'", shown in undo history tooltips).
  describe?(): string;
  /** Optional coalescing key. Return null / undefined to never coalesce. */
  coalesceKey?(): string | null;
  // Optional - when true, a matching `coalesceKey` merges this command into the
  // previous undo step however long ago that step ran.
  coalesceIgnoresTimeWindow?(previous: Command | null): boolean;
  // Optional - true when the last revert put every page object back exactly where
  // it was (same objects, same list positions), so no paint-order repair is needed.
  revertedExactly?(): boolean;
  // Optional - true when apply left the document as it was, so there is nothing to undo.
  refused?(): boolean;
  // Optional - the command left the history for good (dropped past the limit, or a
  // discarded redo step) while its document is open: free what only it still holds.
  dispose?(): void;
}
