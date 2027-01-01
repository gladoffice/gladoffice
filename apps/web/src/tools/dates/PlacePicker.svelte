<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The country or region whose public holidays count, found by typing, and its state. -->
<script lang="ts">
  import { regionAliases, regionName, regionOptions } from '@gladoffice/i18n/region-name'
  import { normalize, rank } from '@gladoffice/i18n/search-rank'
  import { holidayParts, partName } from '@gladoffice/tools-core/holidays'
  import { isComposing } from '@gladoffice/ui/composing'
  import { dropdownOf } from '@gladoffice/ui/menu-position'
  import { dismissPopover } from '@gladoffice/ui/popover-dismiss'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { ChevronDown } from 'lucide'
  import { currentLang } from '../../i18n/runtime.svelte'
  import { placeCodes, type Place } from './place.svelte'
  import { t } from './strings'

  let { place, chosen }: { place: Place; chosen: () => void } = $props()

  const uid = $props.id()
  const lang = $derived(currentLang())
  let field: HTMLInputElement | undefined = $state()
  let list: HTMLElement | undefined = $state()
  let open = $state(false)
  /** what is typed; undefined shows the chosen name and lists every one */
  let typed = $state<string>()
  let active = $state(0)

  const all = $derived(regionOptions(placeCodes, lang))
  const found = $derived(
    typed?.trim()
      ? rank(
          all,
          typed,
          ({ value, label }) => ({
            name: normalize(label),
            others: regionAliases(value, lang).map(normalize),
          }),
          // "China" finds four, the nearest name first
          { lang, first: ({ value }) => value === 'CN' },
        )
      : all,
  )
  const states = $derived(place.file ? holidayParts(place.file, lang) : [])

  $effect(() => {
    if (!open) return
    return dismissPopover(close, () => [field, list])
  })
  $effect(() => {
    if (open) list?.children[active]?.scrollIntoView?.({ block: 'nearest' })
  })

  function show() {
    if (open) return
    open = true
    active = Math.max(
      0,
      all.findIndex(({ value }) => value === place.code),
    )
  }
  function close() {
    open = false
    typed = undefined
    if (field) field.value = regionName(place.code, lang)
  }
  function pick(code: string | undefined) {
    if (!code) return
    place.choose(code)
    chosen()
    close()
  }

  function key(event: KeyboardEvent) {
    if (isComposing(event)) return
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key]
    if (step) {
      if (open) active = Math.max(0, Math.min(found.length - 1, active + step))
      else show()
    } else if (open && event.key === 'Enter') pick(found[active]?.value)
    else return
    event.preventDefault()
  }
</script>

<div class="tool-row">
  <div class="tool-field place">
    <label for="{uid}-field">{t('place')}</label>
    <div class="box">
      <input
        bind:this={field}
        id="{uid}-field"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls="{uid}-list"
        aria-activedescendant={open && found[active] ? `${uid}-${active}` : undefined}
        autocomplete="off"
        spellcheck="false"
        value={typed ?? regionName(place.code, lang)}
        onfocus={() => field?.select()}
        onclick={show}
        oninput={(event) => {
          typed = event.currentTarget.value
          open = true
          active = 0
        }}
        onkeydown={key}
        onblur={close}
      />
      <span class="caret"><Icon icon={ChevronDown} size={16} /></span>
    </div>
    {#if open && found.length}
      <!-- a press keeps the focus, and with it the phone's keyboard, in the field -->
      <div
        bind:this={list}
        class="list"
        id="{uid}-list"
        role="listbox"
        tabindex="-1"
        aria-label={t('place')}
        onpointerdown={(event) => event.preventDefault()}
        onmousedown={(event) => event.preventDefault()}
        {@attach dropdownOf(field)}
      >
        {#each found as option, index (option.value)}
          <!-- svelte-ignore a11y_click_events_have_key_events (the field has the keys) -->
          <div
            id="{uid}-{index}"
            role="option"
            tabindex="-1"
            class:active={index === active}
            aria-selected={option.value === place.code}
            data-place={option.value}
            onclick={() => pick(option.value)}
          >
            {option.label}
          </div>
        {/each}
      </div>
    {/if}
    <p class="tool-note" role="status">{open && !found.length ? t('noPlace') : ''}</p>
  </div>
  {#if states.length}
    <div class="tool-field place">
      <label for="{uid}-state">{t('state')}</label>
      <Select
        id="{uid}-state"
        options={[
          {
            value: '',
            label: place.file?.base ? partName(place.file.base, lang) : t('wholePlace'),
          },
          ...states,
        ]}
        bind:value={
          () => place.state,
          (state) => {
            place.choose(place.code, state)
            chosen()
          }
        }
      />
    </div>
  {/if}
</div>
{#if place.failed}
  <div class="tool-row failed">
    <p class="tool-failure" role="alert">{t('holidaysFailed')}</p>
    <button type="button" class="tool-button" onclick={() => place.read()}>{t('tryAgain')}</button>
  </div>
{/if}

<style>
  .place {
    position: relative;
    flex: 0 1 300px;
  }
  .box {
    position: relative;
    display: flex;
  }
  input {
    flex: 1;
    min-width: 0;
    padding-inline-end: 32px;
    text-overflow: ellipsis;
  }
  .caret {
    position: absolute;
    inset-block: 0;
    inset-inline-end: 10px;
    display: flex;
    align-items: center;
    color: var(--text-secondary);
    pointer-events: none;
  }
  .list {
    position: fixed;
    z-index: 20;
    box-sizing: border-box;
    max-height: 320px;
    overflow: auto;
    padding: var(--menu-panel-padding);
    border: 1px solid var(--border);
    border-radius: var(--radius-8);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  [role='option'] {
    display: flex;
    align-items: center;
    min-height: 36px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  [role='option']:hover,
  .active {
    background: var(--hover);
  }
  [role='option'][aria-selected='true'] {
    font-weight: 600;
  }
  [role='status']:empty {
    display: none;
  }
  .failed {
    align-items: center;
  }
  @media (max-width: 600px) {
    .place {
      flex-basis: 100%;
    }
  }
</style>
