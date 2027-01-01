<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  /**
   * What was typed in a run whose edit waits for a font. Kept outside the boxes, which come and
   * go as pages scroll; with its document, as another one may have the same run ids.
   */
  let typed = $state.raw<Record<string, { document: unknown; text: string }>>({});
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { t, watch } from '@/web-svelte/reactive';
  import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
  import type { TextRunSnapshot } from '@/engine/text/types';
  import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
  import { ReflowWrapCommand } from '@/engine/text/commands/ReflowWrapCommand';
  import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
  import { MoveTextRunCommand } from '@/engine/text/commands/MoveTextRunCommand';
  import { SetImageTransformCommand } from '@/engine/text/commands/SetImageTransformCommand';
  import { editorStore, ensurePageRead, withTextFonts } from '@/app/editor/editorSession';
  import { familyOf } from '@/engine/text/util/fontFamily';
  import { warmFamilyFont } from '@/engine/fonts/fallback';
  import { diffSpan } from '@/engine/text/commands/partialEdit';
  import { uiStore } from '@/app/stores/uiStore';
  import { viewStore } from '@/app/stores/viewStore';
  import TextRunOverlay from './TextRunOverlay.svelte';
  import ImageHandle from './ImageHandle.svelte';
  import AnnotationOutline from './AnnotationOutline.svelte';

  let {
    pageIndex,
    cssScale,
    paintedRevision,
  }: {
    pageIndex: number;
    /** CSS pixels per PDF point. */
    cssScale: number;
    /** Monotonic counter of the bitmap currently painted under the overlay. */
    paintedRevision: number;
  } = $props();
  const editor = watch(editorStore);
  const selected = watch({
    getState: () => editorStore.selection.value,
    subscribe: (update) => editorStore.selection.subscribe(update),
  });
  const highlight = watch({
    getState: () => editorStore.selection.highlight.get(),
    subscribe: (update) => editorStore.selection.highlight.subscribe(update),
  });
  const view = viewStore;
  const page = $derived(editor.current.pages[pageIndex]);
  const display = $derived(page?.display);
  const transform = $derived(display ? DisplayTransform.fromData(display) : null);
  const tool = $derived(view.current.tool);

  // A fresh attach after a save publishes empty pages; loaded pages are a no-op.
  $effect(() => {
    const index = pageIndex;
    void page;
    untrack(() => ensurePageRead(index));
  });

  /** The run as its box shows it: with the text typed in it, also while that waits for a font. */
  function shown(run: TextRunSnapshot): TextRunSnapshot {
    const own = typed[run.id];
    if (!own || own.document !== editorStore.document) return run;
    // the engine's glyph places are those of the text it has
    return { ...run, text: own.text, charStartsX: undefined, charEndsX: undefined };
  }

  function editRun(run: TextRunSnapshot, nextText: string): void {
    const current = () => editorStore.document?.page(pageIndex).findRun(run.id);
    const edit = (text: string) => {
      if ((current()?.text ?? text) === text) return true;
      const command = new EditTextCommand({ pageIndex, runId: run.id, nextText: text });
      editorStore.dispatch(command);
      if (command.refused())
        uiStore
          .getState()
          .showError(t('dialogs.error.title'), t('dialogs.error.fontCoverage'), true);
      return !command.refused();
    };
    // what takes the place of text goes in whole or not at all, or the text would be lost for a part
    const editWithout = (lacking: string[]) => {
      const rest = [...nextText].filter((ch) => !lacking.includes(ch)).join('');
      const { start, prevEnd } = diffSpan(current()?.text ?? '', rest);
      if (prevEnd > start) return false;
      return edit(rest);
    };
    const landing = withTextFonts(
      nextText,
      () => edit(nextText),
      run.text,
      familyOf(run.fontId),
      editWithout,
    );
    if (!landing) return;
    const own = { document: editorStore.document, text: nextText };
    typed = { ...typed, [run.id]: own };
    void landing.then(() => {
      if (typed[run.id] !== own) return;
      const { [run.id]: _, ...others } = typed;
      typed = others;
    });
  }

  function pageClick(e: MouseEvent & { currentTarget: HTMLDivElement }) {
    if (tool !== 'addText') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xd = (e.clientX - rect.left) / cssScale;
    const yd = page!.height - (e.clientY - rect.top) / cssScale;
    const p = transform!.invert(xd, yd);
    const cmd = new InsertTextCommand({ pageIndex, x: p.x, y: p.y, text: 'New text' });
    editorStore.dispatch(cmd);
    if (cmd.insertedRunId) editorStore.selection.selectOne(cmd.insertedRunId);
    viewStore.getState().setTool('edit');
  }
</script>

{#if page && transform && editor.current.hasDocument}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="edit-overlay"
    style:pointer-events={tool === 'addText' ? 'auto' : 'none'}
    style:cursor={tool === 'addText' ? 'text' : undefined}
    onclick={pageClick}
    data-testid={`edit-overlay-${pageIndex}`}
  >
    {#each page.annotations ?? [] as annotation (annotation.id)}
      <AnnotationOutline {annotation} pageHeight={page.height} {transform} scale={cssScale} />
    {/each}
    {#each page.images as image (image.id)}
      <ImageHandle
        {image}
        pageHeight={page.height}
        {transform}
        scale={cssScale}
        selected={selected.current.imageIds.includes(image.id)}
        onSelect={() => editorStore.selection.selectImage(image.id)}
        onTransformCommit={(nextBounds) =>
          editorStore.dispatch(
            new SetImageTransformCommand({ pageIndex, imageId: image.id, nextBounds }),
          )}
      />
    {/each}
    {#each page.runs as run (run.id)}
      <TextRunOverlay
        run={shown(run)}
        pageHeight={page.height}
        pageWidth={page.width}
        {transform}
        scale={cssScale}
        widthMode={editor.current.widthMode}
        pageRevision={paintedRevision}
        selected={selected.current.runIds.includes(run.id)}
        highlighted={highlight.current === run.id}
        onSelect={(shiftKey) => {
          // Edits that outgrow the run's subset complete from its real face.
          warmFamilyFont(familyOf(run.fontId), run.text);
          if (shiftKey) editorStore.selection.toggle(run.id);
          else editorStore.selection.selectOne(run.id);
        }}
        onEdit={(nextText) => editRun(run, nextText)}
        onMove={(dx, dy) =>
          editorStore.dispatch(new MoveTextRunCommand({ pageIndex, runId: run.id, dx, dy }))}
        onWrap={(maxWidthPt) =>
          withTextFonts(
            run.text,
            () =>
              editorStore.dispatch(new ReflowWrapCommand({ pageIndex, runId: run.id, maxWidthPt })),
            '',
            familyOf(run.fontId),
          )}
      />
    {/each}
  </div>
{/if}

<style>
  .edit-overlay {
    position: absolute;
    inset: 0;
  }
</style>
