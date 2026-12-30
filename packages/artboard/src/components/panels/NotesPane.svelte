<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronUp } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import { NOTES } from './paneSize'
  import Splitter from './Splitter.svelte'

  /**
   * Speaker notes of the current slide, under the canvas (decks). Typing is one undo
   * step per visit to the field; the pane collapses to its header and is resized by the
   * splitter on its top edge (its height is kept per document kind).
   */
  let { kind }: { kind: string } = $props()
  let open = $state(true)
  const segments = $derived.by(() => {
    const all = editor.page.timeline?.segments ?? []
    return all.length > 1 ? all : []
  })
</script>

<section
  data-notes-pane
  class="notes-pane"
  style:height={open ? `${ui.notesShown}px` : undefined}
  bind:clientHeight={ui.notesMeasured}
  aria-label={t('Speaker notes')}
>
  {#if open}
    <!-- the notes keep their own scroll -->
    <Splitter
      pane={NOTES}
      {kind}
      axis="y"
      label={t('Resize speaker notes')}
      bind:value={ui.notesHeight}
      max={ui.notesRoom}
      data-notes-resize
    />
  {/if}
  <div class="header">
    <span class="title">{t('Speaker notes')}</span>
    <button
      type="button"
      aria-expanded={open}
      data-command="notes.toggle"
      title={open ? t('Hide notes') : t('Show notes')}
      aria-label={open ? t('Hide notes') : t('Show notes')}
      onclick={() => (open = !open)}
      class="close"
    >
      <Icon icon={open ? ChevronDown : ChevronUp} size={14} />
    </button>
  </div>
  {#if open}
    <div class="artboard-scroll fields">
      <textarea
        data-speaker-notes
        aria-label={t('Speaker notes')}
        placeholder={t('Click to add speaker notes')}
        value={editor.page.notes ?? ''}
        onblur={() => editor.stopNotes()}
        oninput={(e) => editor.typeNotes(e.currentTarget.value)}
        class="artboard-scroll notes"></textarea>
      {#each segments as s, i (i)}
        <!-- a segment's notes (docs/spec/editors/design-animation.md, Animated presentations) -->
        <label class="segment">
          <span class="segment-start">{(s.start / 1000).toFixed(1)}s</span>
          <textarea
            rows="2"
            data-segment-notes
            aria-label={t('Notes from {time}', { time: `${(s.start / 1000).toFixed(1)}s` })}
            value={s.notes ?? ''}
            onblur={() => editor.stopNotes()}
            oninput={(e) => editor.typeNotes(e.currentTarget.value, i)}
            class="artboard-scroll notes"></textarea>
        </label>
      {/each}
    </div>
  {/if}
</section>

<style>
  .notes-pane {
    position: relative;
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
  }

  .header {
    display: flex;
    height: 1.75rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    padding-inline: 0.75rem;
  }

  .title {
    font-size: 11px;
    font-weight: 600;
    color: var(--color-ink-400);
  }

  .close {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .close:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-50);
    }
  }

  .fields {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    overflow: auto;
  }

  .segment {
    display: flex;
    flex-shrink: 0;
    border-top: 1px solid var(--color-ink-100);
    padding-inline-start: 0.75rem;
  }

  .segment-start {
    width: 2.5rem;
    padding-top: 0.25rem;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: var(--color-ink-400);
  }

  .notes {
    min-height: 2.5rem;
    flex: 1;
    resize: none;
    background-color: transparent;
    padding-inline: 0.75rem;
    padding-bottom: 0.5rem;
    font-size: 0.875rem;
    line-height: 1.625;
    color: var(--color-ink-800);
    outline-style: none;
  }

  .notes::placeholder {
    color: var(--color-ink-300);
  }
</style>
