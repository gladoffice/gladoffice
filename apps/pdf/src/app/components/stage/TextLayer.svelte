<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { watch } from '@/web-svelte/reactive';
  import { charIndexAt, selectionRects, wordAt } from '@/engine/pdfium/textsel';
  import { deviceToPage, rectToDevice, type DeviceRect } from '@/engine/pdfium/coords';
  import { ANNOT } from '@/engine/pdfium/annots';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useAnnotationStore } from '@/app/stores/annotationStore';
  import { useViewStore, MARKUP_TOOLS, type AnnotTool } from '@/app/stores/viewStore';
  import { annotationActions, hexToRgb } from '@/app/annotations/annotationActions';
  import { protectActions } from '@/app/protect/protectActions';
  import { capturePdfAgentSelection } from '../ai/pdf-agent-entry';
  import PdfSelectionAiHost from '../ai/PdfSelectionAiHost.svelte';

  const MARKUP_SUBTYPE: Record<string, 9 | 10 | 11 | 12> = {
    highlight: ANNOT.HIGHLIGHT,
    underline: ANNOT.UNDERLINE,
    strikeout: ANNOT.STRIKEOUT,
    squiggly: ANNOT.SQUIGGLY,
  };

  const documentState = watch(useDocumentStore);
  const view = watch(useViewStore);
  const annotation = watch(useAnnotationStore);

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
    const current = useDocumentStore.getState();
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
    useAnnotationStore.getState().setTextSelection({ pageIndex, start, count });
  };

  const onPointerDown = (e: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (e.button !== 0) return;
    gesture = { document: displayedDocument, sourceGeneration, revision, pageRevision };
    if (!currentDocument()) return;
    const i = indexAt(e);
    // A press beside the text still starts a drag: the anchor becomes the
    // first character the pointer reaches.
    anchor = i;
    rects = [];
    useAnnotationStore.getState().setTextSelection(null);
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
    const sel = useAnnotationStore.getState().textSelection;
    const captured = currentDocument();
    gesture = null;
    if (!captured) {
      useAnnotationStore.getState().setTextSelection(null);
      rects = [];
      return;
    }
    if (tool === 'select' && sel?.pageIndex === pageIndex && sel.count > 0)
      capturePdfAgentSelection(captured, sel);
    if (tool === 'redact-text' && sel && sel.pageIndex === pageIndex && sel.count > 0) {
      const quads = selectionRects(captured, pageIndex, sel.start, sel.count);
      useAnnotationStore.getState().setTextSelection(null);
      rects = [];
      void protectActions.markText(pageIndex, quads);
      return;
    }
    if (isMarkup && sel && sel.pageIndex === pageIndex && sel.count > 0) {
      const quads = selectionRects(captured, pageIndex, sel.start, sel.count);
      const subtype = MARKUP_SUBTYPE[tool as AnnotTool]!;
      const color = hexToRgb(
        subtype === ANNOT.HIGHLIGHT ? style.highlightColor : style.strokeColor,
      );
      useAnnotationStore.getState().setTextSelection(null);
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
  class="absolute inset-0 cursor-text select-none"
  data-testid={`text-layer-${pageIndex}`}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={() => {
    anchor = null;
    gesture = null;
    useAnnotationStore.getState().setTextSelection(null);
    rects = [];
  }}
>
  {#if tool === 'select'}
    <PdfSelectionAiHost {pageIndex} rects={showRects} {zoom} />
  {/if}
  {#each showRects as r, i (i)}
    <div
      class="pointer-events-none absolute"
      style:left={`${r.left}px`}
      style:top={`${r.top}px`}
      style:width={`${r.width}px`}
      style:height={`${r.height}px`}
      style:background={tool === 'redact-text'
        ? 'rgba(220, 38, 38, 0.35)'
        : isMarkup
          ? `${style.highlightColor}66`
          : 'rgba(37, 99, 235, 0.3)'}
    ></div>
  {/each}
</div>
