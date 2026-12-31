<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { FIELD, FIELD_FLAG } from '@/engine/pdfium/forms';
  import { documentStore } from '@/app/stores/documentStore';
  import { formActions, pageFields, formStore } from '@/app/forms/formActions';
  import { hexToRgb, rgbToHex } from '@/app/annotations/annotationActions';
  import { t } from '@/web-svelte/reactive';
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte';
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte';
  import { markTyped } from '@gladoffice/ui/popover-dismiss';

  const document = documentStore;
  const form = formStore;
  const selected = $derived(form.current.selected);
  const f = $derived(
    selected && document.current.doc
      ? pageFields(
          document.current.doc,
          selected.pageIndex,
          document.current.pageRevisions[selected.pageIndex] ?? 0,
          // the selection has a new name before the document does (formActions.update)
        ).find((x) => x.index === selected.index)
      : undefined,
  );
  const update = (patch: Parameters<typeof formActions.update>[2]) =>
    void formActions.update(selected!.pageIndex, f!.index, patch);
  const flag = (bit: number, on: boolean) =>
    update({ flags: on ? f!.flags | bit : f!.flags & ~bit });
  const isText = $derived(f?.type === FIELD.TEXTFIELD);
  const isChoice = $derived(f?.type === FIELD.COMBOBOX || f?.type === FIELD.LISTBOX);
  /** not its name: a rename would draw the field being typed in anew */
  const fieldKey = $derived(selected && `${selected.pageIndex}:${selected.index}:`);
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
  <div class="field-properties" data-testid="field-properties">
    <div class="kind">
      {t(`ribbon.forms.${typeLabel}`)}
    </div>
    <label class="prop">
      <span class="key">{t('forms.name')}</span>
      {#key `n${f.name}`}
        <input
          class="text-input"
          defaultValue={f.name}
          data-testid="field-name"
          data-command="field-props.name"
          oninput={(e) => markTyped(e.currentTarget)}
          onblur={async (e) => {
            const box = e.currentTarget;
            const typed = box.value;
            if (!typed.trim() || typed === f.name) return;
            await formActions.update(selected.pageIndex, f.index, { name: typed.trim() });
            // a refused name leaves the box, and one of a group shows its group
            if (f && box.value === typed) box.value = f.name;
          }}
        />
      {/key}
    </label>
    <label class="prop">
      <span class="key">{t('forms.tooltip')}</span>
      {#key `t${fieldKey}${f.alternateName}`}
        <input
          class="text-input"
          defaultValue={f.alternateName}
          data-command="field-props.tooltip"
          oninput={(e) => markTyped(e.currentTarget)}
          onchange={(e) => update({ alternateName: e.currentTarget.value })}
        />
      {/key}
    </label>
    {#if isText || isChoice}
      <label class="prop">
        <span class="key">{t('forms.value')}</span>
        {#key `v${fieldKey}${f.value}`}
          <input
            class="text-input"
            defaultValue={f.value}
            data-command="field-props.value"
            oninput={(e) => markTyped(e.currentTarget)}
            onchange={(e) =>
              void formActions.setValue(selected.pageIndex, f.index, e.currentTarget.value)}
          />
        {/key}
      </label>
    {/if}
    {#if isChoice}
      <div class="options">
        <div class="key">
          {t('forms.options')}
        </div>
        {#key `o${fieldKey}${f.options?.length}`}
          <textarea
            class="options-input"
            aria-label={t('forms.options')}
            data-command="field-props.options"
            defaultValue={f.options?.map((o) => o.label).join('\n')}
            oninput={(e) => markTyped(e.currentTarget)}
            onchange={(e) => {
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
      <label class="prop">
        <span class="key">{t('forms.exportValue')}</span>
        {f.exportValue || 'Yes'}
      </label>
    {/if}
    <div class="flags">
      {#each flags as [key, bit, visible, checked] (bit)}
        {#if visible}
          <label class="flag">
            <input type="checkbox" {checked}
            data-command="field-props.flags" onchange={(e) => flag(bit, e.currentTarget.checked)} />
            {t(`forms.${key}`)}
          </label>
        {/if}
      {/each}
    </div>
    {#if isText}
      <label class="prop">
        <span class="key">{t('forms.maxLen')}</span>
        {#key `m${fieldKey}${f.maxLen}`}
          <input
            type="number"
            min={0}
            class="number-input"
            defaultValue={f.maxLen ?? 0}
            data-command="field-props.maxLen"
            oninput={(e) => markTyped(e.currentTarget)}
            onblur={(e) =>
              Number(e.currentTarget.value) !== (f.maxLen ?? 0) &&
              update({ maxLen: Number(e.currentTarget.value) })}
          />
        {/key}
      </label>
    {/if}
    {#if isText || isChoice}
      <label class="prop">
        <span class="key">{t('dialogs.text.size')}</span>
        <UnitField
          value={f.fontSize ?? 0}
          target={f.name}
          unit="pt"
          min={0}
          max={72}
          class="unit-input"
          attrs={{ 'data-command': 'field-props.fontSize' }}
          onCommit={(n) => n !== null && n !== (f.fontSize ?? 0) && update({ fontSize: n })}
        />
      </label>
      <div class="prop">
        <span class="key">{t('dialogs.text.color')}</span>
        <ColorDropdown
          label={t('dialogs.text.color')}
          value={rgbToHex(f.textColor ?? null) ?? '#000000'}
          onPick={(hex) => hex && update({ textColor: hexToRgb(hex) })}
          command="field-props.textColor"
        />
      </div>
    {/if}
    <div class="prop">
      <span class="key">{t('forms.border')}</span>
      <span class="swatches">
        <ColorDropdown
          label={t('forms.border')}
          value={rgbToHex(f.borderColor) ?? '#000000'}
          onPick={(hex) => hex && update({ borderColor: hexToRgb(hex) })}
          command="field-props.border"
        />
        {#if f.borderColor}
          <button type="button" class="clear" onclick={() => update({ borderColor: null })}
            data-command="field-props.border.clear">
            {t('forms.none')}
          </button>
        {/if}
      </span>
    </div>
    <div class="prop">
      <span class="key">{t('forms.background')}</span>
      <span class="swatches">
        <ColorDropdown
          label={t('forms.background')}
          value={rgbToHex(f.backgroundColor) ?? '#ffffff'}
          onPick={(hex) => hex && update({ backgroundColor: hexToRgb(hex) })}
          command="field-props.background"
        />
        {#if f.backgroundColor}
          <button type="button" class="clear" onclick={() => update({ backgroundColor: null })}
            data-command="field-props.background.clear">
            {t('forms.none')}
          </button>
        {/if}
      </span>
    </div><button
      type="button"
      class="field-delete"
      data-testid="field-delete"
      data-command="field-props.delete"
      onclick={() => void formActions.remove(selected.pageIndex, f.index)}
    >
      {t('forms.delete')}
    </button>
  </div>
{/if}

<style>
  .field-properties {
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
  }

  .kind {
    margin-bottom: 0.25rem;
    font-size: 11px;
    letter-spacing: 0.025em;
    color: var(--text-muted);
    text-transform: uppercase;
  }

  .prop {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding-block: 0.25rem;
    font-size: 12px;
  }

  .key {
    color: var(--text-muted);
  }

  .options {
    padding-block: 0.25rem;
    font-size: 12px;
  }

  .options-input {
    margin-top: 0.25rem;
    height: 5rem;
    width: 100%;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding: 0.25rem;
    font-size: 12px;
  }

  .flags {
    margin-top: 0.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 12px;
  }

  .flag {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .text-input {
    height: 1.5rem;
    width: 8rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding-inline: 0.25rem;
    font-size: 12px;
  }

  .number-input,
  .prop :global(.unit-input) {
    height: 1.5rem;
    width: 4rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    padding-inline: 0.25rem;
    text-align: right;
    font-size: 12px;
  }

  /* a UnitField's input (a child component's): room for the unit */
  .prop :global(.unit-input) {
    width: 5rem;
  }

  .swatches {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .clear {
    font-size: 11px;
    color: var(--text-muted);
  }

  @media (hover: hover) {
    .clear:hover {
      text-decoration-line: underline;
    }
  }

  .field-delete {
    margin-top: 0.5rem;
    font-size: 12px;
    color: var(--danger);
  }

  @media (hover: hover) {
    .field-delete:hover {
      text-decoration-line: underline;
    }
  }
</style>
