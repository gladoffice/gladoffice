<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { t } from '@/web-svelte/reactive';
  import { FIELD, FIELD_FLAG, type FormField } from '@/engine/pdfium/forms';
  import { signatureFieldMatches } from '@/engine/pdfium/visual-signatures';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { canFillForms, formActions, formFieldFocus, pageFields } from '@/app/forms/formActions';
  import {
    captureVisualSignatureTarget,
    type VisualSignatureTarget,
  } from '@/app/forms/signature-placement';
  import { rgbToHex } from '@/app/annotations/annotationActions';
  import { isComposing } from '@gladoffice/ui/composing';

  let {
    field,
    pageIndex,
    style,
    zoom,
    onSignField,
    signatureTarget,
  }: {
    field: FormField;
    pageIndex: number;
    style: string;
    zoom: number;
    signatureTarget: VisualSignatureTarget | null;
    onSignField?: (target: VisualSignatureTarget) => void;
  } = $props();
  const documentState = documentStore;
  const document = $derived(documentState.current.doc);
  const generation = $derived(documentState.current.sourceGeneration);
  const loading = $derived(documentState.current.loading);
  const disabled = $derived(field.readOnly || loading || !document || !canFillForms());
  type ValueControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  let control = $state<ValueControl | HTMLButtonElement>();
  let pending: { value: string | boolean; work: Promise<boolean> } | null = null;
  let rejected = false;
  let committedValue = untrack(() => field.value);
  const value = $derived(field.value);
  const multi = $derived((field.flags & (1 << 21)) !== 0);
  const target = $derived(onSignField && signatureTarget);

  function controlValue(control: ValueControl): string {
    return control instanceof HTMLSelectElement && control.multiple
      ? Array.from(control.selectedOptions, (option) => option.value).join('\n')
      : control.value;
  }
  function setControlValue(control: ValueControl, value: string): void {
    if (control instanceof HTMLSelectElement && control.multiple) {
      const selected = value.split('\n');
      for (const option of Array.from(control.options))
        option.selected = selected.includes(option.value);
    } else if (control.value !== value) control.value = value;
  }
  $effect(() => {
    const next = value;
    untrack(() => {
      if (
        control &&
        !(control instanceof HTMLButtonElement) &&
        controlValue(control) === committedValue
      )
        setControlValue(control, next);
      committedValue = next;
    });
  });
  // The page bitmap already draws each field's value from its PDF appearance (what
  // prints and what other viewers show). The HTML control only shows its own text
  // while it is being edited, over an opaque background; otherwise the two
  // renderings, in different fonts, overlap into a doubled, ghosted value.
  const font = $derived(
    `font-size: ${Math.max(8, (field.fontSize || 10) * zoom)}px; --fill-color: ${rgbToHex(field.textColor ?? null) ?? '#000'}`,
  );
  // Join blur and Finish to the same in-flight promise so a rejected script cannot
  // race a success notice. A newer value is committed after it (formActions queues).
  const commit = (v: string | boolean | string[], control?: ValueControl): Promise<boolean> => {
    const value = Array.isArray(v) ? v.join('\n') : v;
    if (pending?.value === value) return pending.work;
    if (documentStore.getState().doc !== document || disabled) return Promise.resolve(false);
    if (!pending && value === field.value) return Promise.resolve(!rejected);
    const { index, name } = field;
    const page = pageIndex;
    const work = formActions
      .setValue(page, index, v)
      .then((ok) => {
        // A completed commit may refresh a clean control, but never a newer draft.
        if (!control || controlValue(control) === value) rejected = !ok;
        if (control?.isConnected && controlValue(control) === value) {
          const state = documentStore.getState();
          const saved =
            state.doc &&
            pageFields(state.doc, page, state.pageRevisions[page] ?? 0).find(
              (item) => item.index === index && item.name === name,
            );
          if (saved) setControlValue(control, saved.value);
        }
        return ok;
      })
      .finally(() => {
        if (pending?.work === work) pending = null;
      });
    pending = { value, work };
    return work;
  };
  const commitDraft = (): Promise<boolean> => {
    if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)
      return commit(control.value, control);
    if (control instanceof HTMLSelectElement)
      return commit(
        control.multiple
          ? Array.from(control.selectedOptions).map((option) => option.value)
          : control.value,
        control,
      );
    return Promise.resolve(!rejected);
  };
  $effect(() => {
    if (disabled || !control) return;
    const captured = document;
    return formFieldFocus.register(
      generation,
      { pageIndex, field },
      {
        commit: commitDraft,
        focus: () => {
          if (!control?.isConnected || documentStore.getState().doc !== captured) return;
          control.focus({ preventScroll: true });
          control.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        },
      },
    );
  });
  const fillProps = $derived({
    'data-testid': `fill-${pageIndex}-${field.index}`,
    disabled,
    onfocus: () => {
      rejected = false;
      formFieldFocus.activate(generation, { pageIndex, field });
    },
    oninput: () => {
      rejected = false;
    },
  });
