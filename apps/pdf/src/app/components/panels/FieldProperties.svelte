<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { FIELD, FIELD_FLAG } from '@/engine/pdfium/forms';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { formActions, pageFields, useFormStore } from '@/app/forms/formActions';
  import { hexToRgb, rgbToHex } from '@/app/annotations/annotationActions';
  import { t, watch } from '@/web-svelte/reactive';

  const input = 'h-6 w-32 rounded border border-slate-300 px-1 text-[12px]';
  const document = watch(useDocumentStore);
  const form = watch(useFormStore);
  const selected = $derived(form.current.selected);
  const f = $derived(
    selected && document.current.doc
      ? pageFields(
          document.current.doc,
          selected.pageIndex,
          document.current.pageRevisions[selected.pageIndex] ?? 0,
        ).find((x) => x.index === selected.index && x.name === selected.name)
      : undefined,
  );
  const update = (patch: Parameters<typeof formActions.update>[2]) =>
    void formActions.update(selected!.pageIndex, f!.index, patch);
  const flag = (bit: number, on: boolean) =>
    update({ flags: on ? f!.flags | bit : f!.flags & ~bit });
  const isText = $derived(f?.type === FIELD.TEXTFIELD);
  const isChoice = $derived(f?.type === FIELD.COMBOBOX || f?.type === FIELD.LISTBOX);
  const typeLabel = $derived(
    f &&
      {
        1: 'button',
        2: 'checkbox',
        3: 'radio',
        4: 'combo',
        5: 'list',
        6: 'textField',
        7: 'signatureField',
        0: 'textField',
      }[f.type],
  );
  const flags = $derived(
    f
      ? ([
          ['readOnly', FIELD_FLAG.READONLY, true, f.readOnly],
          ['required', FIELD_FLAG.REQUIRED, true, f.required],
          ['multiline', FIELD_FLAG.MULTILINE, isText, !!(f.flags & FIELD_FLAG.MULTILINE)],
          ['password', FIELD_FLAG.PASSWORD, isText, !!(f.flags & FIELD_FLAG.PASSWORD)],
          ['comb', FIELD_FLAG.COMB, isText, !!(f.flags & FIELD_FLAG.COMB)],
          [
            'multiselect',
            FIELD_FLAG.MULTISELECT,
            f.type === FIELD.LISTBOX,
            !!(f.flags & FIELD_FLAG.MULTISELECT),
          ],
          ['editable', FIELD_FLAG.EDIT, f.type === FIELD.COMBOBOX, !!(f.flags & FIELD_FLAG.EDIT)],
        ] as const)
      : [],
  );
</script>

