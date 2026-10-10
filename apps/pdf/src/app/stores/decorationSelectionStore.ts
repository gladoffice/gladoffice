// SPDX-License-Identifier: Apache-2.0
import { create } from 'zustand';
import { useDocumentStore } from './documentStore';

/** Ephemeral selection only; document bytes and undo remain in their existing authorities. */
export const useDecorationSelectionStore = create<{
  selectedId: string | null;
  select(selectedId: string | null): void;
}>((set) => ({ selectedId: null, select: (selectedId) => set({ selectedId }) }));

useDocumentStore.subscribe((state, previous) => {
  if (state.sourceGeneration !== previous.sourceGeneration)
    useDecorationSelectionStore.getState().select(null);
});
