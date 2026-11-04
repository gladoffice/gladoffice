<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { openRemoveBackground } from '@gladoffice/cutout';
  import { normalizeLang } from '@gladoffice/i18n';
  import { t, lang } from '@/web-svelte/reactive';
  import { uiStore, type DialogRequest } from '@/app/stores/uiStore';
  import type { ImageToolsSession } from '@/app/editor/image-tools-session';
  import ImageTools from '@/web-svelte/ImageTools.svelte';

  let { request }: { request: DialogRequest } = $props();
  const mode = $derived(request.payload?.mode as 'crop' | 'cutout' | 'opacity');
  const session = $derived(request.payload?.session as ImageToolsSession | undefined);
  function close() {
    if (uiStore.getState().dialog === request) uiStore.getState().closeDialog();
  }
  $effect(() => {
    if (mode !== 'cutout' || !session) return;
    const owner = session;
    const closed = new AbortController();
    void (async () => {
      try {
        const source = await owner.load();
        if (closed.signal.aborted) return;
        if (!source) throw new Error('Image unavailable');
        const canvas = document.createElement('canvas');
        canvas.width = source.width;
        canvas.height = source.height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        context.putImageData(
          new ImageData(new Uint8ClampedArray(source.rgba), source.width, source.height),
          0,
          0,
        );
        const result = await openRemoveBackground({
          src: canvas.toDataURL('image/png'),
          lang,
          signal: closed.signal,
        });
        if (closed.signal.aborted) return;
        if (
          result &&
          !owner.apply({
            kind: 'replace',
            pixels: {
              width: result.pixels.width,
              height: result.pixels.height,
              rgba: new Uint8Array(result.pixels.data),
            },
          })
        )
          throw new Error('Image replacement failed');
      } catch {
        if (!closed.signal.aborted) uiStore.getState().toast('error', t('imageTools.unavailable'));
      } finally {
        if (!closed.signal.aborted) close();
      }
    })();
    return () => {
      closed.abort();
      owner.dispose();
    };
  });
</script>

{#if session && (mode === 'crop' || mode === 'opacity')}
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
      opacityValue: t('imageTools.opacityValue'),
      unavailable: t('imageTools.unavailable'),
      apply: t('common.apply'),
      cancel: t('common.cancel'),
    }}
    lang={normalizeLang(lang())}
    returnFocus={request.payload?.returnFocus instanceof HTMLElement
      ? request.payload.returnFocus
      : undefined}
    onClose={close}
  />
{/if}
