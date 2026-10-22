<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { CatalogueRow, ParamSpec } from '../../../animation/catalogue'
  import { EFFECTS } from '../../../animation/effects/index'
  import type { ParamValue } from '../../../animation/registry'
  import { t } from '../../../i18n'
  import Segmented from '../../ui/Segmented.svelte'

  /**
   * An effect's own parameters (docs/spec/editors.md, Animate panel): each with its control,
   * showing the element's value, else the registry default (a page transition's: `defaults`).
   * A value equal to the default is removed (`onChange(key, undefined)`); every commit is
   * one undo step.
   */
  let {
    row,
    params,
    defaults: given,
    onChange,
  }: {
    row: CatalogueRow
    params: Record<string, ParamValue> | undefined
    defaults?: Record<string, ParamValue>
    onChange: (key: string, value: ParamValue | undefined) => void
  } = $props()

  const defaults = $derived(given ?? EFFECTS[row.id]?.params ?? {})
  const valueOf = (p: ParamSpec): ParamValue | undefined => params?.[p.key] ?? defaults[p.key]
  const commit = (p: ParamSpec, v: ParamValue) =>
    onChange(p.key, v === defaults[p.key] ? undefined : v)

  /** a range's shown number: the value times its scale, without float noise */
  const shown = (p: Extract<ParamSpec, { control: 'range' }>, v: number) =>
    Math.round(v * (p.scale ?? 1) * 1000) / 1000
  /** the value being dragged, shown before it is committed */
  let dragging = $state<{ key: string; value: number } | null>(null)
  const HEX = /^#[0-9a-f]{6}$/i
</script>

<div class="space-y-2" data-motion-params={row.id}>
  {#each row.params ?? [] as p (p.key)}
    {@const v = valueOf(p)}
    {#if p.control === 'range'}
      {@const n = dragging?.key === p.key ? dragging.value : Number(v)}
      <label class="block space-y-1" data-param={p.key}>
        <span class="flex items-center justify-between text-ink-600">
          <span>{t(p.label)}</span>
          <span class="tabular-nums text-ink-500">{shown(p, n)}{p.unit ? ` ${p.unit}` : ''}</span>
        </span>
        <input
          type="range"
          class="w-full accent-brand-600"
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
      <div class="space-y-1" data-param={p.key}>
        <span class="block text-ink-600">{t(p.label)}</span>
        {#if p.options.length <= 3}
          <Segmented
            value={String(v)}
            onChange={(o) => commit(p, o)}
            options={p.options.map((o) => ({ value: o.value, label: t(o.label) }))}
          />
        {:else}
          <select
            class="h-7 w-full rounded-md border border-ink-200 bg-surface px-1.5 text-ink-700"
            aria-label={t(p.label)}
            value={String(v)}
            onchange={(e) => commit(p, e.currentTarget.value)}
          >
            {#each p.options as o (o.value)}
              <option value={o.value}>{t(o.label)}</option>
            {/each}
          </select>
        {/if}
      </div>
    {:else if p.control === 'toggle'}
      <label class="flex items-center justify-between gap-2 text-ink-600" data-param={p.key}>
        <span>{t(p.label)}</span>
        <input
          type="checkbox"
          class="accent-brand-600"
          checked={v === true}
          onchange={(e) => commit(p, e.currentTarget.checked)}
        />
      </label>
    {:else if p.control === 'color'}
      <label class="flex items-center justify-between gap-2 text-ink-600" data-param={p.key}>
        <span>{t(p.label)}</span>
        <input
          type="color"
          class="h-6 w-10 rounded border border-ink-200 bg-surface"
          value={typeof v === 'string' && HEX.test(v) ? v : '#000000'}
          onchange={(e) => commit(p, e.currentTarget.value)}
        />
      </label>
    {:else}
      <label class="block space-y-1" data-param={p.key}>
        <span class="block text-ink-600">{t(p.label)}</span>
        <input
          type="text"
          class="h-7 w-full rounded-md border border-ink-200 bg-surface px-1.5 text-ink-700"
          placeholder={p.placeholder}
          value={String(v ?? '')}
          onchange={(e) => commit(p, e.currentTarget.value.trim())}
        />
      </label>
    {/if}
  {/each}
</div>
