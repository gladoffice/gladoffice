<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Optimized SVG tab's options (docs/spec/svg-editor.md, Optimized SVG): loaded with
     import() only when that tab is chosen. -->
<script lang="ts">
  import {
    DEFAULT_OPTIMIZE_OPTIONS,
    OPTIMIZE_GROUPS,
    OPTIMIZE_PLUGINS,
    type OptimizeOptions,
  } from '../../io/svg-optimize-options'
  import { fillTemplate, type TranslationVars } from '../../i18n'
  import { loadOptimizeStrings, optimizeEnglish, type OptimizeStrings } from '../../i18n/optimize'
  import { getEditor } from '../../store/editor.svelte'
  import Icon from '../Icon.svelte'

  let {
    options,
    disabled = false,
    onChange,
  }: {
    options: OptimizeOptions
    disabled?: boolean
    onChange(next: OptimizeOptions): void
  } = $props()

  const editor = getEditor()
  /** the panel's own strings, in the editor's language once loaded (English until then) */
  let strings = $state<OptimizeStrings>(optimizeEnglish)
  $effect(() => {
    let live = true
    loadOptimizeStrings(editor.locale as Parameters<typeof loadOptimizeStrings>[0]).then(
      (loaded) => {
        if (live) strings = loaded
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  })
  const t = (key: string, vars?: TranslationVars) =>
    fillTemplate(strings[key as keyof OptimizeStrings] ?? key, vars)

  const set = <K extends keyof OptimizeOptions>(key: K, value: OptimizeOptions[K]) =>
    onChange({ ...options, [key]: value })
  const setPlugin = (id: string, on: boolean) =>
    onChange({ ...options, plugins: { ...options.plugins, [id]: on } })
  /** a whole number from 0 to 8, else the value it had */
  const digits = (value: string, fallback: number) => {
    const n = Number(value)
    return Number.isInteger(n) ? Math.min(8, Math.max(0, n)) : fallback
  }
</script>

{#snippet info(label: string, hint: string)}
  <span
    class="optimize-info"
    role="img"
    aria-label={t('export.optimize.info', { option: label })}
    title={hint}><Icon name="info" /></span
  >
{/snippet}

<div class="optimize-options">
  <p class="export-dialog-reason">{t('export.optimize.notice')}</p>

  <label class="optimize-number">
    <span>{t('export.optimize.precision')}</span>
    {@render info(t('export.optimize.precision'), t('export.optimize.precisionHint'))}
    <input
      type="number"
      min="0"
      max="8"
      step="1"
      value={options.floatPrecision}
      {disabled}
      onchange={(event) =>
        set('floatPrecision', digits(event.currentTarget.value, options.floatPrecision))}
    />
  </label>

  {#each ['multipass', 'pretty'] as const as flag (flag)}
    <label class="optimize-check">
      <input
        type="checkbox"
        checked={options[flag]}
        {disabled}
        onchange={(event) => set(flag, event.currentTarget.checked)}
      />
      <span>{t(`export.optimize.${flag}`)}</span>
      {@render info(t(`export.optimize.${flag}`), t(`export.optimize.${flag}Hint`))}
    </label>
  {/each}
  {#if options.pretty}
    <label class="optimize-number">
      <span>{t('export.optimize.indent')}</span>
      <input
        type="number"
        min="0"
        max="8"
        step="1"
        value={options.indent}
        {disabled}
        onchange={(event) => set('indent', digits(event.currentTarget.value, options.indent))}
      />
    </label>
  {/if}

  <details class="optimize-advanced">
    <summary>{t('export.optimize.advanced')}</summary>
    <label class="optimize-number">
      <span>{t('export.optimize.transformPrecision')}</span>
      {@render info(
        t('export.optimize.transformPrecision'),
        t('export.optimize.transformPrecisionHint'),
      )}
      <input
        type="number"
        min="0"
        max="8"
        step="1"
        value={options.transformPrecision}
        {disabled}
        onchange={(event) =>
          set('transformPrecision', digits(event.currentTarget.value, options.transformPrecision))}
      />
    </label>
    {#each OPTIMIZE_GROUPS as group (group)}
      <fieldset>
        <legend>{t(`export.optimize.group.${group}`)}</legend>
        {#each OPTIMIZE_PLUGINS.filter((each) => each.group === group) as plugin (plugin.id)}
          {@const label = t(`export.optimize.plugin.${plugin.id}`)}
          <label class="optimize-check" data-plugin={plugin.id}>
            <input
              type="checkbox"
              checked={options.plugins[plugin.id]}
              {disabled}
              onchange={(event) => setPlugin(plugin.id, event.currentTarget.checked)}
            />
            <span>{label}</span>
            {@render info(label, t(`export.optimize.plugin.${plugin.id}Hint`))}
          </label>
        {/each}
      </fieldset>
    {/each}
  </details>

  <button
    type="button"
    class="optimize-reset"
    {disabled}
    onclick={() =>
      onChange({ ...DEFAULT_OPTIMIZE_OPTIONS, plugins: { ...DEFAULT_OPTIMIZE_OPTIONS.plugins } })}
    >{t('export.optimize.reset')}</button
  >
</div>

<style>
  .optimize-options {
    display: grid;
    gap: var(--space-3);
    color: var(--text);
    font-size: var(--text-sm);
  }
  .optimize-check,
  .optimize-number {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 24px;
    cursor: pointer;
  }
  .optimize-check input {
    width: 14px;
    height: 14px;
    margin: 0;
    accent-color: var(--svg-accent);
    cursor: pointer;
  }
  .optimize-number input {
    width: 56px;
    height: var(--control-height);
    margin-inline-start: auto;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    color: var(--text);
    background: var(--hover);
    font: inherit;
  }
  .optimize-info {
    display: inline-flex;
    width: 13px;
    height: 13px;
    color: var(--text-tertiary);
    cursor: help;
  }
  .optimize-advanced summary {
    color: var(--text-secondary);
    font-weight: 500;
    cursor: pointer;
  }
  .optimize-advanced[open] {
    display: grid;
    gap: var(--space-3);
  }
  fieldset {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    margin-bottom: var(--space-1);
    padding: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: 600;
  }
  .optimize-reset {
    justify-self: start;
    min-height: var(--control-height);
    padding: 0 var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    color: var(--text);
    background: var(--surface);
    font: inherit;
    cursor: pointer;
  }
  .optimize-reset:hover:not(:disabled) {
    background: var(--hover);
  }
</style>
