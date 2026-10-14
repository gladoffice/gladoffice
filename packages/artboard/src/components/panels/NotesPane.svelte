<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronUp } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'

  /**
   * Speaker notes of the current slide, under the canvas (decks). Typing is one undo
   * step per visit to the field; the pane collapses to its header and can be resized.
   */
  let open = $state(true)
  let height = $state(112)

  const startResize = (event: PointerEvent) => {
    const startY = event.clientY
    const startHeight = height
    const target = event.currentTarget as HTMLElement
    target.setPointerCapture(event.pointerId)
    const move = (e: PointerEvent) => {
      height = Math.min(window.innerHeight * 0.5, Math.max(64, startHeight + startY - e.clientY))
    }
    const up = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
  }
</script>

<section
  class="relative flex shrink-0 flex-col border-t border-ink-100 bg-surface"
  style:height={open ? `${height}px` : undefined}
  aria-label={t('Speaker notes')}
>
  {#if open}
    <!-- drag to resize; the notes keep their own scroll -->
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={t('Resize speaker notes')}
      class="absolute inset-x-0 -top-1 h-2 cursor-row-resize"
      onpointerdown={startResize}
    ></div>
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
