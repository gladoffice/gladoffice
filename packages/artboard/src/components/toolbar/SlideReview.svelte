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
  const ITEM = 'item'
</script>

{#if ask}
  <span class="gladoffice-ai">
    <Popover width={220}>
      {#snippet trigger(open)}
        <button
          type="button"
          data-slide-review
          disabled={busy}
          title={t('Check spelling or translate this slide with your AI provider')}
          aria-label={t('Spelling and translation (AI)')}
          class="trigger {open ? 'open' : ''}"
        >
          <Icon icon={SpellCheck} size={14} />
          {busy ? t('Working…') : t('AI review')}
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
        </div>
      {/snippet}
    </Popover>
  </span>
{/if}

<style>
  .gladoffice-ai {
    display: contents;
  }

  .trigger {
    display: flex;
    height: 2rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.625rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .trigger:hover {
      background-color: var(--color-ink-50);
    }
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

  .item {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.375rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    text-align: left;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  @media (hover: hover) {
    .item:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
