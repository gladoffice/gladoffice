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
  import { entriesIn, shownValue } from '@gladoffice/site-content/files'
  import { listedFile, rowsOf } from '@gladoffice/site-content/list'
  import { choicesOf } from '@gladoffice/site-content/validate'
  import { isComposing } from '@gladoffice/ui/composing'
  import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
  import { modal } from '@gladoffice/ui/modal'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import DateField from '@gladoffice/ui/svelte/DateField.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { ImagePlus, X } from 'lucide'
  import { tick } from 'svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import type { EntryForm } from './entry.svelte'
  import Self from './FieldInput.svelte'
  import Pictures from './Pictures.svelte'
  import type { ToolPlaces } from './RichText.svelte'
  import { sayFailure } from './site.svelte'
  import { t, type ContentKey } from './strings'

  /** One field of an entry, or one value of a list (docs/spec/site-content.md, 1, C) */
  let {
    form,
    field,
    value,
    at,
    as,
    places,
    onchange,
  }: {
    form: EntryForm
    field: Field
    value: unknown
    /** its place, as a problem names it */
    at: string
    /** its part of a page to write on, where it needs no label to be seen */
    as?: 'title' | 'cover' | 'alt' | 'text'
    /** where the tools of the text stand */
    places?: ToolPlaces
    onchange: (value: unknown) => void
  } = $props()

  const uid = $props.id()
  const { site } = $derived(form)
  const items = $derived(Array.isArray(value) ? (value as unknown[]) : [])
  const locked = $derived(field.type === 'other' || field.readonly)
  const text = $derived(
    value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value),
  )

  /** a list of words is one field with each word in a box of its own */
  const words = $derived(
    !!field.list &&
      field.type === 'string' &&
      !locked &&
      items.every((each) => typeof each === 'string'),
  )
  let word = $state('')
  function addWord() {
    // several at once when they were pasted, or typed with a comma of another script
    const added = word.split(/[,，،、]/).flatMap((each) => each.trim() || [])
    word = ''
    if (added.length) onchange([...items, ...added])
  }
  // what stands in the box is a word too for a save
  const flushWord = async () => addWord()
  $effect(() => {
    if (!words) return
    form.pending.add(flushWord)
    return () => {
      addWord()
      form.pending.delete(flushWord)
    }
  })
  let chips = $state<HTMLElement>()
  async function moveWord(event: KeyboardEvent, i: number) {
    const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!way) return
    event.preventDefault()
    const to = i + (getComputedStyle(chips!).direction === 'rtl' ? -way : way)
    if (to < 0 || to >= items.length) return
    move(i, to - i)
    await tick()
    chips?.querySelectorAll('button')[to]?.focus()
  }

  const problem = $derived.by(() => {
    const found = form.problems.find(
      (each) => each.at === at || (words && each.at.startsWith(`${at}[`)),
    )
    if (!found) return undefined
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
    'aria-describedby': described,
    'aria-invalid': problem ? true : undefined,
    'aria-required': field.required || undefined,
  })
  const format = $derived(field.type === 'date' ? dateFormat(field) : undefined)
  const shownDate = $derived(format ? readDate(text, format)?.slice(0, 10) : undefined)
  const plainDate = $derived(!!format && !format.includes('HH') && (!text || !!shownDate))

  let typed = $state('')
  /** what is being typed stays as it is: "1.0" on the way to "1.05" is not made "1" */
  const shownNumber = $derived(
    Number.isNaN(value) ? '' : typed && Number(typed) === value ? typed : value,
  )

  const single = $derived.by((): Field => {
    const { list: _list, label: _label, description: _description, default: _own, ...rest } = field
    return { ...rest, label: '' }
  })
  function move(i: number, by: number) {
    const next = [...items]
    next.splice(i + by, 0, ...next.splice(i, 1))
    onchange(next)
  }
  /** the items stay where they are and get each other's values: the focus goes with the value */
  async function moveItem(i: number, by: -1 | 1, button: HTMLElement) {
    move(i, by)
    await tick()
    const item = button.closest('.item')
    const moved = by < 0 ? item?.previousElementSibling : item?.nextElementSibling
    const [up, down] = moved?.querySelectorAll<HTMLButtonElement>(':scope > .tools button') ?? []
    ;(by < 0 ? [up, down] : [down, up]).find((each) => each?.disabled === false)?.focus()
  }
  /** a held Enter presses again and again, and at the end the focus is on the way back */
  const onePress = (event: KeyboardEvent) =>
    event.repeat && event.key === 'Enter' && event.preventDefault()
  const empty = () =>
    newValues([{ ...single, name: 'one' }], localNow()).one ??
    (field.type === 'boolean' ? false : '')

  const media = $derived(
    field.type === 'image' || field.type === 'file' || field.type === 'rich-text'
      ? mediaFor(site.config, field.type === 'rich-text' ? { ...field, type: 'image' } : field)
      : undefined,
  )
  /** gets the address the open library gives, or none */
  let picked = $state.raw<(address?: string) => void>()
  const choose = () =>
    new Promise<string | undefined>((resolve) => {
      picked = (address) => {
        picked = undefined
        resolve(address)
      }
    })
  async function pick() {
    const address = await choose()
    if (address) onchange(address)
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
      own: template.replace(/\{(?:fields\.)?([^}]+)\}/g, (_, name: string) =>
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
      return choicesOf(field).map(({ label, value: own }, i) => ({ value: String(i), label, own }))
    const asked = query.trim().toLowerCase()
    return linked
      .map(({ label, own }) => ({ value: own, label, own }))
      .filter(({ label, own }) => own === value || label.toLowerCase().includes(asked))
  })
  const chosen = $derived(choices.find(({ own }) => own === value)?.value ?? '')
