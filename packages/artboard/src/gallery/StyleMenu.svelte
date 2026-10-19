<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { locale, t } from '../i18n'
  import type { TemplateMeta } from '../types'
  import { styleChoices } from './styles'

  /**
   * The gallery's style menu: the styles of the templates in scope, most used first.
   * Picking one puts its name, in the reader's language, into the search box, where
   * the search lexicon finds the style in any language.
   */
  let {
    index,
    load,
    onPick,
  }: {
    /** the templates in scope */
    index: TemplateMeta[]
    /** style id → name in a language (TemplateLibrary.loadStyleNames) */
    load: (lang: string) => Promise<Record<string, string>>
    onPick: (name: string) => void
  } = $props()

  let open = $state(false)
  let names = $state.raw<Record<string, string> | null>(null)
  let failed = $state(false)

  // names load when the menu first opens, and again for a new UI language
  $effect(() => {
    if (!open) return
    const lang = locale.current
    let alive = true
    failed = false
    load(lang)
      .then((loaded) => {
        if (alive) names = loaded
      })
      .catch(() => {
        if (alive) failed = true
      })
    return () => {
      alive = false
    }
  })

  const choices = $derived(names ? styleChoices(index, names, locale.current) : [])
</script>

{#if index.some((meta) => meta.styles?.length)}
  <button
    type="button"
    aria-expanded={open}
    aria-controls="template-style-menu"
    onclick={() => (open = !open)}
    class="flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium {open
      ? 'border-brand-400 text-brand-700'
      : 'border-ink-200 text-ink-700'}"
  >
    {t('Styles')}
    <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2">
      <path d={open ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} stroke-linecap="round" />
    </svg>
  </button>
  {#if open}
    <div
      id="template-style-menu"
      role="group"
      aria-label={t('Styles')}
      class="flex max-h-56 w-full flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-ink-200 p-2"
    >
      {#if failed}
        <p class="px-1 text-xs text-ink-500" role="alert">{t('Could not load styles')}</p>
      {:else if !names}
        <p class="px-1 text-xs text-ink-400">{t('Loading styles…')}</p>
      {:else}
        {#each choices as { id, name, count } (id)}
          <button
            type="button"
            data-style={id}
            onclick={() => {
              onPick(name)
              open = false
            }}
            class="rounded-full bg-ink-100 px-3 py-1 text-xs font-medium text-ink-700 hover:bg-brand-50 hover:text-brand-700"
          >
            {name} <span class="text-ink-400">{count}</span>
          </button>
        {/each}
      {/if}
    </div>
  {/if}
{/if}
