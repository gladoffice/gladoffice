<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronUp } from 'lucide';
  import { editorStore } from '@/app/editor/editorSession';
  import { SetImageTransformCommand } from '@/engine/text/commands/SetImageTransformCommand';
  import type { ImageObjectSnapshot, TextRunSnapshot } from '@/engine/text/types';
  import { useAnnotationStore } from '@/app/stores/annotationStore';
  import { useViewStore } from '@/app/stores/viewStore';
  import { useFormStore } from '@/app/forms/formActions';
  import { t, watch } from '@/web-svelte/reactive';
  import Icon from '@/web-svelte/Icon.svelte';
  import AnnotationProperties from './AnnotationProperties.svelte';
  import FieldProperties from './FieldProperties.svelte';

  const editor = watch(editorStore);
  const selection = watch({
    getState: () => editorStore.selection.value,
    subscribe: (listener) => editorStore.selection.subscribe(listener),
  });
  const view = watch(useViewStore);
  const annotation = watch(useAnnotationStore);
  const form = watch(useFormStore);
  const editing = $derived(view.current.tool === 'edit' || view.current.tool === 'addText');
  const mode = $derived(
    !editing && view.current.tab === 'forms' && form.current.selected
      ? 'field'
      : !editing && annotation.current.selected
        ? 'annotation'
        : 'editor',
  );
  let collapsed = $state(false);
  let toggle: HTMLButtonElement;
  const bodyId = $props.id();
  const selected = $derived.by(() => {
    const runs: { run: TextRunSnapshot; pageIndex: number }[] = [];
    const images: { image: ImageObjectSnapshot; pageIndex: number }[] = [];
    for (const page of editor.current.pages) {
      for (const run of page.runs)
        if (selection.current.runIds.includes(run.id))
          runs.push({ run, pageIndex: page.pageIndex });
      for (const image of page.images)
        if (selection.current.imageIds.includes(image.id))
          images.push({ image, pageIndex: page.pageIndex });
    }
    return { runs, images };
  });
  const total = $derived(selected.runs.length + selected.images.length);
  const fmt = (n: number) => String(Math.round(n * 100) / 100);
</script>

{#snippet row(label: string, value: string | number)}
  <div class="flex items-center justify-between gap-2 py-0.5 text-[12px]">
    <span class="text-slate-500">{label}</span>
    <span class="text-right text-slate-800">{value}</span>
  </div>
{/snippet}

<!-- Contextual properties of the current editor selection (right-hand panel). -->
<div
  class="flex min-h-0 max-h-[40%] w-full shrink-0 flex-col border-t border-slate-300 bg-slate-100 sm:h-full sm:max-h-none sm:w-[240px] sm:border-l sm:border-t-0"
  data-testid="properties-panel"
  {@attach (element) => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        event.isComposing ||
        collapsed ||
        window.innerWidth >= 640
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      collapsed = true;
      toggle.focus();
    };
    element.addEventListener('keydown', onKey);
    return () => element.removeEventListener('keydown', onKey);
  }}
>
  <div
    class="flex shrink-0 items-center justify-between border-b border-slate-200 px-3 py-1.5 text-[12px] font-medium text-slate-700"
  >
    <span>{t('panels.properties')}</span>
    <button
      bind:this={toggle}
      type="button"
      class="flex min-h-8 min-w-8 items-center justify-center rounded hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] sm:hidden"
      aria-label={t(collapsed ? 'panels.properties' : 'common.close')}
      aria-expanded={!collapsed}
      aria-controls={bodyId}
      data-testid="properties-toggle"
      onclick={() => (collapsed = !collapsed)}
      ><Icon icon={collapsed ? ChevronUp : ChevronDown} size={16} /></button
    >
  </div>
  <div
    id={bodyId}
    data-testid="properties-body"
    class={[
      'min-h-0 flex-1 overflow-y-auto',
      mode === 'editor' && 'px-3 py-2',
      collapsed && 'hidden sm:block',
    ]}
  >
    {#if mode === 'field'}<FieldProperties />
    {:else if mode === 'annotation'}<AnnotationProperties />
    {:else}
      {#if total === 0}<p class="text-[12px] text-slate-500">{t('edit.properties.nothing')}</p>{/if}
      {#if total > 1}<p class="text-[12px] text-slate-600">
          {t('edit.properties.many', { count: total })}
        </p>{/if}
      {#if selected.runs.length === 1 && selected.images.length === 0}
        {@const { run, pageIndex } = selected.runs[0]!}
        <div>
          {@render row(t('edit.properties.type'), t('edit.properties.text'))}
          {@render row(t('edit.properties.page'), pageIndex + 1)}
          <div class="flex items-center justify-between gap-2 py-0.5 text-[12px]">
            <span class="text-slate-500">{t('edit.properties.font')}</span>
            <span class="text-right text-slate-800"
              ><span class="break-all">{run.fontId.split(':').pop()}</span></span
            >
          </div>
          {@render row(t('edit.properties.size'), `${fmt(run.fontSize)} pt`)}
          {#if run.fontSubset}{@render row(t('edit.properties.subset'), t('common.yes'))}{/if}
          {@render row('X', fmt(run.bounds.x))}
          {@render row('Y', fmt(run.bounds.y))}
          {@render row(t('edit.properties.width'), fmt(run.bounds.width))}
          {@render row(t('edit.properties.height'), fmt(run.bounds.height))}
          {#if run.paragraphLineCount && run.paragraphLineCount > 1}
            {@render row(t('edit.properties.lines'), run.paragraphLineCount)}
          {:else if run.paragraphLineCount === 0}0{/if}
          {#if run.locked}{@render row(t('edit.properties.locked'), t('common.yes'))}{/if}
        </div>
      {/if}
      {#if selected.images.length === 1 && selected.runs.length === 0}
        {@const { image, pageIndex } = selected.images[0]!}
        <div>
          {@render row(t('edit.properties.type'), t('edit.properties.image'))}
          {@render row(t('edit.properties.page'), pageIndex + 1)}
          {#each ['x', 'y', 'width', 'height'] as k}
            {@const key = k as keyof typeof image.bounds}
            <div class="flex items-center justify-between gap-2 py-0.5 text-[12px]">
              <span class="text-slate-500"
                >{k === 'x' ? 'X' : k === 'y' ? 'Y' : t(`edit.properties.${k}`)}</span
              >
              <span class="text-right text-slate-800">
                {#key image.bounds[key]}
                  <input
                    type="number"
                    step="0.5"
                    data-testid={`prop-${k}`}
                    class="h-6 w-[76px] rounded border border-slate-300 bg-white px-1 text-right text-[12px]"
                    defaultValue={Math.round(image.bounds[key] * 100) / 100}
                    onblur={(event) => {
                      const n = Number(event.currentTarget.value);
                      if (Number.isFinite(n) && Math.abs(n - image.bounds[key]) > 1e-3)
                        editorStore.dispatch(
                          new SetImageTransformCommand({
                            pageIndex,
                            imageId: image.id,
                            nextBounds: { ...image.bounds, [key]: n },
                          }),
                        );
                    }}
                    onkeydown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                  />
                {/key}
              </span>
            </div>
          {/each}
        </div>
      {/if}
    {/if}
  </div>
</div>
