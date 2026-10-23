<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { useXfaWarningStore } from '@/app/forms/xfa-session';
  import XfaWarning from '@/web-svelte/XfaWarning.svelte';
  import { t, watch } from '@/web-svelte/reactive';

  // Save warnings are independent of ordinary editing dialogs and keep their response token.
  const warning = watch(useXfaWarningStore);
</script>

{#if warning.current.state}
  <XfaWarning
    state={warning.current.state}
    onRespond={warning.current.respond}
    labels={{
      title: t('forms.xfa.title'),
      openMessage: t('forms.xfa.openMessage'),
      saveTitle: t('forms.xfa.saveTitle'),
      saveMessage: t('forms.xfa.saveMessage'),
      continueSave: t('forms.xfa.continueSave'),
      close: t('common.close'),
      cancel: t('common.cancel'),
    }}
  />
{/if}
