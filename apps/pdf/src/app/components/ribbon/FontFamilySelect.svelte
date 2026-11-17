<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown } from 'lucide';
  import { format, isLang, type Params } from '@gladoffice/i18n';
  import { closeOnEscape } from '@gladoffice/ui/popover-dismiss';
  import FontPicker from '@gladoffice/fonts/FontPicker.svelte';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { positionPopover } from '@/web-svelte/ActionMenu.svelte';
  import { t, lang } from '@/web-svelte/reactive';
  import { familyOf } from '@/engine/text/util/fontFamily';
  const PICKER_KEYS: Record<string, string> = {
    'On this device': 'edit.font.picker.device',
    'GladOffice fonts': 'edit.font.picker.gladoffice',
    'In this document': 'edit.font.picker.document',
    'Show all fonts on this device': 'edit.font.picker.listAll',
    'Not available on this device': 'edit.font.picker.unavailable',
    'Search {count} fonts…': 'edit.font.picker.search',
    'No fonts match': 'edit.font.picker.noMatch',
    'Font family': 'edit.font.family',
  };

  let {
    value,
    onChange,
    documentFamilies = [],
    mixed,
    disabled,
  }: {
    value: string | null;
    onChange: (family: string) => void;
    documentFamilies?: readonly string[];
    mixed?: boolean;
    disabled?: boolean;
  } = $props();
  const id = $props.id();
  let open = $state(false);
  let trigger: HTMLButtonElement;
  let panel = $state<HTMLDivElement>();
  const current = $derived(!mixed && value ? familyOf(value) : '');
  const language = $derived(lang());
  const translate = (source: string, params?: Params) =>
    PICKER_KEYS[source] ? t(PICKER_KEYS[source], params) : format(source, params);
</script>

<button
  bind:this={trigger}
  type="button"
  aria-label={t('edit.font.family')}
  data-testid="font-family"
  data-command="ribbon.edit.font.family"
  {disabled}
  popovertarget={id}
  aria-haspopup="dialog"
  aria-expanded={open}
  onclick={(event) => {
    event.preventDefault();
    // Like Radix, the picker exists only while it is open.
    if (open) panel?.hidePopover();
    else open = true;
  }}
  class="font-family"
>
  <span class="font-name">{current || (mixed ? t('edit.font.mixed') : t('edit.font.family'))}</span>
  <Icon icon={ChevronDown} size={12} />
</button>
{#if open}
  <div
    {id}
    bind:this={panel}
    popover="auto"
    role="dialog"
    aria-label={t('edit.font.family')}
    data-testid="font-picker"
    onbeforetoggle={(event) => {
      if (event.newState !== 'closed') return;
      open = false;
      trigger.focus();
    }}
    {@attach (element) => {
      element.showPopover();
      positionPopover(element, trigger, 4);
      element.querySelector<HTMLElement>('input')?.focus();
      return closeOnEscape(element, () => element.hidePopover());
    }}
    class="font-picker"
  >
    <FontPicker
      value={current}
      {documentFamilies}
      t={translate}
      lang={isLang(language) ? language : 'en'}
      onPick={(family) => {
        panel?.hidePopover();
        onChange(family);
      }}
    />
  </div>
{/if}

<style>
  .font-family {
    display: flex;
    height: 1.5rem;
    width: 150px;
    align-items: center;
    justify-content: space-between;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    padding-inline: 0.5rem;
    font-size: 12px;
    color: var(--text);
    outline-style: none;
  }

  .font-family:focus-visible {
    box-shadow: 0 0 0 2px var(--accent);
  }

  .font-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .font-picker {
    position: fixed;
    inset: auto;
    z-index: 50;
    margin: 0;
    width: 280px;
    overflow: hidden;
    border-radius: var(--radius-md);
    border-style: solid;
    border-width: 1px;
    border-color: var(--border);
    background-color: var(--surface);
    padding: 0;
    box-shadow:
      0 20px 25px -5px var(--pdf-black-10),
      0 8px 10px -6px var(--pdf-black-10);
  }
</style>
