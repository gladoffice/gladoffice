<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { normalizeLang } from '@gladoffice/i18n';
  import { t, lang } from '@/web-svelte/reactive';
  import { useUiStore, type DialogRequest } from '@/app/stores/uiStore';
  import type { ImageToolsSession } from '@/app/editor/image-tools-session';
  import ImageTools from '@/web-svelte/ImageTools.svelte';

  let { request }: { request: DialogRequest } = $props();
  const mode = $derived(request.payload?.mode as 'crop' | 'cutout' | 'opacity');
  const session = $derived(request.payload?.session as ImageToolsSession | undefined);
</script>

{#if session && ['crop', 'cutout', 'opacity'].includes(String(mode))}
  <ImageTools
    {session}
    {mode}
    labels={{
      title: t(`imageTools.${mode}`),
      cropHint: t('imageTools.cropHint'),
      preview: t('imageTools.preview'),
      cropSelection: t('imageTools.cropSelection'),
      topLeft: t('imageTools.topLeft'),
      topRight: t('imageTools.topRight'),
      bottomLeft: t('imageTools.bottomLeft'),
      bottomRight: t('imageTools.bottomRight'),
      tolerance: t('imageTools.tolerance'),
      opacityValue: t('imageTools.opacityValue'),
      unavailable: t('imageTools.unavailable'),
      apply: t('common.apply'),
      cancel: t('common.cancel'),
    }}
    lang={normalizeLang(lang())}
    returnFocus={request.payload?.returnFocus instanceof HTMLElement
      ? request.payload.returnFocus
      : undefined}
    onClose={() => {
      if (useUiStore.getState().dialog === request) useUiStore.getState().closeDialog();
    }}
  />
{/if}
