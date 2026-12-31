<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { mediaFor, type Field } from '@gladoffice/site-content/config'
  import { isData, type Data } from '@gladoffice/site-content/data'
  import {
    dateFormat,
    localNow,
    newValues,
    readDate,
    writeDate,
  } from '@gladoffice/site-content/entry'
  import { entriesIn, mediaAddress, newMediaPath, shownValue } from '@gladoffice/site-content/files'
  import { listedFile, rowsOf } from '@gladoffice/site-content/list'
  import { choicesOf } from '@gladoffice/site-content/validate'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import DateField from '@gladoffice/ui/svelte/DateField.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import type { EntryForm } from './entry.svelte'
  import Self from './FieldInput.svelte'
  import { sayFailure } from './site.svelte'
  import { t, type ContentKey } from './strings'

  /** One field of an entry, or one value of a list (docs/spec/site-content.md, 1, C) */
  let {
    form,
    field,
    value,
    at,
    onchange,
  }: {
    form: EntryForm
    field: Field
    value: unknown
    /** its place, as a problem names it */
    at: string
    onchange: (value: unknown) => void
  } = $props()

  const uid = $props.id()
  const { site } = $derived(form)
  const items = $derived(Array.isArray(value) ? (value as unknown[]) : [])
  const locked = $derived(field.type === 'other' || field.readonly)
  const text = $derived(
    value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value),
  )
  let refused = $state<string>()

  const problem = $derived.by(() => {
    const found = form.problems.find((each) => each.at === at)
    if (!found) return refused
    const { reason, detail } = found
    if (reason === 'pattern') return detail ?? t('problem_pattern')
    const kinds: Record<string, ContentKey> = {
      number: 'problem_number',
      date: 'problem_date',
      color: 'problem_color',
    }
    if (reason === 'type') return t(kinds[field.type] ?? 'problem_type')
    return t(`problem_${reason}`, detail === undefined ? {} : { n: Number(detail) })
  })
  const described = $derived(
    [field.description && `${uid}-about`, problem && `${uid}-problem`].filter(Boolean).join(' ') ||
      undefined,
  )
  const common = $derived({
    id: `${uid}-input`,
    'aria-describedby': described,
    'aria-invalid': problem ? true : undefined,
    'aria-required': field.required || undefined,
  })
  const format = $derived(field.type === 'date' ? dateFormat(field) : undefined)
  const shownDate = $derived(format ? readDate(text, format)?.slice(0, 10) : undefined)
  const plainDate = $derived(!!format && !format.includes('HH') && (!text || !!shownDate))

  const single = $derived.by((): Field => {
    const { list: _list, label: _label, description: _description, default: _own, ...rest } = field
    return { ...rest, label: '' }
  })
  function move(i: number, by: number) {
    const next = [...items]
    next.splice(i + by, 0, ...next.splice(i, 1))
    onchange(next)
  }
  const empty = () =>
    field.type === 'object'
      ? newValues(field.fields, localNow())
      : field.type === 'boolean'
        ? false
        : ''

  const media = $derived(
    field.type === 'image' || field.type === 'file' ? mediaFor(site.config, field) : undefined,
  )
  async function upload(file: File | undefined) {
    if (!file || !media) return
    const taken = [...site.content.paths(), ...form.files.map(({ path }) => path)]
    const path = newMediaPath(file, media, taken)
    if (typeof path !== 'string') {
      const size = new Intl.NumberFormat(currentLang(), {
        style: 'unit',
        unit: 'megabyte',
        maximumFractionDigits: 1,
      })
      refused =
        path.refused === 'type'
          ? t('refusedType', { extension: file.name.split('.').pop()! })
          : t('refusedSize', { size: size.format((media.maxBytes ?? 0) / 1024 ** 2) })
      return
    }
    refused = undefined
    const content = new Uint8Array(await file.arrayBuffer())
    form.files = [...form.files, { path, content }]
    onchange(mediaAddress(path, media))
  }

  const target = $derived(
    field.type === 'reference'
      ? site.contents.find(
          (each) => each.name === field.options.collection && each.type === 'collection',
        )
      : undefined,
  )
  const linked = $derived.by(() => {
    if (target?.type !== 'collection') return []
    const template = typeof field.options.value === 'string' ? field.options.value : '{path}'
    const rows = rowsOf(target, entriesIn(target, site.content.paths()), (path) =>
      site.content.textAt(path),
    )
    return rows.map((row) => ({
      label: row.title,
      value: template.replace(/\{(?:fields\.)?([^}]+)\}/g, (_, name: string) =>
        name === 'path'
          ? row.path
          : name === 'name'
            ? row.path.split('/').pop()!
            : String(shownValue(row.values, name, target) ?? ''),
      ),
    }))
  })
  $effect(() => {
    if (target?.type !== 'collection') return
    const paths = entriesIn(target, site.content.paths()).map((entry) => listedFile(target, entry))
    if (paths.some((path) => site.content.textAt(path) === undefined))
      site.load(paths).catch(sayFailure)
  })
  let query = $state('')
  const choices = $derived.by(() => {
    if (field.type === 'select')
      return choicesOf(field).map((each, i) => ({
        value: String(i),
        label: each.label,
        own: each.value,
      }))
    return linked
      .filter(
        ({ label, value: own }) =>
          own === value || label.toLowerCase().includes(query.trim().toLowerCase()),
      )
      .map((each) => ({ ...each, own: each.value }))
  })
  const chosen = $derived(choices.find(({ own }) => own === value)?.value ?? '')
