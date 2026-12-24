// SPDX-License-Identifier: Apache-2.0
import { documentStore } from '@/app/stores/documentStore';

/** Closing, unmounting or another source aborts the dialog's decoration; an edit does not. */
export function decorationOperation(onClose: () => void) {
  const { sourceGeneration } = documentStore.getState();
  const document = documentStore;
  const current = $derived(
    !!document.current.doc && document.current.sourceGeneration === sourceGeneration,
  );
  let operation: AbortController | null = null;
  let pending = $state(false);
  $effect(() => () => operation?.abort());
  $effect(() => {
    if (!current) operation?.abort();
  });
  return {
    get current() {
      return current;
    },
    get pending() {
      return pending;
    },
    close() {
      operation?.abort();
      onClose();
    },
    async submit(apply: (guard: { signal: AbortSignal }) => Promise<boolean>) {
      if (!current || operation) return;
      const run = new AbortController();
      operation = run;
      pending = true;
      const ok = await apply({ signal: run.signal });
      operation = null;
      pending = false;
      if (ok && !run.signal.aborted) onClose();
    },
  };
}
