// SPDX-License-Identifier: Apache-2.0
import { createStore } from '@/app/stores/store.svelte';
import { documentStore } from './documentStore';

/** Ephemeral selection only; document bytes and undo remain in their existing authorities. */
export const decorationSelectionStore = createStore<{
  selectedId: string | null;
  select(selectedId: string | null): void;
}>((set) => ({ selectedId: null, select: (selectedId) => set({ selectedId }) }));

documentStore.subscribe((state, previous) => {
  if (state.sourceGeneration !== previous.sourceGeneration)
    decorationSelectionStore.getState().select(null);
});
