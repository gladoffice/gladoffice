<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { LANGS } from '@gladoffice/i18n'
  import { blobToDataUrl } from '@gladoffice/platform/base64'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import {
    cleanForm,
    keepSite,
    siteAddress,
    SITE_DESCRIPTION_MAX,
    SITE_TITLE_MAX,
    type SiteSettings,
    type StandardPages,
  } from '../../site/settings'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
  import Modal from '../ui/Modal.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { ui } from '../uiState.svelte'

  /** File › Website settings… (docs/spec/editors/website-app.md, Website settings). */
  const open = $derived(ui.dialog === 'site-settings')
  const uid = $props.id()
  const close = () => (ui.dialog = null)

  let title = $state('')
  let description = $state('')
  let shareImage = $state<string | undefined>()
  let favicon = $state<string | undefined>()
  let lang = $state('')
  let formAction = $state('')
  let formMethod = $state<'post' | 'get'>('post')
  let formError = $state(false)
  let url = $state('')
  let urlError = $state(false)
  let standardPages = $state.raw<StandardPages>()

  // each opening starts from what the document keeps
  $effect.pre(() => {
    if (!open) return
    untrack(() => {
      const site = editor.doc.site ?? {}
      title = site.title ?? ''
      description = site.description ?? ''
      shareImage = site.shareImage
      favicon = site.favicon
      lang = site.lang ?? ''
      formAction = site.form?.action ?? ''
      formMethod = site.form?.method ?? 'post'
      formError = false
      url = site.url ?? ''
      urlError = false
      standardPages = site.standardPages
    })
  })

  /** the selected picture element's picture, offered as the share picture */
  const selected = $derived.by(() => {
    const el = editor.selectedElements[0]
    return editor.selectedElements.length === 1 && el?.type === 'image' && el.src
      ? el.src
      : undefined
  })

  const names = $derived(new Intl.DisplayNames([locale.current], { type: 'language' }))
  const languages = $derived(LANGS.map((tag) => ({ tag, name: names.of(tag) ?? tag })))

  async function choose(input: HTMLInputElement, set: (src: string) => void) {
    const file = input.files?.[0]
    input.value = ''
    if (file) set(await blobToDataUrl(file))
  }

  /** a mailto: address always posts (as text) */
  const mail = $derived(formAction.trim().toLowerCase().startsWith('mailto:'))

  const save = () => {
    const address = url.trim() ? siteAddress(url) : undefined
    urlError = address === null
    if (address === null) return
    const form = formAction.trim()
      ? cleanForm({ action: formAction, method: formMethod })
      : undefined
    formError = !!formAction.trim() && !form
    if (formError) return
    const next: SiteSettings = {
      title,
      description,
      shareImage,
      favicon,
      lang,
      url: address,
      form,
      standardPages,
      publish: editor.doc.site?.publish,
    }
    editor.mapDocument((d) => {
      d.site = next
      keepSite(d)
    })
    close()
  }
</script>

