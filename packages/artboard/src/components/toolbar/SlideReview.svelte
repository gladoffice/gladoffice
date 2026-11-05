<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Languages, SpellCheck } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { reviewSlide, TRANSLATE_LANGUAGES, type ReviewMode } from '../../slides/review'
  import { getEditorConfig } from '../config'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import Popover from '../ui/Popover.svelte'

  /**
   * Check spelling and Translate slide (docs/spec/editors.md): the user's own AI provider
   * on the current slide's text. `.gladoffice-ai` keeps it hidden until a provider is set.
   */
  const ask = getEditorConfig().askAi
  let busy = $state(false)

  const run = async (mode: ReviewMode) => {
    if (!ask || busy || editor.masterView) return
    busy = true
    try {
      const result = await reviewSlide(mode, ask)
      if (!result.ok) {
        toast(result.error)
        return
      }
      const spelling = mode.kind === 'spelling'
      if (!result.changed) {
        toast(spelling ? t('Spelling checked. Nothing to fix.') : t('Nothing to translate.'))
        return
      }
      toast(
        spelling
          ? t('Spelling checked. Paragraphs changed: {count}.', { count: result.changed })
          : t('Slide translated. Paragraphs changed: {count}.', { count: result.changed }),
        { action: { label: t('Undo'), onClick: () => editor.undo() }, duration: 10_000 },
      )
    } finally {
      busy = false
    }
  }
  const ITEM =
    'flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-xs hover:bg-ink-50 disabled:opacity-50'
</script>

{#if ask}
  <span class="gladoffice-ai contents">
    <Popover width={220}>
      {#snippet trigger(open)}
        <button
          type="button"
          data-slide-review
          disabled={busy}
          title={t('Check spelling or translate this slide with your AI provider')}
          aria-label={t('Spelling and translation (AI)')}
          class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 disabled:opacity-60 {open
            ? 'ring-2 ring-brand-300'
            : ''}"
        >
          <Icon icon={SpellCheck} size={14} />
          {busy ? t('Working…') : t('AI review')}
        </button>
      {/snippet}
      {#snippet children(close)}
        <div class="flex flex-col p-1 text-ink-700">
          <button
            type="button"
            class={ITEM}
            data-check-spelling
            disabled={busy}
            onclick={() => {
              close()
              void run({ kind: 'spelling' })
            }}
          >
            <Icon icon={SpellCheck} size={14} />
            {t('Check spelling')}
          </button>
          <div
            class="mt-1 flex items-center gap-2 border-t border-ink-100 px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400"
          >
            <Icon icon={Languages} size={13} />
            {t('Translate slide')}
          </div>
          <div class="max-h-64 overflow-y-auto">
            {#each TRANSLATE_LANGUAGES as language (language.lang)}
              <button
                type="button"
                class={ITEM}
                lang={language.lang}
                data-translate-slide={language.lang}
                disabled={busy}
                onclick={() => {
                  close()
                  void run({ kind: 'translate', lang: language.lang })
                }}>{language.name}</button
              >
            {/each}
          </div>
        </div>
      {/snippet}
    </Popover>
  </span>
{/if}
