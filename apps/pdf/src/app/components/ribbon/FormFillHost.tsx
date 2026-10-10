// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { canFillForms, formActions, useFormStore } from '@/app/forms/formActions';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
import FormFillControls from '@/web-svelte/FormFillControls.svelte';

export function FormFillHost() {
  const { t } = useTranslation();
  const doc = useDocumentStore((s) => s.doc);
  useDocumentStore((s) => s.revision);
  useDocumentStore((s) => s.pageRevisions);
  useDocumentStore((s) => s.loading);
  useFormStore((s) => s.focusRevision);
  const busy = useUiStore((s) => !!s.busy);
  const [pending, setPending] = useState(false);
  const progress = formActions.fillProgress();
  const allowed = canFillForms();
  const canMark =
    !!doc && !doc.isDisposed && (isOwnerUnlocked(doc) || readPermissions(doc).annotate);
  const run = async (action: () => Promise<unknown>) => {
    if (pending || busy) return;
    const generation = useDocumentStore.getState().sourceGeneration;
    setPending(true);
    try {
      await action();
    } catch {
      if (generation === useDocumentStore.getState().sourceGeneration)
        useUiStore.getState().toast('error', t('forms.fill.unavailable'));
    } finally {
      setPending(false);
    }
  };
  return (
    <SvelteFeature
      component={FormFillControls}
      props={{
        ...progress,
        canNavigate: allowed,
        canFinish: allowed,
        canMark,
        busy: busy || pending,
        labels: {
          group: t('forms.fill.group'),
          previous: t('forms.fill.previous'),
          next: t('forms.fill.next'),
          finish: t('forms.fill.finish'),
          progress: t('forms.fill.progress', progress),
          check: t('forms.fill.check'),
          cross: t('forms.fill.cross'),
        },
        onPrevious: () => void run(() => formActions.previousField()),
        onNext: () => void run(() => formActions.nextField()),
        onMark: (kind: 'check' | 'cross') =>
          void run(() => formActions.chooseStaticMark(kind, t(`forms.fill.${kind}`))),
        onFinish: () =>
          void run(async () => {
            const result = await formActions.finishFilling();
            if (result.status === 'stale') return;
            const message =
              result.status === 'missing'
                ? t('forms.fill.missing', { count: result.missing.length })
                : t(`forms.fill.${result.status}`);
            useUiStore.getState().toast(result.status === 'complete' ? 'success' : 'info', message);
          }),
      }}
    />
  );
}
