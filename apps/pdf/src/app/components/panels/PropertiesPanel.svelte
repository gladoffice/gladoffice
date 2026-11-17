<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronUp } from 'lucide';
  import { editorStore } from '@/app/editor/editorSession';
  import { SetImageTransformCommand } from '@/engine/text/commands/SetImageTransformCommand';
  import type { ImageObjectSnapshot, TextRunSnapshot } from '@/engine/text/types';
  import { annotationStore } from '@/app/stores/annotationStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { formStore } from '@/app/forms/formActions';
  import { t, watch } from '@/web-svelte/reactive';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import AnnotationProperties from './AnnotationProperties.svelte';
  import FieldProperties from './FieldProperties.svelte';

  const editor = watch(editorStore);
  const selection = watch({
    getState: () => editorStore.selection.value,
    subscribe: (listener) => editorStore.selection.subscribe(listener),
  });
  const view = watch(viewStore);
  const annotation = watch(annotationStore);
  const form = watch(formStore);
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
  <div class="prop">
    <span class="key">{label}</span>
    <span class="value">{value}</span>
  </div>
{/snippet}

<!-- Contextual properties of the current editor selection (right-hand panel). -->
<div
  class="properties"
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
  <div class="header">
    <span>{t('panels.properties')}</span>
    <button
      bind:this={toggle}
      type="button"
      class="toggle"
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
    class={['content', mode === 'editor' && 'padded', collapsed && 'collapsed']}
  >
    {#if mode === 'field'}<FieldProperties />
    {:else if mode === 'annotation'}<AnnotationProperties />
    {:else}
      {#if total === 0}<p class="nothing">{t('edit.properties.nothing')}</p>{/if}
      {#if total > 1}<p class="many">
          {t('edit.properties.many', { count: total })}
        </p>{/if}
      {#if selected.runs.length === 1 && selected.images.length === 0}
        {@const { run, pageIndex } = selected.runs[0]!}
        <div>
          {@render row(t('edit.properties.type'), t('edit.properties.text'))}
          {@render row(t('edit.properties.page'), pageIndex + 1)}
          <div class="prop">
            <span class="key">{t('edit.properties.font')}</span>
            <span class="value"><span class="font-name">{run.fontId.split(':').pop()}</span></span>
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
            <div class="prop">
              <span class="key"
                >{k === 'x' ? 'X' : k === 'y' ? 'Y' : t(`edit.properties.${k}`)}</span
              >
              <span class="value">
                {#key image.bounds[key]}
                  <input
                    type="number"
                    step="0.5"
                    data-testid={`prop-${k}`}
                    data-command={`properties-panel.image-geometry.${k}`}
                    class="number-input"
                    defaultValue={Math.round(image.bounds[key] * 100) / 100}
                    onblur={(event) => {
                      const field = event.currentTarget;
                      const n = field.value.trim() === '' ? NaN : Number(field.value);
                      const size = key === 'width' || key === 'height';
                      // empty, non-numeric or a non-positive size: show the value again
                      if (!Number.isFinite(n) || (size && n <= 0)) {
                        field.value = String(Math.round(image.bounds[key] * 100) / 100);
                        return;
                      }
                      if (Math.abs(n - image.bounds[key]) > 1e-3)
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

<style>
  .prop {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding-block: 0.125rem;
    font-size: 12px;
  }

  .key {
    color: var(--text-muted);
  }

  .value {
    text-align: right;
    color: var(--text);
  }

  .properties {
    display: flex;
    max-height: 40%;
    min-height: 0;
    width: 100%;
    flex-shrink: 0;
    flex-direction: column;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--bg-hover-subtle);
  }

  @media (width >= 40rem) {
    .properties {
      max-height: none;
      width: 240px;
      border-top-width: 0;
      height: 100%;
      border-left-style: solid;
      border-left-width: 1px;
    }
  }

  .header {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .toggle {
    display: flex;
    min-height: 2rem;
    min-width: 2rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
  }

  .toggle:focus-visible {
    outline-style: solid;
    outline-width: 2px;
    outline-offset: -2px;
  }

  @media (width >= 40rem) {
    .toggle {
      display: none;
    }
  }

  @media (hover: hover) {
    .toggle:hover {
      background-color: var(--border);
    }
  }

  .content {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
  }

  .padded {
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
  }

  .collapsed {
    display: none;
  }

  @media (width >= 40rem) {
    .collapsed {
      display: block;
    }
  }

  .nothing {
    font-size: 12px;
    color: var(--text-muted);
  }

  .many {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .font-name {
    word-break: break-all;
  }

  .number-input {
    height: 1.5rem;
    width: 76px;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    padding-inline: 0.25rem;
    text-align: right;
    font-size: 12px;
  }
</style>
