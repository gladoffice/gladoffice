<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Languages, SpellCheck } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { reviewPrompt, reviewSlide, type ReviewMode } from '../../slides/review'
  import { TRANSLATE_LANGUAGES } from '@gladoffice/i18n/translate-languages'
  import { getEditorConfig } from '../config'
  import { copiesPrompt } from '@gladoffice/platform/ai-mode'
  import { toastWithUndo } from '../actions'
  import { toast } from '../overlays.svelte'
  import { ui } from '../uiState.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { locale } from '../../i18n/locale.svelte'
  import Popover from '../ui/Popover.svelte'
  import { loadAiMark } from '@gladoffice/ui/ai-mark-load'

  /**
   * Check spelling and Translate slide (docs/spec/editors.md): the user's own AI provider
   * on the current slide's text. `.gladoffice-ai` keeps it hidden until a provider is set.
   * With copy prompt the dock copies a prompt for the user's own AI tool instead
   * (docs/spec/ai-copy-prompt.md, 5).
   */
  const config = getEditorConfig()
  const ask = config.askAi
  let busy = $state(false)

  const run = async (mode: ReviewMode) => {
    if (!ask || busy || editor.masterView) return
    if (copiesPrompt()) return config.askAgent?.(reviewPrompt(mode))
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
      toastWithUndo(
        spelling
          ? t('Spelling checked. Paragraphs changed: {count}.', { count: result.changed })
          : t('Slide translated. Paragraphs changed: {count}.', { count: result.changed }),
        10_000,
      )
    } finally {
      busy = false
    }
  }
  const ITEM = 'item'
</script>

{#if ask}
  <!-- .gladoffice-ai-direct: it calls the provider itself, so a local agent hides it too
       (copy prompt keeps it: the dock copies a prompt instead) -->
  <span class="gladoffice-ai gladoffice-ai-direct">
    <Popover width={220}>
      {#snippet trigger(open)}
        <button
          type="button"
          data-slide-review
          data-command="toolbar.review.AI review"
          disabled={busy}
          title={t('Check spelling or translate this slide with your AI provider')}
          aria-label={t('Spelling and translation (AI)')}
          class="artboard-tool-btn {open ? 'open' : ''}"
        >
          <Icon icon={SpellCheck} size={14} />
          {busy ? t('Working…') : t('AI review')}{#await loadAiMark()}<span
              style="display:inline-block;width:14px"
              aria-hidden="true"
            ></span>{:then { default: AiMark }}<AiMark
              lang={locale.current}
            />{:catch}<!-- no mark -->{/await}
        </button>
      {/snippet}
      {#snippet children(close)}
        <div class="menu">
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
          <div class="translate-head">
            <Icon icon={Languages} size={13} />
            {t('Translate slide')}
          </div>
          <div class="languages">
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
          <button
            type="button"
            class="{ITEM} whole"
            data-translate-document
            disabled={!!editor.masterView}
            onclick={() => {
              close()
              ui.dialog = 'translate'
            }}
          >
            <Icon icon={Languages} size={14} />
            {t('Translate document…')}
          </button>
        </div>
      {/snippet}
    </Popover>
  </span>
{/if}

<style>
  .gladoffice-ai {
    display: contents;
  }

  .open {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .menu {
    display: flex;
    flex-direction: column;
    padding: 0.25rem;
    color: var(--color-ink-700);
  }

  .translate-head {
    margin-top: 0.25rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-top: 0.5rem;
    padding-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .languages {
    max-height: 16rem;
    overflow-y: auto;
  }

  .whole {
    border-top: 1px solid var(--color-ink-100);
  }

  .item {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.375rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    text-align: start;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  @media (hover: hover) {
    .item:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
