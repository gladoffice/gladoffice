<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { lang, watch } from '@/web-svelte/reactive';
  import CommentMargin from '@/web-svelte/CommentMargin.svelte';
  import DecorationSelection from '@/web-svelte/DecorationSelection.svelte';
  import type { DecorationSelectionProps } from '@/web-svelte/decoration-selection';
  import { readPageDecorationRegions } from '@/engine/pdfium/decoration-groups';
  import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
  import { decorationActions } from '@/app/document/decoration-actions';
  import { useDecorationSelectionStore } from '@/app/stores/decorationSelectionStore';
  import type { CommentMarginProps } from '@/app/annotations/comment-threads';
  import { useUiStore } from '@/app/stores/uiStore';
  import type { PageInfo } from '@/engine/pdfium/document';
  import { deviceScale, renderPage } from '@/engine/pdfium/render';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { cancelRender, enqueueRender, RenderCancelled } from '@/app/render/renderQueue';
  import EditOverlay from '@/app/editor/components/EditOverlay.svelte';
  import LinkLayer from './LinkLayer.svelte';
  import TextLayer from './TextLayer.svelte';
  import AnnotLayer from './AnnotLayer.svelte';
  import DrawLayer from './DrawLayer.svelte';
  import FindLayer from './FindLayer.svelte';
  import FormLayer from './FormLayer.svelte';
  import { useViewStore, MARKUP_TOOLS, isAnnotTool } from '@/app/stores/viewStore';
  import { useAnnotationStore } from '@/app/stores/annotationStore';

  let {
    info,
    zoom,
    revision,
    active,
    priority,
    dpr,
    editing,
    commentMargin,
  }: {
    info: PageInfo;
    /** CSS pixels per PDF point. */
    zoom: number;
    /** Bumps when the page content changed. */
    revision: number;
    /** Whether the page is within the render window. */
    active: boolean;
    /** 0 = on screen, 1 = near. */
    priority: 0 | 1;
    dpr: number;
    /** Mount the editing overlay (edit mode). */
    editing: boolean;
    commentMargin?: CommentMarginProps;
  } = $props();
  const documentState = watch(useDocumentStore);
  const decoration = watch(useDecorationSelectionStore);
  const view = watch(useViewStore);
  const annotation = watch(useAnnotationStore);
  const doc = $derived(documentState.current.doc);
  const tool = $derived(view.current.tool);
  const tab = $derived(view.current.tab);
  const hasHits = $derived(annotation.current.findHits.length > 0);
  const selectedDecoration = $derived(decoration.current.selectedId);
  const pageIndex = $derived(info.index);
  let canvas: HTMLCanvasElement | undefined;
  let rendered = $state<{ zoom: number; revision: number } | null>(null);
  // Monotonic "the bitmap changed" counter for overlays that mask edited text
  // until the page repaints underneath them.
  let paintCount = $state(0);
  const cssWidth = $derived(Math.round(info.width * zoom));
  const cssHeight = $derived(Math.round(info.height * zoom));
  const decorationRegions = $derived.by(() => {
    // PDFium can mutate in place; the page revision invalidates this native read.
    void [doc, pageIndex, revision, active, editing, tool];
    return doc && !doc.isDisposed && active && !editing && tool === 'hand'
      ? readPageDecorationRegions(doc, pageIndex)
      : [];
  });
  const decorationProps = $derived.by((): DecorationSelectionProps | null => {
    const document = doc;
    if (!document || !decorationRegions.length) return null;
    const canModify = () =>
      !document.isDisposed &&
      useDocumentStore.getState().doc === document &&
      (isOwnerUnlocked(document) || readPermissions(document).modify);
    return {
      documentKey: document,
      lang: lang(),
      regions: decorationRegions,
      zoom: cssWidth / info.width,
      selectedId: selectedDecoration,
      canRemove: canModify(),
      onSelect: (id) => useDecorationSelectionStore.getState().select(id),
      async onRemove(id, signal) {
        const ok = await decorationActions.remove(id, { document, signal, canApply: canModify });
        if (ok && useDecorationSelectionStore.getState().selectedId === id)
          useDecorationSelectionStore.getState().select(null);
        return ok;
      },
    };
  });

  $effect(() => {
    const inputs = { active, zoom, revision, priority, dpr, info };
    // `rendered` only records what the canvas holds; it does not schedule another render.
    return untrack(() => {
      const { active, zoom, revision, priority, dpr, info } = inputs;
      const key = `page:${info.index}`;
      if (!active) {
        cancelRender(key);
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        rendered = null;
        return;
      }
      if (!canvas || (rendered && rendered.zoom === zoom && rendered.revision === revision)) return;
      let cancelled = false;
      const timer = setTimeout(
        () => {
          enqueueRender(key, priority, () => {
            const doc = useDocumentStore.getState().doc;
            if (!doc || doc.isDisposed) return null;
            const scale = deviceScale(info, zoom, dpr);
            return renderPage(doc, info.index, { scale });
          })
            .then((bitmap) => {
              if (cancelled || !bitmap || !canvas) return;
              canvas.width = bitmap.width;
              canvas.height = bitmap.height;
              const ctx = canvas.getContext('2d');
              if (!ctx) return;
              ctx.putImageData(new ImageData(bitmap.data, bitmap.width, bitmap.height), 0, 0);
              rendered = { zoom, revision };
              paintCount += 1;
            })
            .catch((e: unknown) => {
              if (!(e instanceof RenderCancelled)) console.error('render failed', e);
            });
          // Debounce zoom storms: the old bitmap is CSS-scaled in the meantime.
        },
        rendered && rendered.zoom !== zoom ? 120 : 0,
      );
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    });
  });