</script>

{#if field.type === FIELD.SIGNATURE}
  <button
    bind:this={control}
    {...fillProps}
    type="button"
    class="control pressable"
    {style}
    aria-label={target
      ? `${t('quickSign.fillField')}: ${field.alternateName || field.name}`
      : field.alternateName || field.name}
    onclick={() => {
      if (!target) {
        viewStore.getState().setLeftPanel('signatures');
        return;
      }
      const current = captureVisualSignatureTarget(pageIndex, field.index);
      if (
        current &&
        current.document === target.document &&
        signatureFieldMatches(current.document, target.field)
      )
        onSignField?.(current);
    }}
  ></button>
{:else if field.type === FIELD.TEXTFIELD || (field.type === FIELD.COMBOBOX && field.flags & FIELD_FLAG.EDIT)}
  {@const choices = field.options && `choices-${pageIndex}-${field.index}`}
  {#if !choices && field.flags & (1 << 12)}
    <textarea
      bind:this={control}
      {...fillProps}
      class={['control multiline', field.flags & FIELD_FLAG.PASSWORD && 'secret']}
      style={`${style}; ${font}`}
      defaultValue={field.value}
      maxlength={field.maxLen || undefined}
      onblur={(e) => {
        void commit(e.currentTarget.value, e.currentTarget);
      }}></textarea>
  {:else}
    <input
      bind:this={control}
      {...fillProps}
      type={!choices && field.flags & (1 << 13) ? 'password' : 'text'}
      list={choices}
      class="control padded"
      style={`${style}; ${font}`}
      defaultValue={field.value}
      maxlength={field.maxLen || undefined}
      title={field.alternateName || field.name}
      onblur={(e) => {
        void commit(e.currentTarget.value, e.currentTarget);
      }}
      onkeydown={(e) => e.key === 'Enter' && !isComposing(e) && e.currentTarget.blur()}
    />
    {#if choices}
      <datalist id={choices}>
        {#each field.options ?? [] as o (o.label)}
          <option value={o.label}></option>
        {/each}
      </datalist>
    {/if}
  {/if}
{:else if field.type === FIELD.CHECKBOX || field.type === FIELD.RADIOBUTTON}
  <button
    bind:this={control}
    {...fillProps}
    type="button"
    aria-pressed={field.checked}
    class="control pressable"
    {style}
    title={field.alternateName || field.name}
    onclick={() => commit(field.type === FIELD.RADIOBUTTON ? true : !field.checked)}
  ></button>
{:else if field.type === FIELD.COMBOBOX}
  <select
    bind:this={control}
    {...fillProps}
    class="control dropdown"
    style={`${style}; ${font}`}
    {@attach (element) => untrack(() => setControlValue(element, field.value))}
    onchange={(e) => commit(e.currentTarget.value, e.currentTarget)}
  >
    {#if !field.options?.some((o) => o.label === field.value)}
      <option value={field.value}>{field.value}</option>
    {/if}
    {#each field.options ?? [] as o (o.label)}
      <option value={o.label}>{o.label}</option>
    {/each}
  </select>
{:else if field.type === FIELD.LISTBOX}
  <select
    bind:this={control}
    {...fillProps}
    multiple={multi}
    size={Math.max(2, field.options?.length ?? 2)}
    class="control padded"
    style={`${style}; ${font}`}
    {@attach (element) => {
      untrack(() => {
        const selected = multi ? field.value.split('\n').filter(Boolean) : [field.value];
        for (const option of element.options) option.selected = selected.includes(option.value);
      });
    }}
    onchange={(e) =>
      commit(
        multi
          ? Array.from(e.currentTarget.selectedOptions).map((o) => o.value)
          : e.currentTarget.value,
        e.currentTarget,
      )}
  >
    {#each field.options ?? [] as o (o.label)}
      <option value={o.label}>{o.label}</option>
    {/each}
  </select>
{:else}
  <div class="placeholder" {style} style:pointer-events="none"></div>
{/if}

<style>
  .control {
    position: absolute;
    box-sizing: border-box;
    background-color: transparent;
    color: transparent;
    caret-color: var(--color-black);
    outline-style: none;
  }

  .control:focus {
    background-color: var(--paper-white);
    color: var(--fill-color);
    box-shadow: 0 0 0 2px var(--accent);
  }

  .pressable {
    cursor: pointer;
  }

  .multiline {
    resize: none;
    padding: 0.125rem;
  }

  /* a password of several lines: an input would drop the line breaks */
  .secret {
    -webkit-text-security: disc;
  }

  .padded {
    padding-inline: 0.125rem;
  }

  .dropdown {
    appearance: none;
    padding-inline: 0.125rem;
  }

  .placeholder {
    position: absolute;
  }
</style>
