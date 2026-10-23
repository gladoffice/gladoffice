// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from '@/engine/pdfium/document';
import { useDocumentStore } from '@/app/stores/documentStore';
import { watch } from '@/web-svelte/reactive';

/** Closing, unmounting or another source aborts the dialog's decoration. */
export function decorationOperation(onClose: () => void) {
  const owner = useDocumentStore.getState();
  const document = watch(useDocumentStore);
  const current = $derived(!!owner.doc && document.current.doc === owner.doc);
  let operation: AbortController | null = null;
  let pending = $state(false);
  $effect(() => () => operation?.abort());
  $effect(() => {
    if (document.current.sourceGeneration !== owner.sourceGeneration) operation?.abort();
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
    async submit(
      apply: (guard: { document: PdfDocument; signal: AbortSignal }) => Promise<boolean>,
    ) {
      if (!current || !owner.doc || operation) return;
      const run = new AbortController();
      operation = run;
      pending = true;
      const ok = await apply({ document: owner.doc, signal: run.signal });
      operation = null;
      pending = false;
      if (ok && !run.signal.aborted) onClose();
    },
  };
}