</script>

{#snippet about()}
  {#if field.description}<p class="note" id="{uid}-about">{field.description}</p>{/if}
  {#if problem}<p class="failure" id="{uid}-problem">{problem}</p>{/if}
{/snippet}
{#snippet name()}
  {field.label}
  {#if field.required}<span class="note">{t('required')}</span>{/if}
{/snippet}

{#snippet richText()}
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
      choose={media && choose}
      upload={media && ((file) => site.upload(media, form, file))}
      {places}
      {onchange}
    />
  {:catch error}
    <p class="failure">{t('failed', { error: String(error) })}</p>
  {/await}
{/snippet}

{#if field.hidden}
  <!-- the site's own -->
{:else if as === 'title'}
  <div data-at={at}>
    <textarea
      class="title"
      rows="1"
      aria-label={field.label}
      placeholder={field.label}
      {...common}
      value={text}
      onkeydown={(event) => {
        if (event.key !== 'Enter' || isComposing(event)) return
        event.preventDefault()
        document.querySelector<HTMLElement>('[data-content-entry] .ProseMirror')?.focus()
      }}
      oninput={(event) => onchange(event.currentTarget.value.replace(/\s*\n\s*/g, ' '))}></textarea>
    {@render about()}
  </div>
{:else if as === 'cover'}
  <div class="cover" data-at={at}>
    {#if text}
      <figure>
        {#await site.picture(text, form.files) then address}
          {#if address}<img src={address} alt="" />{:else}<output><bdi>{text}</bdi></output>{/if}
        {/await}
        <div class="over">
          {#if media}
            <button type="button" class="button" onclick={() => void pick()} data-content-cover
              >{t('changePicture')}</button
            >
          {/if}
          <button type="button" class="button" onclick={() => onchange('')}
            >{t('removeItem')}</button
          >
        </div>
      </figure>
    {:else if media}
      <button
        type="button"
        class="nocover"
        aria-describedby={described}
        onclick={() => void pick()}
        data-content-cover
        ><Icon icon={ImagePlus} size={20} strokeWidth={1.75} />{t('addCover')}</button
      >
    {/if}
    {@render about()}
  </div>
{:else if as === 'alt'}
  <div data-at={at}>
    <input
      class="alt"
      type="text"
      aria-label={field.label}
      placeholder={t('describePicture')}
      {...common}
      value={text}
      oninput={(event) => onchange(event.currentTarget.value)}
    />
    {@render about()}
  </div>
{:else if as === 'text'}
  <div data-at={at}>
    {@render richText()}
    {@render about()}
  </div>
{:else if words}
  <div class="field" data-at={at}>
    <label for="{uid}-input">{@render name()}</label>
    <div class="chips" bind:this={chips}>
      {#each items as item, i (i)}
        <span data-at="{at}[{i}]"
          ><bdi>{item}</bdi><button
            type="button"
            aria-label={t('removeWord', { word: String(item) })}
            title={t('removeWordHint')}
            aria-keyshortcuts="ArrowLeft ArrowRight"
            onkeydown={(event) => void moveWord(event, i)}
            onclick={() => {
              onchange(items.filter((_, k) => k !== i))
              chips?.querySelector('input')?.focus()
            }}><Icon icon={X} size={13} /></button
          ></span
        >
      {/each}
      <input
        id="{uid}-input"
        {...common}
        type="text"
        placeholder={t('addWord')}
        bind:value={word}
        onblur={addWord}
        onkeydown={(event) => {
          if (isComposing(event)) return
          if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault()
            addWord()
          } else if (event.key === 'Backspace' && !word && items.length)
            onchange(items.slice(0, -1))
        }}
      />
    </div>
    {@render about()}
  </div>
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
          <button
            type="button"
            class="button"
            disabled={i === 0}
            onkeydown={onePress}
            onclick={(event) => void moveItem(i, -1, event.currentTarget)}>{t('moveUp')}</button
          >
          <button
            type="button"
            class="button"
            disabled={i === items.length - 1}
            onkeydown={onePress}
            onclick={(event) => void moveItem(i, 1, event.currentTarget)}>{t('moveDown')}</button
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
        id="{uid}-input"
        {...common}
        type="checkbox"
        role="switch"
        checked={value === true}
        onchange={(event) => onchange(event.currentTarget.checked)}
      />
    {:else if field.type === 'number'}
      <input
        id="{uid}-input"
        {...common}
        type="number"
        step="any"
        value={shownNumber}
        oninput={({ currentTarget: { value: said, valueAsNumber, validity } }) => {
          typed = said
          // the box says '' for "4-" too: no number is a problem, not an empty field
          onchange(said || validity.badInput ? valueAsNumber : undefined)
        }}
      />
    {:else if field.type === 'date' && plainDate}
      <DateField
        id="{uid}-input"
        {...common}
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
        id="{uid}-input"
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
        <output><bdi>{text}</bdi></output>
      {/if}
      <div class="tools">
        {#if media}
          <button
            id="{uid}-input"
            aria-describedby={described}
            type="button"
            class="button"
            onclick={() => void pick()}>{t('choose')}</button
          >
          <button
            type="button"
            class="button"
            onclick={async () => {
              const address = await site.upload(media, form)
              if (address) onchange(address)
            }}>{t('upload')}</button
          >
        {/if}
        {#if text}
          <button type="button" class="button" onclick={() => onchange('')}
            >{t('removeItem')}</button
          >
        {/if}
      </div>
    {:else if field.type === 'rich-text'}
      {@render richText()}
    {:else if field.type === 'text' || field.type === 'code'}
      <textarea
        id="{uid}-input"
        {...common}
        class:code={field.type === 'code'}
        value={text}
        oninput={(event) => onchange(event.currentTarget.value)}></textarea>
    {:else}
      <div class="tools">
        <input
          id="{uid}-input"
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
{#if picked && media}
  <dialog
    use:modal={() => picked?.()}
    {@attach dialogFrameStyles}
    class="gladoffice-dialog"
    aria-label={media.label}
  >
    <Pictures {site} {media} {form} onpick={picked} />
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={() => picked?.()}>{t('cancel')}</button>
    </div>
  </dialog>
{/if}

<style>
  dialog {
    width: min(860px, calc(100vw - 32px));
    max-height: calc(100dvh - 32px);
    overflow: auto;
  }
  .title {
    display: block;
    width: 100%;
    min-height: 0;
    padding: 0;
    overflow: hidden;
    border: 0;
    background: none;
    font-size: 42px;
    font-weight: 700;
    letter-spacing: -0.028em;
    line-height: 1.12;
    resize: none;
  }
  .title:focus {
    outline: none;
  }
  .cover {
    margin-top: 28px;
  }
  figure {
    position: relative;
    margin: 0;
  }
  figure img {
    display: block;
    width: 100%;
    max-width: none;
    max-height: none;
    aspect-ratio: 16 / 9;
    border-radius: var(--radius-lg);
    object-fit: cover;
  }
  figure output {
    display: block;
    padding: var(--space-6);
    border-radius: var(--radius-lg);
    background: var(--surface-subtle);
  }
  .over {
    position: absolute;
    top: var(--space-4);
    display: flex;
    gap: var(--space-3);
    inset-inline-end: var(--space-4);
  }
  .alt {
    width: 100%;
    margin-top: var(--space-3);
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-secondary);
    font-size: 13px;
  }
  .nocover {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    width: 100%;
    height: 96px;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text-secondary);
  }
  .nocover:hover {
    background: var(--hover);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    box-sizing: border-box;
    min-height: 36px;
    padding: 4px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
  }
  .chips span {
    display: inline-flex;
    align-items: center;
    min-height: 26px;
    padding-inline-start: 9px;
    border-radius: var(--radius-sm);
    background: var(--bg-hover-strong);
    font-size: 13px;
    overflow-wrap: anywhere;
  }
  .chips button {
    display: grid;
    width: 24px;
    height: 26px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-secondary);
    place-items: center;
  }
  .chips input[type='text'] {
    flex: 1;
    width: 0;
    min-width: 72px;
    min-height: 26px;
    padding: 0 6px;
    border: 0;
    background: none;
  }
  @media (max-width: 760px) {
    .title {
      font-size: 32px;
    }
    .cover {
      margin-top: 20px;
    }
    .chips span,
    .chips button {
      min-height: 36px;
      min-width: 36px;
    }
  }
  fieldset {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
    margin: 0;
    padding: var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }
  legend {
    padding: 0 var(--space-2);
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
    min-width: 0;
  }
  textarea {
    field-sizing: content;
    min-height: 72px;
    max-height: 60vh;
    resize: vertical;
    line-height: 1.5;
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
</style>
