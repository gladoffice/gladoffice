<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Collection, SingleFile } from '@gladoffice/site-content/config'
  import { isData, type Data } from '@gladoffice/site-content/data'
  import { localeOf, primaryField, shownValue } from '@gladoffice/site-content/files'
  import { letterKey } from '@gladoffice/ui/letter-key'
  import { inModal } from '@gladoffice/ui/modal'
  import { tick, untrack } from 'svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import Conflict from './Conflict.svelte'
  import { EntryForm } from './entry.svelte'
  import FieldInput from './FieldInput.svelte'
  import { addressOf, failureText, sayFailure, type Site } from './site.svelte'
  import { t } from './strings'

  /** An entry or a single file (docs/spec/site-content.md, 1, C) */
  let {
    site,
    content,
    path,
    from,
  }: {
    site: Site
    content: Collection | SingleFile
    path: string
    from: string | undefined
  } = $props()

  const form = untrack(() => new EntryForm(site, content, path, from))
  let failure = $state<string>()
  let ready = $state(false)
  let preview = $state(false)
  const previews = $derived(
    content.type === 'collection' &&
      site.content.paths().some((each) => `/${each}`.endsWith('/src/styles/article.css')),
  )
  let element = $state<HTMLElement>()
  form.open().then(
    () => (ready = true),
    (error) => (failure = failureText(error)),
  )

  const address = (entry?: string) =>
    addressOf({ ...site.place, at: content.name, ...(entry === undefined ? {} : { entry }) })
  const primary = $derived(content.type === 'collection' ? primaryField(content) : undefined)
  const title = $derived(
    (primary && String(shownValue(form.values, primary, content) ?? '')) ||
      (form.path ? form.path.split('/').pop()! : t('newEntry')),
  )
  const heading = $derived(content.type === 'file' ? content.label : title)
  const { locales } = $derived(content)
  const language = $derived(
    locales?.scheme === 'fields'
      ? form.code
      : (localeOf(form.path, content).code ?? locales?.default),
  )

  const time = (at: number) =>
    new Intl.DateTimeFormat(currentLang(), { dateStyle: 'medium', timeStyle: 'short' }).format(at)

  $effect(() => {
    if (!ready) return
    void [form.values, form.text, form.files, form.dirty]
    untrack(() => form.keepDraft())
  })
  // the page may go at any moment: what still waits is written
  async function flush() {
    if (!ready) return
    await form.settle()
    form.keepDraft()
    await site.drafts.flush().catch(() => {})
  }
  let left = false
  $effect(() => () => {
    left = true
    site.left = form.path
    site.leaving = flush()
  })
  async function show(code: string) {
    await form.settle()
    form.code = code
  }

  const save = () => finish(() => form.save())
  const open = $derived(ready && !form.missing && !form.gone && content.format !== 'other')
  async function finish(run: () => Promise<string | undefined>) {
    if (!open) return
    const saved = await run()
    if (left) return
    // the form of a new entry goes on under its own address
    if (saved && !path) history.replaceState(history.state, '', address(saved))
    if (!form.problems.length) return
    // the language of a field with several is a tab
    const [first] = form.problems
    const code = locales?.codes.find((each) => first!.at.split('.').includes(each.code))?.code
    if (locales?.scheme === 'fields' && code) await show(code)
    await tick()
    const places = element?.querySelectorAll<HTMLElement>('[data-at]') ?? []
    const place = [...places].find((each) => each.dataset.at === first!.at)
    const input = place?.querySelector<HTMLElement>('input, textarea, button, [contenteditable]')
    ;(input ?? place)?.focus()
  }
</script>

<svelte:window
  onkeydowncapture={(event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
    if (letterKey(event) !== 's' || inModal(event)) return
    event.preventDefault()
    event.stopPropagation()
    void save()
  }}
/>
<svelte:document onvisibilitychange={() => document.hidden && void flush()} />

