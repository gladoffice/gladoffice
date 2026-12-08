<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { CatalogueRow, ParamSpec } from '../../../animation/catalogue'
  import { EFFECTS } from '../../../animation/effects/index'
  import { staggerDefault } from '../../../animation/effects/text-stagger'
  import type { EffectContext, ParamValue } from '../../../animation/registry'
  import { t } from '../../../i18n'
  import Segmented from '../../ui/Segmented.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  /**
   * An effect's own parameters (docs/spec/editors.md, Animate panel): each with its control,
   * showing the element's value, else the registry default (a page transition's: `defaults`;
   * a text effect's stagger: its split's, docs/spec/motion.md, 9.35).
   * A value equal to the default is removed (`onChange(key, undefined)`); every commit is
   * one undo step.
   */
  let {
    row,
    params,
    defaults: given,
    split,
    command,
    onChange,
  }: {
    row: CatalogueRow
    params: Record<string, ParamValue> | undefined
    defaults?: Record<string, ParamValue>
    /** the step's split (ElementAnimation.split) */
    split?: EffectContext['split']
    /**
     * the start of its controls' command ids, as `data-command` (`<command>.param.<key>`, a
     * choice's options `<command>.param.<key>.<value>`)
     */
    command?: string
    onChange: (key: string, value: ParamValue | undefined) => void
  } = $props()

  const defaults = $derived.by(() => {
    const own = given ?? EFFECTS[row.id]?.params ?? {}
    const stagger = staggerDefault(row.id, split)
    return stagger === undefined ? own : { ...own, stagger }
  })
  const valueOf = (p: ParamSpec): ParamValue | undefined => params?.[p.key] ?? defaults[p.key]
  const commit = (p: ParamSpec, v: ParamValue) =>
    onChange(p.key, v === defaults[p.key] ? undefined : v)

  /** a range's shown number: the value times its scale, without float noise */
  const shown = (p: Extract<ParamSpec, { control: 'range' }>, v: number) =>
    Math.round(v * (p.scale ?? 1) * 1000) / 1000
  /** the value being dragged, shown before it is committed */
  let dragging = $state<{ key: string; value: number } | null>(null)
  const HEX = /^#[0-9a-f]{6}$/i
  const idOf = (p: ParamSpec) => command && `${command}.param.${p.key}`
</script>

<div class="motion-params" data-motion-params={row.id}>
  {#each row.params ?? [] as p (p.key)}
    {@const v = valueOf(p)}
    {#if p.control === 'range'}
      {@const n = dragging?.key === p.key ? dragging.value : Number(v)}
      <label class="stacked" data-param={p.key}>
        <span class="param-head">
          <span>{t(p.label)}</span>
          <span class="param-value">{shown(p, n)}{p.unit ? ` ${p.unit}` : ''}</span>
        </span>
        <input
          type="range"
          aria-label={t(p.label)}
          data-command={idOf(p)}
          class="range artboard-range"
          min={p.min}
          max={p.max}
          step={p.step}
          value={n}
          oninput={(e) => (dragging = { key: p.key, value: Number(e.currentTarget.value) })}
          onchange={(e) => {
            dragging = null
            commit(p, Number(e.currentTarget.value))
          }}
        />
      </label>
    {:else if p.control === 'choice'}
      <!-- a group named as the parameter: its options' path in command search -->
      <div class="param" data-param={p.key} role="group" aria-label={t(p.label)}>
        <span class="param-label">{t(p.label)}</span>
        {#if p.options.length <= 3}
          <Segmented
            value={String(v)}
            onChange={(o) => commit(p, o)}
            picker
            options={p.options.map((o) => ({
              value: o.value,
              label: t(o.label),
              command: idOf(p) && `${idOf(p)}.${o.value}`,
            }))}
          />
        {:else}
          <Select
            aria-label={t(p.label)}
            data-command={idOf(p)}
            value={String(v)}
            options={p.options.map((o) => ({ value: o.value, label: t(o.label) }))}
            onchange={(e) => commit(p, e.currentTarget.value)}
          />
        {/if}
      </div>
    {:else if p.control === 'toggle'}
      <label class="inline-param" data-param={p.key}>
        <span>{t(p.label)}</span>
        <input
          type="checkbox"
          data-command={idOf(p)}
          class="check"
          checked={v === true}
          onchange={(e) => commit(p, e.currentTarget.checked)}
        />
      </label>
    {:else if p.control === 'color'}
      <label class="inline-param" data-param={p.key}>
        <span>{t(p.label)}</span>
        <input
          type="color"
          data-command={idOf(p)}
          class="colour"
          value={typeof v === 'string' && HEX.test(v) ? v : '#000000'}
          onchange={(e) => commit(p, e.currentTarget.value)}
        />
      </label>
    {:else}
      <label class="stacked" data-param={p.key}>
        <span class="param-label">{t(p.label)}</span>
        <input
          type="text"
          data-command={idOf(p)}
          class="select"
          placeholder={p.placeholder}
          maxlength={p.max}
          value={String(v ?? '')}
          onchange={(e) => commit(p, e.currentTarget.value.trim())}
        />
      </label>
    {/if}
  {/each}
</div>

<style>
  .motion-params > :global(:not(:last-child)) {
    margin-block-end: 0.5rem;
  }

  .stacked {
    display: block;
  }

  .stacked > :global(:not(:last-child)) {
    margin-block-end: 0.25rem;
  }

  .param-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--color-ink-600);
  }

  .param-value {
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  .range {
    width: 100%;
  }

  .param > :global(:not(:last-child)) {
    margin-block-end: 0.25rem;
  }

  .param-label {
    display: block;
    color: var(--color-ink-600);
  }

  .param :global(.gladoffice-select) {
    width: 100%;
  }

  .select {
    height: 1.75rem;
    width: 100%;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.375rem;
    color: var(--color-ink-700);
  }

  .inline-param {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--color-ink-600);
  }

  .check {
    accent-color: var(--color-brand-600);
  }

  .colour {
    height: 1.5rem;
    width: 2.5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
  }
</style>
