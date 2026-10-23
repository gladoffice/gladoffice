<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown } from 'lucide';
  import { format, isLang, type Params } from '@gladoffice/i18n';
  import { closeOnEscape } from '@gladoffice/ui/popover-dismiss';
  import FontPicker from '@gladoffice/fonts/FontPicker.svelte';
  import Icon from '@/web-svelte/Icon.svelte';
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
  class="flex h-6 w-[150px] items-center justify-between rounded border border-slate-300 bg-white px-2 text-[12px] text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
>
  <span class="truncate">{current || (mixed ? t('edit.font.mixed') : t('edit.font.family'))}</span>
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
    class="fixed inset-auto m-0 p-0 z-50 w-[280px] overflow-hidden rounded-md border border-slate-200 bg-white shadow-xl"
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