</script>

<div
  data-page={info.index}
  data-testid={`page-${info.index}`}
  class="pdf-paper relative mx-auto bg-white shadow-[0_1px_4px_rgba(0,0,0,0.25)]"
  style:width={`${cssWidth}px`}
  style:height={`${cssHeight}px`}
>
  {#if commentMargin}<CommentMargin {...commentMargin} />{/if}
  <canvas
    bind:this={canvas}
    data-page={info.index}
    class="absolute inset-0 block h-full w-full"
    aria-label={`Page ${info.index + 1}`}
  ></canvas>
  {#if active && !rendered}
    <div class="absolute inset-0 animate-pulse bg-slate-100" aria-hidden="true"></div>
  {/if}
  {#if decorationProps}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="absolute inset-0"
      style:pointer-events="none"
      onpointerdown={(event) => event.stopPropagation()}
    >
      <DecorationSelection {...decorationProps} />
    </div>
  {/if}
  {#if active && !editing}
    {#if tool === 'hand' || tool === 'select'}
      <LinkLayer pageIndex={info.index} zoom={cssWidth / info.width} {revision} />
    {/if}
    {#if hasHits}<FindLayer pageIndex={info.index} zoom={cssWidth / info.width} />{/if}
    <FormLayer
      pageIndex={info.index}
      zoom={cssWidth / info.width}
      {revision}
      design={tab === 'forms'}
      onSignField={(target) => useUiStore.getState().openDialog('quickSign', { target })}
    />
    <AnnotLayer pageIndex={info.index} zoom={cssWidth / info.width} {revision} />
    {#if tool === 'select' || tool === 'redact-text' || (MARKUP_TOOLS as readonly string[]).includes(tool)}
      <TextLayer pageIndex={info.index} zoom={cssWidth / info.width} />
    {/if}
    {#if isAnnotTool(tool) && !(MARKUP_TOOLS as readonly string[]).includes(tool) && tool !== 'eraser'}
      <DrawLayer pageIndex={info.index} zoom={cssWidth / info.width} />
    {/if}
  {/if}
  {#if editing && active}
    <EditOverlay
      pageIndex={info.index}
      cssScale={cssWidth / info.width}
      paintedRevision={paintCount}
    />
  {/if}
</div>