</script>

{#snippet about()}
  {#if field.description}<p class="note" id="{uid}-about">{field.description}</p>{/if}
  {#if problem}<p class="failure" id="{uid}-problem">{problem}</p>{/if}
{/snippet}
{#snippet name()}
  {field.label}{#if field.required}<span class="note"> {t('required')}</span>{/if}
{/snippet}

{#if field.hidden}
  <!-- the site's own -->
{:else if field.list && !locked}
  <fieldset data-at={at} tabindex="-1">
    <legend>{@render name()}</legend>
    {#each items as item, i (i)}
      <div class="item" role="group" aria-label={t('item', { label: field.label, n: i + 1 })}>
        <Self
          {form}
          field={{
            ...single,
            label:
              field.type === 'object' ? String(i + 1) : t('item', { label: field.label, n: i + 1 }),
          }}
          value={item}
          at="{at}[{i}]"
          onchange={(next) => onchange(items.map((each, k) => (k === i ? next : each)))}
        />
        <div class="tools">
          <button type="button" class="button" disabled={i === 0} onclick={() => move(i, -1)}
            >{t('moveUp')}</button
          >
          <button
            type="button"
            class="button"
            disabled={i === items.length - 1}
            onclick={() => move(i, 1)}>{t('moveDown')}</button
          >
          <button
            type="button"
            class="button"
            onclick={() => onchange(items.filter((_, k) => k !== i))}>{t('removeItem')}</button
          >
        </div>
      </div>
    {/each}
    <button type="button" class="button" onclick={() => onchange([...items, empty()])}
      >{t('addItem')}</button
    >
    {@render about()}
  </fieldset>
{:else if field.type === 'object' && !locked}
  <fieldset data-at={at} tabindex="-1">
    <legend>{@render name()}</legend>
    {#each field.fields as inner (inner.name)}
      <Self
        {form}
        field={inner}
        value={isData(value) ? value[inner.name] : undefined}
        at="{at}.{inner.name}"
        onchange={(next) =>
          onchange({ ...(isData(value) ? value : ({} as Data)), [inner.name]: next })}
      />
    {/each}
    {@render about()}
  </fieldset>
{:else}
  <div class="field" data-at={at}>
    <label for="{uid}-input" id="{uid}-label">{@render name()}</label>
    {#if locked}
      <output id="{uid}-input">{text}</output>
      <p class="note">{t('cannotChange')}</p>
    {:else if field.type === 'boolean'}
      <input
        {...common}
        type="checkbox"
        role="switch"
        checked={value === true}
        onchange={(event) => onchange(event.currentTarget.checked)}
      />
    {:else if field.type === 'number'}
      <input
        {...common}
        type="number"
        step="any"
        {value}
        oninput={({ currentTarget: { value: said, valueAsNumber } }) =>
          onchange(said ? valueAsNumber : undefined)}
      />
    {:else if field.type === 'date' && plainDate}
      <DateField
        value={shownDate ?? ''}
        lang={currentLang()}
        label={field.label}
        labels={{
          choose: t('chooseDate'),
          previousMonth: t('previousMonth'),
          nextMonth: t('nextMonth'),
        }}
        required={field.required}
        onchange={(day) => onchange(day ? writeDate(day, format!) : '')}
      />
    {:else if field.type === 'select' || field.type === 'reference'}
      {#if linked.length > 10}
        <input
          type="search"
          bind:value={query}
          placeholder={t('search')}
          aria-label="{field.label}: {t('search')}"
        />
      {/if}
      <Select
        {...common}
        labelledby="{uid}-label"
        value={chosen}
        options={[
          ...(chosen && field.required
            ? []
            : [{ value: '', label: chosen || !text ? t('none') : text }]),
          ...choices,
        ]}
        onchange={(event) =>
          onchange(choices.find((each) => each.value === event.currentTarget.value)?.own ?? '')}
      />
    {:else if field.type === 'image' || field.type === 'file'}
      {#if text}
        {#await site.picture(text, form.files) then address}
          {#if address && field.type === 'image'}<img src={address} alt="" />{/if}
        {/await}
        <output>{text}</output>
      {/if}
      <div class="tools">
        {#if media}
          <label class="button">
            {t('upload')}
            <input
              {...common}
              class="file"
              type="file"
              accept={media.extensions?.map((each) => `.${each}`).join()}
              onchange={(event) => {
                void upload(event.currentTarget.files?.[0])
                event.currentTarget.value = ''
              }}
            />
          </label>
        {/if}
        {#if text}
          <button type="button" class="button" onclick={() => onchange('')}
            >{t('removeItem')}</button
          >
        {/if}
      </div>
    {:else if field.type === 'rich-text'}
      {#await import('./RichText.svelte')}
        <p class="note">{t('opening')}</p>
      {:then { default: RichText }}
        <RichText
          {form}
          value={text}
          label={field.label}
          attributes={{
            id: `${uid}-input`,
            ...(described ? { 'aria-describedby': described } : {}),
          }}
          choose={undefined}
          {onchange}
        />
      {:catch error}
        <p class="failure">{t('failed', { error: String(error) })}</p>
      {/await}
    {:else if field.type === 'text' || field.type === 'code'}
      <textarea
        {...common}
        class:code={field.type === 'code'}
        value={text}
        oninput={(event) => onchange(event.currentTarget.value)}></textarea>
    {:else}
      <div class="tools">
        <input
          {...common}
          type="text"
          value={text}
          placeholder={format ? writeDate(localNow(), format) : undefined}
          oninput={(event) => onchange(event.currentTarget.value)}
        />
        {#if field.type === 'color'}
          <ColorDropdown
            label={t('chooseColor')}
            value={text || '#000000'}
            onPick={(hex) => onchange(hex ?? '')}
          />
        {/if}
      </div>
    {/if}
    {@render about()}
  </div>
{/if}

<style>
  .field,
  fieldset {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    margin: 0;
  }
  fieldset {
    gap: var(--space-4);
    padding: var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }
  label,
  legend {
    font-weight: 500;
  }
  legend {
    padding: 0 var(--space-2);
  }
  p {
    margin: 0;
  }
  .item {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-bottom: var(--space-4);
    border-bottom: 1px solid var(--border);
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }
  .tools > input[type='text'] {
    flex: 1;
  }
  textarea {
    field-sizing: content;
    min-height: 72px;
    max-height: 60vh;
    resize: vertical;
    line-height: 1.5;
  }
  .code {
    font-family: var(--font-mono);
  }
  img {
    align-self: flex-start;
    max-width: 240px;
    max-height: 160px;
    border-radius: var(--radius-md);
  }
  output {
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
  input[type='checkbox'] {
    align-self: flex-start;
    width: 18px;
    height: 18px;
    margin: 0;
  }
  .button:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .file {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
</style>
