<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { openRemoveBackground } from '@gladoffice/cutout';
  import { normalizeLang } from '@gladoffice/i18n';
  import { t, lang } from '@/web-svelte/reactive';
  import { uiStore, type DialogRequest } from '@/app/stores/uiStore';
  import type { ImageToolsSession } from '@/app/editor/image-tools-session';
  import { linkHost } from '@/app/editor/link-host';
  import ImageTools from '@/web-svelte/ImageTools.svelte';

  let { request }: { request: DialogRequest } = $props();
  const mode = $derived(request.payload?.mode as 'crop' | 'cutout' | 'opacity' | 'edit' | 'tab');
  const session = $derived(request.payload?.session as ImageToolsSession | undefined);
  function close() {
    if (uiStore.getState().dialog === request) uiStore.getState().closeDialog();
  }
  /**
   * A linked tab on the picture (docs/spec/image-editor.md, Linked tab): as it is, or the
   * modal's with its changes
   */
  async function openInTab(owner: ImageToolsSession, blob: Blob, unsaved = false) {
    const openLinked = linkHost.openLinked;
    if (!openLinked) return;
    const [{ openLinkedPicture }, { editorStore }, { documentEditable }] = await Promise.all([
      import('@/app/editor/linked-picture'),
      import('@/app/editor/editorSession'),
      import('@/app/editor/open-image-tools'),
    ]);
    openLinkedPicture({
      openLinked,
      store: editorStore,
      target: owner.target,
      blob,
      bytes: new Uint8Array(await blob.arrayBuffer()),
      name: t('imageTools.picture'),
      unsaved,
      canEdit: documentEditable(),
    });
  }
  /** Edit picture (docs/spec/image-editor.md, Hosts): the editor's PNG or JPEG as pixels */
  async function editPicture(src: string, signal: AbortSignal, owner: ImageToolsSession) {
    const { openImageEditor } = await import('@gladoffice/image-editor');
    const result = await openImageEditor({
      src,
      lang,
      signal,
      ...(linkHost.openLinked ? { openInTab: t('imageTools.openInTab') } : {}),
    });
    if (!result) return null;
    if (result.newTab) {
      await openInTab(owner, result.blob, result.unsaved);
      return null;
    }
    const bitmap = await createImageBitmap(result.blob);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      return { pixels: { width: bitmap.width, height: bitmap.height, data } };
    } finally {
      bitmap.close();
    }
  }
  // Remove Background and Edit picture: a modal on the picture, its result one replace command
  $effect(() => {
    if ((mode !== 'cutout' && mode !== 'edit' && mode !== 'tab') || !session) return;
    const kind = mode;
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
        const src = canvas.toDataURL('image/png');
        if (kind === 'tab') {
          const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
          if (!png) throw new Error('Image unavailable');
          await openInTab(owner, png);
          return;
        }
        const result =
          kind === 'edit'
            ? await editPicture(src, closed.signal, owner)
            : await openRemoveBackground({ src, lang, signal: closed.signal });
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
        if (!closed.signal.aborted) showToast(t('imageTools.unavailable'), 'error');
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
      close: t('common.close'),
    }}
    lang={normalizeLang(lang())}
    returnFocus={request.payload?.returnFocus instanceof HTMLElement
      ? request.payload.returnFocus
      : undefined}
    onClose={close}
  />
{/if}
