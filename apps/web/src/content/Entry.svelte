<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Collection, SingleFile } from '@gladoffice/site-content/config'
  import { isData, type Data } from '@gladoffice/site-content/data'
  import { localeOf, primaryField, shownValue } from '@gladoffice/site-content/files'
  import { letterKey } from '@gladoffice/ui/letter-key'
  import { inModal } from '@gladoffice/ui/modal'
  import { tick, untrack } from 'svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import { EntryForm } from './entry.svelte'
  import FieldInput from './FieldInput.svelte'
  import { addressOf, failureText, type Site } from './site.svelte'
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
      (path ? path.split('/').pop()! : t('newEntry')),
  )
  const heading = $derived(content.type === 'file' ? content.label : title)
  const { locales } = $derived(content)
  const language = $derived(
    locales?.scheme === 'fields' ? form.code : (localeOf(path, content).code ?? locales?.default),
  )

  $effect(() => {
    if (!ready) return
    void [form.values, form.text, form.files, form.dirty]
    untrack(() => form.keepDraft())
  })
  // the page may go at any moment: what still waits is written
  async function flush() {
    if (!ready) return
    await Promise.all([...form.pending].map((each) => each()))
    form.keepDraft()
    await site.drafts.flush().catch(() => {})
  }
  $effect(() => () => void (site.leaving = flush()))

  async function save() {
    if (!ready || form.missing || form.gone || content.format === 'other') return
    const saved = await form.save()
    if (saved && saved !== path) location.replace(address(saved))
    if (!form.problems.length) return
    // the language of a field with several is a tab
    const [first] = form.problems
    const code = locales?.codes.find((each) => first!.at.split('.').includes(each.code))?.code
    if (locales?.scheme === 'fields' && code) form.code = code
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
  <h1 tabindex="-1">{heading}</h1>
  {#if ready && !form.missing && !form.gone && content.format !== 'other'}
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
    <button
      type="button"
      class="button primary"
      disabled={form.saving || (!form.dirty && !form.isNew)}
      onclick={() => void save()}
      data-content-save>{t('save')}</button
    >
  {/if}
</header>
{#if locales && path}
  <nav aria-label={t('languages')}>
    {#each locales.codes as { code, label } (code)}
      {#if locales.scheme === 'fields'}
        <button
          type="button"
          class="button"
          aria-pressed={code === language}
          onclick={() => (form.code = code)}>{label}</button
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
    <button type="button" class="button" onclick={() => void form.create()} data-content-create
      >{t('createIt')}</button
    >
  </p>
{:else}
  <div class="form" bind:this={element} data-content-entry>
    {#if form.draftAt !== undefined}
      <p class="draft" data-content-draft>
        {t('draftFrom', {
          time: new Intl.DateTimeFormat(currentLang(), {
            dateStyle: 'medium',
            timeStyle: 'short',
          }).format(form.draftAt),
        })}
        <button type="button" class="button" onclick={() => form.discard()}>{t('discard')}</button>
      </p>
    {/if}
    {#if form.mistake}
      <p class="failure" role="alert">{t('mistake', { reason: form.mistake })}</p>
    {/if}
    {#if content.format === 'other'}<p class="note">{t('notWritten')}</p>{/if}
    {#if form.text !== undefined}
      <textarea
        class="whole"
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
      {#if !path && content.type === 'collection' && content.filename.field}
        <label class="name">
          {t('fileName')}
          <input bind:value={form.name} spellcheck="false" />
        </label>
      {/if}
    {/if}
  </div>
{/if}

<style>
  header,
  nav {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
    margin-bottom: var(--space-5);
  }
  h1 {
    flex: 1 1 200px;
    min-width: 0;
    margin: 0;
    font-size: 20px;
    overflow-wrap: anywhere;
  }
  nav .button:is([aria-current], [aria-pressed='true']) {
    border-color: var(--accent);
    font-weight: 600;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    max-width: 760px;
  }
  .form p {
    margin: 0;
  }
  .draft {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }
  .name {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-weight: 500;
  }
  .whole {
    min-height: 60vh;
    font-family: var(--font-mono);
    line-height: 1.5;
  }
</style>