{#snippet picture(
  label: string,
  key: string,
  src: string | undefined,
  set: (src: string | undefined) => void,
  empty?: string,
)}
  <div class="field" data-site-picture={key}>
    <span class="label">{label}</span>
    <div class="picture-row">
      {#if src}
        <img class="thumb" {src} alt={label} />
      {:else if empty}
        <span class="empty">{empty}</span>
      {/if}
      <label class="button">
        {t('Choose picture…')}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/x-icon"
          class="file"
          onchange={(e) => void choose(e.currentTarget, set)}
        />
      </label>
      {#if key === 'share' && selected && selected !== src}
        <button type="button" class="button" onclick={() => set(selected)}>
          {t('Use selected picture')}
        </button>
      {/if}
      {#if src}
        <button type="button" class="button" onclick={() => set(undefined)}>{t('Remove')}</button>
      {/if}
    </div>
  </div>
{/snippet}

<Modal {open} onClose={close} title={t('Website settings')}>
  <div class="site-settings" data-site-settings>
    <label class="field">
      <span class="label">{t('Site title')}</span>
      <input
        bind:value={title}
        maxlength={SITE_TITLE_MAX}
        placeholder={editor.doc.name}
        data-site-title
      />
    </label>
    <div class="field">
      <label class="label" for="{uid}-url">{t('Site address')}</label>
      <input
        id="{uid}-url"
        bind:value={url}
        type="url"
        placeholder="https://example.com"
        aria-invalid={urlError || undefined}
        aria-describedby={urlError ? `${uid}-url-note` : undefined}
        data-site-url
      />
      {#if urlError}
        <span id="{uid}-url-note" class="note error"
          >{t('Enter an https:// or http:// address')}</span
        >
      {/if}
    </div>
    <label class="field">
      <span class="label">{t('Description')}</span>
      <textarea
        bind:value={description}
        maxlength={SITE_DESCRIPTION_MAX}
        rows="3"
        data-site-description></textarea>
    </label>
    {@render picture(
      t('Share picture'),
      'share',
      shareImage,
      (s) => (shareImage = s),
      t('First page'),
    )}
    {@render picture(t('Favicon'), 'favicon', favicon, (s) => (favicon = s))}
    <div class="field">
      <span class="label" id="{uid}-lang">{t('Language')}</span>
      <Select
        bind:value={lang}
        labelledby="{uid}-lang"
        data-site-lang=""
        options={[
          { value: '', label: t('Automatic') },
          ...languages.map((l) => ({ value: l.tag as string, label: l.name })),
          ...(lang && !languages.some((l) => l.tag === lang) ? [{ value: lang, label: lang }] : []),
        ]}
      />
    </div>
    <div class="field">
      <label class="label" for="{uid}-form">{t('Send forms to')}</label>
      <div class="form-row">
        <input
          id="{uid}-form"
          bind:value={formAction}
          type="url"
          placeholder="https://… / mailto:…"
          aria-invalid={formError || undefined}
          aria-describedby="{uid}-form-note"
          data-site-form-action
        />
        <Select
          bind:value={formMethod}
          options={[
            { value: 'post', label: 'POST' },
            { value: 'get', label: 'GET' },
          ]}
          disabled={mail || !formAction.trim()}
          aria-label={t('Method')}
          data-site-form-method=""
        />
      </div>
      <span id="{uid}-form-note" class="note" class:error={formError}>
        {formError
          ? t('Enter an https:// or mailto: address')
          : t('Without an address the forms send nothing')}
      </span>
    </div>
    <LazyPart
      part={lazyParts.standardPages}
      value={standardPages}
      onChange={(value: StandardPages | undefined) => (standardPages = value)}
    />
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={close}>{t('Cancel')}</button>
      <button type="button" class="gladoffice-dialog-primary" data-site-save onclick={save}
        >{t('Save')}</button
      >
    </div>
  </div>
</Modal>

<style>
  .site-settings {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-500);
  }

  input:not(.file),
  textarea {
    border-radius: 0.5rem;
    border: 1px solid var(--color-ink-200);
    background-color: var(--color-surface);
    color: var(--color-ink-800);
    padding: 0.375rem 0.5rem;
    font: inherit;
    font-size: 0.875rem;
  }

  textarea {
    resize: vertical;
  }

  .picture-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .thumb {
    height: 2.5rem;
    max-width: 5rem;
    border-radius: 0.25rem;
    border: 1px solid var(--color-ink-200);
    object-fit: cover;
  }

  .empty {
    font-size: 0.8125rem;
    color: var(--color-ink-500);
  }

  .button {
    display: inline-flex;
    align-items: center;
    height: 2rem;
    border-radius: 0.5rem;
    border: 1px solid var(--color-ink-200);
    background-color: var(--color-surface);
    color: var(--color-ink-800);
    padding-inline: 0.625rem;
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .button:hover {
    background-color: var(--color-ink-50);
  }

  .button:focus-within,
  .button:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: 1px;
  }

  .form-row {
    display: flex;
    gap: 0.5rem;
  }

  .form-row input {
    flex: 1;
    min-width: 0;
  }

  .note {
    font-size: 0.75rem;
    color: var(--color-ink-500);
  }

  .note.error {
    color: var(--color-danger);
  }

  .file {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }
</style>
