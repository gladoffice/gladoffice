// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import type { PdfDocument } from '@/engine/pdfium/document';
import { useDocumentStore } from '@/app/stores/documentStore';

/**
 * The one decoration a Watermark or Header & Footer dialog applies, bound to the
 * document it opened on. Closing, unmounting or another source aborts it.
 */
export function useDecorationOperation(onClose: () => void) {
  const [owner] = useState(() => useDocumentStore.getState());
  const current = useDocumentStore((state) => !!owner.doc && state.doc === owner.doc);
  const generation = useDocumentStore((state) => state.sourceGeneration);
  const operation = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (generation !== owner.sourceGeneration) operation.current?.abort();
  }, [generation, owner.sourceGeneration]);
  const close = () => {
    operation.current?.abort();
    onClose();
  };
  const submit = async (
    apply: (guard: { document: PdfDocument; signal: AbortSignal }) => Promise<boolean>,
  ) => {
    if (!current || !owner.doc || operation.current) return;
    const run = new AbortController();
    operation.current = run;
    setPending(true);
    const ok = await apply({ document: owner.doc, signal: run.signal });
    operation.current = null;
    setPending(false);
    if (ok && !run.signal.aborted) onClose();
  };
  return { current, pending, close, submit };
}
