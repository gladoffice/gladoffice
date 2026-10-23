<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronUp } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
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
</script>

<section
  data-notes-pane
  class="relative flex shrink-0 flex-col border-t border-ink-100 bg-surface"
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
  <div class="flex h-7 shrink-0 items-center justify-between px-3">
    <span class="text-[11px] font-semibold text-ink-400">{t('Speaker notes')}</span>
    <button
      type="button"
      aria-expanded={open}
      title={open ? t('Hide notes') : t('Show notes')}
      aria-label={open ? t('Hide notes') : t('Show notes')}
      onclick={() => (open = !open)}
      class="flex h-6 w-6 items-center justify-center rounded text-ink-400 hover:bg-ink-50 hover:text-ink-700"
    >
      <Icon icon={open ? ChevronDown : ChevronUp} size={14} />
    </button>
  </div>
  {#if open}
    <textarea
      data-speaker-notes
      aria-label={t('Speaker notes')}
      placeholder={t('Click to add speaker notes')}
      value={editor.page.notes ?? ''}
      onfocus={() => editor.beginGesture()}
      onblur={() => editor.endGesture()}
      oninput={(e) => editor.setPageNotes(e.currentTarget.value)}
      class="artboard-scroll min-h-0 flex-1 resize-none bg-transparent px-3 pb-2 text-sm leading-relaxed text-ink-800 outline-none placeholder:text-ink-300"
    ></textarea>
  {/if}
</section>
