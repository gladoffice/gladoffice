// SPDX-License-Identifier: Apache-2.0
import type { EditorOutputReservation, Reply } from '@gladoffice/platform';
import { MutationGate } from '@/engine/mutation-reservation';
import { useDocumentStore } from '@/app/stores/documentStore';

/** One gate for the live PDF island, never used by isolated staging documents. */
export const pdfMutationGate = new MutationGate();

export async function reservePdfOutputMutations(): Promise<Reply<EditorOutputReservation>> {
  const state = useDocumentStore.getState();
  if (!state.doc || state.doc.isDisposed || !state.file || state.loading)
    return { ok: false, code: 'conflict', message: 'The PDF is not ready for a reservation' };
  const reservation = pdfMutationGate.reserve();
  const current = useDocumentStore.getState();
  if (
    current.doc !== state.doc ||
    current.sourceGeneration !== state.sourceGeneration ||
    !pdfMutationGate.reserved
  ) {
    reservation?.release();
    return { ok: false, code: 'conflict', message: 'The PDF changed during reservation' };
  }
  return reservation
    ? { ok: true, value: reservation }
    : { ok: false, code: 'conflict', message: 'A PDF operation or reservation is active' };
}

/** The mount calls this immediately before its authoritative teardown. */
export function releasePdfOutputReservation(): void {
  pdfMutationGate.releaseReservation();
}
