<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import type { StandardPages } from '../../site/settings'

  let {
    value,
    onChange,
    compact = false,
  }: {
    value: StandardPages | undefined
    onChange: (value: StandardPages | undefined) => void
    compact?: boolean
  } = $props()

  function toggle(key: keyof StandardPages, checked: boolean) {
    const next = { ...value }
    if (checked) next[key] = true
    else delete next[key]
    onChange(next.article || next.lists ? next : undefined)
  }
</script>

<fieldset class="standard-pages" class:compact data-standard-pages={compact ? '' : undefined}>
  <legend>{t('Standard pages')}</legend>
  <!-- in the pages bar the toggles are commands, and command search names a control's place by
       its labelled role="group" (a fieldset's own group has no role attribute to read) -->
  <div role={compact ? 'group' : undefined} aria-label={compact ? t('Standard pages') : undefined}>
    <label class="artboard-toggle-row">
      <input
        type="checkbox"
        checked={!!value?.article}
        data-standard-article={compact ? '' : undefined}
        data-command={compact ? 'pages.standard.article' : undefined}
        onchange={(e) => toggle('article', e.currentTarget.checked)}
      />
      <span class="artboard-option-label">{t('Article & text pages')}</span>
    </label>
    <label class="artboard-toggle-row">
      <input
        type="checkbox"
        checked={!!value?.lists}
        data-standard-lists={compact ? '' : undefined}
        data-command={compact ? 'pages.standard.lists' : undefined}
        onchange={(e) => toggle('lists', e.currentTarget.checked)}
      />
      <span class="artboard-option-label">{t('List pages (blog, categories, tags)')}</span>
    </label>
  </div>
</fieldset>

<style>
  .standard-pages {
    min-inline-size: 0;
    margin: 0;
    padding: 0.25rem 0.5rem 0.5rem;
    border: 1px solid var(--color-ink-200);
    border-radius: var(--radius-md);
  }

  .compact {
    flex: none;
    align-self: center;
    max-inline-size: 15rem;
  }

  legend {
    padding-inline: 0.25rem;
    color: var(--color-ink-500);
    font-size: 0.75rem;
    font-weight: 500;
  }

  .standard-pages .artboard-toggle-row {
    justify-content: flex-start;
    gap: 0.375rem;
    min-block-size: 1.375rem;
  }

  input {
    flex: none;
    margin: 0;
    accent-color: var(--color-brand-600);
    cursor: pointer;
  }
</style>