<header>
  <a
    class="button"
    href={content.type === 'file' ? addressOf(site.place) : address()}
    data-content-back>{t('back')}</a
  >
  <h1 tabindex="-1"><bdi>{heading}</bdi></h1>
  {#if open}
    <span class="note" role="status" data-content-state>
      {form.problems.length
        ? t('attention', { n: form.problems.length })
        : form.saving
          ? t('saving')
          : form.dirty
            ? t('unsaved')
            : form.isNew
              ? ''
              : t('savedState')}
    </span>
    {#if previews && form.text === undefined}
      <button
        type="button"
        class="button"
        aria-pressed={preview}
        onclick={() => (preview = !preview)}
        data-content-preview-switch>{t('preview')}</button
      >
    {/if}
    <button
      type="button"
      class="button primary"
      disabled={form.saving || (!form.dirty && !form.isNew)}
      onclick={() => void save()}
      data-content-save>{t('save')}</button
    >
  {/if}
</header>
{#if locales && (form.path || locales.scheme === 'fields')}
  <nav class="tabs" aria-label={t('languages')}>
    {#each locales.codes as { code, label } (code)}
      {#if locales.scheme === 'fields'}
        <button
          type="button"
          class="button"
          aria-pressed={code === language}
          onclick={() => void show(code)}>{label}</button
        >
      {:else}
        <a
          class="button"
          href={address(form.pathIn(code))}
          aria-current={code === language ? 'page' : undefined}>{label}</a
        >
      {/if}
    {/each}
  </nav>
{/if}
{#if failure || form.gone}
  <p class="failure" role="alert">{failure ?? t('gone')}</p>
{:else if !ready}
  <p role="status">{t('opening')}</p>
{:else if form.missing}
  <p>
    {t('noVersion', {
      language: locales!.codes.find(({ code }) => code === language)?.label ?? '',
    })}
    <button
      type="button"
      class="button"
      onclick={() => void form.create().catch(sayFailure)}
      data-content-create>{t('createIt')}</button
    >
  </p>
{:else}
  <div class="both" class:preview={preview && form.text === undefined}>
    <div class="form" bind:this={element} data-content-entry>
      {#if form.draftAt !== undefined}
        <p class="draft" data-content-draft>
          {t('draftFrom', { time: time(form.draftAt) })}
          <button type="button" class="button" onclick={() => void form.discard().catch(sayFailure)}
            >{t('discard')}</button
          >
        </p>
      {/if}
      {#each form.asides as draft (draft.entry)}
        <p class="draft" data-content-aside>
          {t('draftFrom', { time: time(draft.at) })}
          <button type="button" class="button" onclick={() => void form.bringBack(draft)}
            >{t('undo')}</button
          >
          <button type="button" class="button" onclick={() => form.dropAside(draft)}
            >{t('discard')}</button
          >
        </p>
      {/each}
      {#if form.mistake}
        <p class="failure" role="alert">{t('mistake', { reason: form.mistake })}</p>
      {/if}
      {#if content.format === 'other'}<p class="note">{t('notWritten')}</p>{/if}
      {#if form.text !== undefined}
        <textarea
          class="whole code"
          aria-label={heading}
          bind:value={form.text}
          readonly={content.format === 'other'}
          spellcheck="false"></textarea>
      {:else}
        {#each form.fields as field (field.name)}
          {@const own = field.name ? (form.values as Data)[field.name] : form.values}
          {#if field.localized && locales?.scheme === 'fields'}
            {#key form.code}
              <FieldInput
                {form}
                {field}
                value={isData(own) ? own[form.code] : undefined}
                at="{field.name}.{form.code}"
                onchange={(value) =>
                  form.change(field.name, { ...(isData(own) ? own : {}), [form.code]: value })}
              />
            {/key}
          {:else}
            <FieldInput
              {form}
              {field}
              value={own}
              at={field.name}
              onchange={(value) => form.change(field.name, value)}
            />
          {/if}
        {/each}
        {#if !form.path && content.type === 'collection' && content.filename.field}
          <label class="field">
            <span class="label">{t('fileName')}</span>
            <input bind:value={form.name} spellcheck="false" />
          </label>
        {/if}
      {/if}
    </div>
    {#if preview && form.text === undefined}
      <div class="shown">
        {#await import('./Preview.svelte') then { default: Preview }}<Preview {form} />{/await}
      </div>
    {/if}
  </div>
  {#if form.conflict}
    <Conflict
      {form}
      title={heading}
      onkeep={() => void finish(() => form.keepMine())}
      ondrop={() => {
        form.drop()
        location.replace(address())
      }}
    />
  {/if}
{/if}

<style>
  .both.preview {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: var(--space-5);
  }
  .shown {
    position: sticky;
    top: 0;
    height: calc(100dvh - 160px);
  }
  .form > :global(* + *) {
    margin-top: var(--space-5);
  }
  @media (max-width: 1000px) {
    .both.preview .form {
      display: none;
    }
  }
  nav,
  .draft {
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }
  .whole {
    min-height: 60vh;
  }
</style>
