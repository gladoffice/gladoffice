// SPDX-License-Identifier: Apache-2.0
import { useTranslation } from 'react-i18next';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import { useXfaWarningStore } from '@/app/forms/xfa-session';
import XfaWarning from '@/web-svelte/XfaWarning.svelte';

/** Save warnings are independent of ordinary editing dialogs and keep their response token. */
export function XfaWarningHost() {
  const { t } = useTranslation();
  const state = useXfaWarningStore((s) => s.state);
  const respond = useXfaWarningStore((s) => s.respond);
  if (!state) return null;
  return (
    <SvelteFeature
      component={XfaWarning}
      props={{
        state,
        onRespond: respond,
        labels: {
          title: t('forms.xfa.title'),
          openMessage: t('forms.xfa.openMessage'),
          saveTitle: t('forms.xfa.saveTitle'),
          saveMessage: t('forms.xfa.saveMessage'),
          continueSave: t('forms.xfa.continueSave'),
          close: t('common.close'),
          cancel: t('common.cancel'),
        },
      }}
    />
  );
}
