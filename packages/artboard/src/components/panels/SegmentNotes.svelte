<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'

  /**
   * The notes of each segment of a slide with a timeline, under the slide's own (NotesPane;
   * docs/spec/editors/design-animation.md, Animated presentations).
   */
  const segments = $derived(editor.page.timeline?.segments ?? [])
</script>

{#each segments as s, i (i)}
  <label>
    <span>{(s.start / 1000).toFixed(1)}s</span>
    <textarea
      rows="2"
      data-segment-notes
      aria-label={t('Notes from {time}', { time: `${(s.start / 1000).toFixed(1)}s` })}
      value={s.notes ?? ''}
      onblur={() => editor.stopNotes()}
      oninput={(e) => editor.typeNotes(e.currentTarget.value, i)}
      class="artboard-scroll"></textarea>
  </label>
{/each}

<style>
  label {
    display: flex;
    flex-shrink: 0;
    border-top: 1px solid var(--color-ink-100);
    padding-inline-start: 0.75rem;
  }

  span {
    width: 2.5rem;
    padding-top: 0.25rem;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: var(--color-ink-400);
  }

  textarea {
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
</style>