{#if f && selected}
  <div class="px-3 py-2" data-testid="field-properties">
    <div class="mb-1 text-[11px] uppercase tracking-wide text-slate-500">
      {t(`ribbon.forms.${typeLabel}`)}
    </div>
    <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
      <span class="text-slate-500">{t('forms.name')}</span>
      {#key `n${f.name}`}
        <input
          class={input}
          defaultValue={f.name}
          data-testid="field-name"
          onblur={(e) =>
            e.currentTarget.value.trim() &&
            e.currentTarget.value !== f.name &&
            update({ name: e.currentTarget.value.trim() })}
        />
      {/key}
    </label>
    <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
      <span class="text-slate-500">{t('forms.tooltip')}</span>
      {#key `t${f.name}${f.alternateName}`}
        <input
          class={input}
          defaultValue={f.alternateName}
          onblur={(e) =>
            e.currentTarget.value !== f.alternateName &&
            update({ alternateName: e.currentTarget.value })}
        />
      {/key}
    </label>
    {#if isText || isChoice}
      <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
        <span class="text-slate-500">{t('forms.value')}</span>
        {#key `v${f.name}${f.value}`}
          <input
            class={input}
            defaultValue={f.value}
            onblur={(e) =>
              e.currentTarget.value !== f.value &&
              void formActions.setValue(selected.pageIndex, f.index, e.currentTarget.value)}
          />
        {/key}
      </label>
    {/if}
    {#if isChoice}
      <div class="py-1 text-[12px]">
        <div class="text-slate-500">
          {t('forms.options')}
        </div>
        {#key `o${f.name}${f.options?.length}`}
          <textarea
            class="mt-1 h-20 w-full rounded border border-slate-300 p-1 text-[12px]"
            defaultValue={f.options?.map((o) => o.label).join('\n')}
            onblur={(e) => {
              const options = e.currentTarget.value
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean);
              if (options.join('\n') !== (f.options ?? []).map((o) => o.label).join('\n'))
                update({ options });
            }}></textarea>
        {/key}
      </div>
    {/if}
    {#if f.type === FIELD.CHECKBOX || f.type === FIELD.RADIOBUTTON}
      <!-- svelte-ignore a11y_label_has_associated_control -->
      <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
        <span class="text-slate-500">{t('forms.exportValue')}</span>
        {f.exportValue || 'Yes'}
      </label>
    {/if}
    <div class="mt-1 flex flex-col gap-1 text-[12px]">
      {#each flags as [key, bit, visible, checked] (bit)}
        {#if visible}
          <label class="flex items-center gap-2">
            <input type="checkbox" {checked} onchange={(e) => flag(bit, e.currentTarget.checked)} />
            {t(`forms.${key}`)}
          </label>
        {/if}
      {/each}
    </div>
    {#if isText}
      <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
        <span class="text-slate-500">{t('forms.maxLen')}</span>
        {#key `m${f.name}${f.maxLen}`}
          <input
            type="number"
            min={0}
            class="h-6 w-16 rounded border border-slate-300 px-1 text-right text-[12px]"
            defaultValue={f.maxLen ?? 0}
            onblur={(e) =>
              Number(e.currentTarget.value) !== (f.maxLen ?? 0) &&
              update({ maxLen: Number(e.currentTarget.value) })}
          />
        {/key}
      </label>
    {/if}
    {#if isText || isChoice}
      <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
        <span class="text-slate-500">{t('dialogs.text.size')}</span>
        {#key `s${f.name}${f.fontSize}`}
          <input
            type="number"
            min={0}
            max={72}
            class="h-6 w-16 rounded border border-slate-300 px-1 text-right text-[12px]"
            defaultValue={f.fontSize ?? 0}
            onblur={(e) =>
              Number(e.currentTarget.value) !== (f.fontSize ?? 0) &&
              update({ fontSize: Number(e.currentTarget.value) })}
          />
        {/key}
      </label>
      <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
        <span class="text-slate-500">{t('dialogs.text.color')}</span>
        <input
          type="color"
          value={rgbToHex(f.textColor ?? null) ?? '#000000'}
          oninput={(e) => update({ textColor: hexToRgb(e.currentTarget.value) })}
          class="h-6 w-10"
        />
      </label>
    {/if}
    <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
      <span class="text-slate-500">{t('forms.border')}</span>
      <span class="flex items-center gap-1">
        <input
          type="color"
          value={rgbToHex(f.borderColor) ?? '#000000'}
          oninput={(e) => update({ borderColor: hexToRgb(e.currentTarget.value) })}
          class="h-6 w-10"
        />
        {#if f.borderColor}
          <button
            type="button"
            class="text-[11px] text-slate-500 hover:underline"
            onclick={() => update({ borderColor: null })}
          >
            {t('forms.none')}
          </button>
        {/if}
      </span>
    </label>
    <label class="flex items-center justify-between gap-2 py-1 text-[12px]">
      <span class="text-slate-500">{t('forms.background')}</span>
      <span class="flex items-center gap-1">
        <input
          type="color"
          value={rgbToHex(f.backgroundColor) ?? '#ffffff'}
          oninput={(e) => update({ backgroundColor: hexToRgb(e.currentTarget.value) })}
          class="h-6 w-10"
        />
        {#if f.backgroundColor}
          <button
            type="button"
            class="text-[11px] text-slate-500 hover:underline"
            onclick={() => update({ backgroundColor: null })}
          >
            {t('forms.none')}
          </button>
        {/if}
      </span>
    </label><button
      type="button"
      class="mt-2 text-[12px] text-red-600 hover:underline"
      data-testid="field-delete"
      onclick={() => void formActions.remove(selected.pageIndex, f.index)}
    >
      {t('forms.delete')}
    </button>
  </div>
{/if}
