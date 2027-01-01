<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Two units side by side, both to type in, and the same in the other units of the kind
     (docs/spec/tools.md, Units). -->
<script lang="ts">
  import { readNumber, writeNumber } from '@gladoffice/tools-core/calc'
  import {
    belowAbsoluteZero,
    convert,
    unitKinds,
    unitsOf,
    type UnitId,
    type UnitKind,
  } from '@gladoffice/tools-core/units'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { ArrowLeftRight } from 'lucide'
  import { currentLang } from '../../i18n/runtime.svelte'
  import { readQuery, writeQuery } from '../address'
  import CopyButton from '../CopyButton.svelte'
  import { kept, keptNumbers } from '../kept.svelte'
  import { keepPairs, readPairs } from './pairs'
  import { t, unitLabel } from './strings'

  const DIGITS = 12

  const start = readPairs(readQuery())
  let kind = $state(start.kind)
  const pairs = $state(start.pairs)
  /** the side typed in; the other one follows */
  const last = kept<{ side: 0 | 1 }>('units', { side: 0 })
  const number = keptNumbers('units', { typed: '1' })

  const lang = $derived(currentLang())
  const side = $derived(last.side)
  const typed = $derived(number.typed)
  const pair = $derived(pairs[kind])
  const value = $derived(readNumber(typed, lang))
  const problem = $derived(
    typed.trim() && !value
      ? t('notANumber')
      : value && belowAbsoluteZero(value, pair[side])
        ? t('tooCold')
        : '',
  )
  const others = $derived(unitsOf(kind).filter((id) => !pair.includes(id)))
  const options = $derived(
    unitsOf(kind).map((id) => ({
      value: id,
      label: unitLabel(id),
      ...(kind === 'data' && { group: dataGroup(id) }),
    })),
  )

  function dataGroup(id: UnitId): string {
    if (id.endsWith('bibyte')) return t('binary')
    return id.endsWith('bit') ? t('bits') : t('decimal')
  }

  /** the number in another unit, `grouped` where it is only read */
  function inUnit(id: UnitId, grouped: boolean): string {
    const result = value && convert(value, pair[side], id)
    return result ? writeNumber(result, lang, { digits: DIGITS, grouped }) : ''
  }

  const shownOn = (at: 0 | 1) => (at === side ? typed : inUnit(pair[at], false))

  function type(at: 0 | 1, text: string) {
    last.side = at
    number.typed = text
  }

  function keep() {
    keepPairs(kind, pairs)
    writeQuery({ from: pair[0], to: pair[1] })
  }

  function swap() {
    pairs[kind] = [pair[1], pair[0]]
    keep()
  }

  function choose(at: 0 | 1, id: UnitId) {
    // the other side's unit: they change places
    if (id === pair[1 - at]) swap()
    else {
      pairs[kind] = at === 0 ? [id, pair[1]] : [pair[0], id]
      keep()
    }
  }

  function show(next: UnitKind) {
    kind = next
    keep()
  }
</script>

{#snippet part(at: 0 | 1)}
  {@const name = at === 0 ? 'from' : 'to'}
  <div class="tool-field">
    <div class="label">
      {t(name)}<CopyButton
        text={value ? shownOn(at) : ''}
        label={t('copyNumber', { unit: unitLabel(pair[at]) })}
      />
    </div>
    <input
      class={shownOn(at).length > 13 ? 'long' : undefined}
      type="text"
      inputmode={kind === 'temperature' ? 'text' : 'decimal'}
      dir="ltr"
      autocomplete="off"
      spellcheck="false"
      aria-label="{t(name)}: {unitLabel(pair[at])}"
      aria-invalid={problem && at === side ? true : undefined}
      aria-describedby="units-problem"
      data-unit-side={name}
      bind:value={() => shownOn(at), (text) => type(at, text)}
    />
    <Select
      label={t(at === 0 ? 'unitFrom' : 'unitTo')}
      {options}
      bind:value={() => pair[at], (id) => id && choose(at, id)}
    />
  </div>
{/snippet}

<div class="tool-tabs" role="tablist" aria-label={t('kinds')} {@attach tabList}>
  {#each unitKinds as each (each)}
    <button
      type="button"
      role="tab"
      id="units-tab-{each}"
      aria-selected={kind === each}
      aria-controls="units-part"
      onclick={() => show(each)}>{t(each)}</button
    >
  {/each}
</div>
<div class="tool-stack" id="units-part" role="tabpanel" aria-labelledby="units-tab-{kind}">
  <div class="tool-panel">
    <div class="pair">
      {@render part(0)}
      <button
        type="button"
        class="tool-button quiet icon swap"
        aria-label={t('swap')}
        title={t('swap')}
        onclick={swap}><Icon icon={ArrowLeftRight} size={20} /></button
      >
      {@render part(1)}
    </div>
    <p class="tool-failure" id="units-problem" role="status">{problem}</p>
  </div>

  <section aria-labelledby="units-others">
    <h2 id="units-others">{t('otherUnits')}</h2>
    <dl>
      {#each others as id (id)}
        <div>
          <dt>{unitLabel(id)}</dt>
          <dd dir="ltr">{inUnit(id, true) || '–'}</dd>
        </div>
      {/each}
    </dl>
  </section>
</div>

<style>
  .pair {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    gap: var(--space-4);
    align-items: center;
  }
  .label {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  input {
    width: 100%;
    min-height: 56px;
    padding: 0 var(--space-4);
    font-size: 28px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  input.long {
    font-size: 20px;
  }
  :global([dir='rtl']) input {
    text-align: right;
  }
  #units-problem:not(:empty) {
    margin-top: var(--space-4);
  }
  /* columns, so that small to large reads down and not across */
  dl {
    columns: 280px 2;
    column-gap: var(--space-6);
    margin: var(--space-3) 0 0;
  }
  dl > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-3) 0;
    border-bottom: 1px solid var(--border);
    break-inside: avoid;
  }
  dt {
    color: var(--text-secondary);
  }
  dd {
    margin: 0;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: end;
    overflow-wrap: anywhere;
  }
  @media (max-width: 600px) {
    .pair {
      grid-template-columns: minmax(0, 1fr);
    }
    .swap {
      justify-self: center;
      rotate: 90deg;
    }
  }
</style>
