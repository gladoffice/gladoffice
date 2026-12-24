<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { charIndexAt, selectionRects, wordAt } from '@/engine/pdfium/textsel';
  import { deviceToPage, rectToDevice, type DeviceRect } from '@/engine/pdfium/coords';
  import { ANNOT } from '@/engine/pdfium/annots';
  import { documentStore } from '@/app/stores/documentStore';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { viewStore, MARKUP_TOOLS, type AnnotTool } from '@/app/stores/viewStore';
  import { annotationActions, hexToRgb } from '@/app/annotations/annotationActions';
  import { protectActions } from '@/app/protect/protectActions';
  import { printCheck } from '@/engine/pdfium/scan';
  import { readLetters } from '@/engine/pdfium/text';
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { capturePdfAgentSelection } from '../ai/pdf-agent-entry';
  import PdfSelectionAiHost from '../ai/PdfSelectionAiHost.svelte';
  import ActionMenu from '@/web-svelte/ActionMenu.svelte';
  import { t } from '@/web-svelte/reactive';
  import { imagePlacements } from '@/engine/convert/extractImages';
  import { hitImage } from '@/app/view/image-selection';
  import { convertActions } from '@/app/convert/convertActions';

  const MARKUP_SUBTYPE: Record<string, 9 | 10 | 11 | 12> = {
    highlight: ANNOT.HIGHLIGHT,
    underline: ANNOT.UNDERLINE,
    strikeout: ANNOT.STRIKEOUT,
    squiggly: ANNOT.SQUIGGLY,
  };

  const documentState = documentStore;
  const view = viewStore;
  const annotation = annotationStore;

  /** Text selection by dragging; markup tools apply on release. */
  let { pageIndex, zoom }: { pageIndex: number; zoom: number } = $props();
  const displayedDocument = $derived(documentState.current.doc);
  const sourceGeneration = $derived(documentState.current.sourceGeneration);
  const revision = $derived(documentState.current.revision);
  const pageRevision = $derived(documentState.current.pageRevisions[pageIndex]);
  let gesture: {
    document: typeof displayedDocument;
    sourceGeneration: number;
    revision: number;
    pageRevision: number | undefined;
  } | null = null;
  const tool = $derived(view.current.tool);
  const selection = $derived(annotation.current.textSelection);
  const style = $derived(annotation.current.style);
  let anchor: number | null = null;
  let rects = $state.raw<DeviceRect[]>([]);
  const isMarkup = $derived((MARKUP_TOOLS as readonly string[]).includes(tool));

  const currentDocument = () => {
    const current = documentStore.getState();
    const captured = gesture;
    if (
      !captured ||
      !captured.document ||
      captured.document.isDisposed ||
      current.loading ||
      current.doc !== captured.document ||
      current.sourceGeneration !== captured.sourceGeneration ||
      current.revision !== captured.revision ||
      current.pageRevisions[pageIndex] !== captured.pageRevision
    )
      return null;
    return captured.document;
  };

  const local = (e: PointerEvent & { currentTarget: HTMLDivElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const indexAt = (e: PointerEvent & { currentTarget: HTMLDivElement }): number => {
    const doc = currentDocument();
    if (!doc) return -1;
    const { x, y } = local(e);
    const p = deviceToPage(doc, pageIndex, x, y, zoom);
    return charIndexAt(doc, pageIndex, p.x, p.y, 6 / zoom);
  };
  const apply = (start: number, count: number) => {
    const doc = currentDocument();
    if (!doc) return;
    rects = selectionRects(doc, pageIndex, start, count).map((r) =>
      rectToDevice(doc, pageIndex, r, zoom),
    );
    annotationStore.getState().setTextSelection({ pageIndex, start, count });
  };

  /** The Select tool picks the image under the pointer when there is no text there. */
  const pickImage = (e: MouseEvent & { currentTarget: HTMLDivElement }): boolean => {
    const doc = displayedDocument;
    if (tool !== 'select' || !doc || doc.isDisposed) return false;
    const r = e.currentTarget.getBoundingClientRect();
    const p = deviceToPage(doc, pageIndex, e.clientX - r.left, e.clientY - r.top, zoom);
    const hit = hitImage(imagePlacements(doc, pageIndex), p);
    annotationStore
      .getState()
      .setImageSelection(
        hit ? { pageIndex, objectIndex: hit.objectIndex, bounds: hit.bounds, revision } : null,
      );
    return hit !== null;
  };
  let imageMenu = $state<ActionMenu>();
  const onContextMenu = (e: MouseEvent & { currentTarget: HTMLDivElement }) => {
    if (!pickImage(e)) return;
    e.preventDefault();
    annotationStore.getState().setTextSelection(null);
    rects = [];
    imageMenu?.openAtPointer(e);
  };
  const imageSelection = $derived(annotation.current.imageSelection);
  const imageRect = $derived(
    imageSelection?.pageIndex === pageIndex &&
      imageSelection.revision === revision &&
      displayedDocument &&
      !displayedDocument.isDisposed
      ? rectToDevice(displayedDocument, pageIndex, imageSelection.bounds, zoom)
      : null,
  );

  const onPointerDown = (e: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (e.button !== 0) return;
    gesture = { document: displayedDocument, sourceGeneration, revision, pageRevision };
    if (!currentDocument()) return;
    const i = indexAt(e);
    if (i < 0 && pickImage(e)) {
      // an image is only chosen, never dragged
      gesture = null;
      anchor = null;
      rects = [];
      annotationStore.getState().setTextSelection(null);
      return;
    }
    annotationStore.getState().setImageSelection(null);
    // A press beside the text still starts a drag: the anchor becomes the
    // first character the pointer reaches.
    anchor = i;
    rects = [];
    annotationStore.getState().setTextSelection(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (i < 0) return;
    if (e.detail >= 2) {
      const doc = currentDocument();
      if (!doc) return;
      const [ws, wc] = wordAt(doc, pageIndex, i);
      apply(ws, wc);
      anchor = null;
    }
  };
  const onPointerMove = (e: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (anchor === null) return;
    const i = indexAt(e);
    if (i < 0) return;
    if (anchor < 0) anchor = i;
    const a = Math.min(anchor, i);
    const b = Math.max(anchor, i);
    apply(a, b - a + 1);
  };
  const onPointerUp = () => {
    anchor = null;
    const sel = annotationStore.getState().textSelection;
    const captured = currentDocument();
    gesture = null;
    if (!captured) {
      annotationStore.getState().setTextSelection(null);
      rects = [];
      return;
    }
    if (tool === 'select' && sel?.pageIndex === pageIndex && sel.count > 0)
      capturePdfAgentSelection(captured, sel);
    if (tool === 'redact-text' && sel && sel.pageIndex === pageIndex && sel.count > 0) {
      const quads = selectionRects(captured, pageIndex, sel.start, sel.count);
      annotationStore.getState().setTextSelection(null);
      rects = [];
      const letters = readLetters(captured, pageIndex, true);
      const own = letters.slice(sel.start, sel.start + sel.count);
      if (printCheck(captured, pageIndex, letters)(own))
        showToast(t('protect.redactScan'), 'error');
      else void protectActions.markText(pageIndex, quads);
      return;
    }
    if (isMarkup && sel && sel.pageIndex === pageIndex && sel.count > 0) {
      const quads = selectionRects(captured, pageIndex, sel.start, sel.count);
      const subtype = MARKUP_SUBTYPE[tool as AnnotTool]!;
      const color = hexToRgb(
        subtype === ANNOT.HIGHLIGHT ? style.highlightColor : style.strokeColor,
      );
      annotationStore.getState().setTextSelection(null);
      rects = [];
      void annotationActions.create(
        pageIndex,
        { subtype, quads, color, opacity: style.opacity },
        false,
      );
    }
  };

  const showRects = $derived(selection?.pageIndex === pageIndex ? rects : []);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="text-layer"
  data-testid={`text-layer-${pageIndex}`}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  oncontextmenu={onContextMenu}
  onpointercancel={() => {
    anchor = null;
    gesture = null;
    annotationStore.getState().setTextSelection(null);
    rects = [];
  }}
>
  {#if tool === 'select'}
    <PdfSelectionAiHost {pageIndex} rects={showRects} {zoom} />
  {/if}
  {#if imageRect && imageSelection}
    <div
      class="mark"
      data-testid={`image-selection-${pageIndex}`}
      style:left={`${imageRect.left}px`}
      style:top={`${imageRect.top}px`}
      style:width={`${imageRect.width}px`}
      style:height={`${imageRect.height}px`}
      style:outline="2px solid var(--pdf-selection-outline)"
      style:background="color-mix(in srgb, var(--pdf-selection-outline) 12%, transparent)"
    ></div>
  {/if}
  {#if tool === 'select'}
    <ActionMenu
      bind:this={imageMenu}
      entries={[
        {
          label: t('view.copyImage'),
          command: 'view-image-menu.copyImage',
          testId: 'image-copy',
          onSelect: () => {
            const image = annotationStore.getState().imageSelection;
            if (image) void convertActions.copyImage(image.pageIndex, image.objectIndex);
          },
        },
        {
          label: t('view.saveImageAs'),
          command: 'view-image-menu.saveImageAs',
          testId: 'image-save-as',
          onSelect: () => {
            const image = annotationStore.getState().imageSelection;
            if (image) void convertActions.saveImage(image.pageIndex, image.objectIndex);
          },
        },
      ]}
    />
  {/if}
  {#each showRects as r, i (i)}
    <div
      class="mark"
      style:left={`${r.left}px`}
      style:top={`${r.top}px`}
      style:width={`${r.width}px`}
      style:height={`${r.height}px`}
      style:background={tool === 'redact-text'
        ? 'var(--pdf-redaction-selection)'
        : isMarkup
          ? `${style.highlightColor}66`
          : 'var(--pdf-selection)'}
    ></div>
  {/each}
</div>

<style>
  .text-layer {
    position: absolute;
    inset: 0;
    cursor: text;
    -webkit-user-select: none;
    user-select: none;
  }

  .mark {
    pointer-events: none;
    position: absolute;
  }
</style>
