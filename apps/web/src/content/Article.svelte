<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Collection, Field, SingleFile } from '@gladoffice/site-content/config'
  import { isData, type Data } from '@gladoffice/site-content/data'
  import { localeOf, primaryField, shownValue } from '@gladoffice/site-content/files'
  import { isArticles } from '@gladoffice/site-content/places'
  import { projectAt } from '@gladoffice/site-content/project'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import { letterKey } from '@gladoffice/ui/letter-key'
  import { inModal } from '@gladoffice/ui/modal'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { MenuBarAction } from '@gladoffice/ui/svelte/MenuBar.svelte'
  import MenuButton from '@gladoffice/ui/svelte/MenuButton.svelte'
  import {
    ArrowLeft,
    ChevronRight,
    Ellipsis,
    ExternalLink,
    Eye,
    SlidersHorizontal,
    X,
  } from 'lucide'
  import { tick, untrack } from 'svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import { notify } from '../lib/notices.svelte'
  import { EntryForm } from './entry.svelte'
  import FieldInput from './FieldInput.svelte'
  import { Publishing } from './publishing.svelte'
  import { addressOf, failureText, sayFailure, type Site } from './site.svelte'
  import Steps, { stepWords } from './Steps.svelte'
  import { stateNames, t } from './strings'

  /**
   * An article as a page to write on, with what else belongs to it at the side; an entry without a title
   * or a text, and a single file, as a form (docs/spec/site-content.md, 1, C)
   */
  let {
    site,
    content,
    path,
    from,
    draft,
  }: {
    site: Site
    content: Collection | SingleFile
    path: string
    from: string | undefined
    draft: string | undefined
  } = $props()

  const form = untrack(() => new EntryForm(site, content, path, from, draft))
  const { places } = form
  // the list begins anew after another page
  untrack(() => {
    if (content.type === 'file') site.list = undefined
  })
  let failure = $state<string>()
  let ready = $state(false)
  let preview = $state(false)
  let element = $state<HTMLElement>()
  form.open().then(
    async () => {
      ready = true
      if (form.path !== path) history.replaceState(history.state, '', address(form.path))
      await tick()
      const title = element?.querySelector<HTMLElement>('textarea.title')
      if (form.isNew && document.activeElement?.matches('h1, body')) title?.focus()
    },
    (error) => (failure = failureText(error)),
  )

  const address = (entry?: string) =>
    addressOf({ ...site.place, at: content.name, ...(entry === undefined ? {} : { entry }) })
  // one of the files that become articles goes back to them
  const back = untrack(() =>
    draft && site.adding?.rows.some(({ key }) => key === draft)
      ? addressOf({ ...site.place, at: content.name, add: '1' })
      : address(),
  )
  const primary = $derived(content.type === 'collection' ? primaryField(content) : undefined)
  const heading = $derived(
    content.type === 'file'
      ? content.label
      : (primary && String(shownValue(form.values, primary, content) ?? '')) ||
          (form.path
            ? form.path.split('/').pop()!
            : t(isArticles(content) ? 'newArticle' : 'untitled')),
  )
  const { locales } = $derived(content)
  const language = $derived(
    locales?.scheme === 'fields'
      ? form.code
      : (localeOf(form.path, content).code ?? locales?.default),
  )

  /** the fields that have no place on the page, short ones first */
  const paper = $derived(!!places.title && !!places.text && form.text === undefined)
  const side = $derived.by(() => {
    const placed = [places.draft, ...(paper ? [places.title, places.text, places.cover] : [])]
    const rest = form.fields.filter(
      (each) => !each.hidden && !placed.includes(each) && !(paper && each === places.alt),
    )
    if (!paper) return { short: rest, texts: [], others: [] }
    const short = rest.filter(({ type, list }) =>
      list ? type === 'string' : /^(?:string|date|select|reference|boolean)$/.test(type),
    )
    const texts = rest.filter(({ type, list }) => type === 'text' && !list)
    return {
      short: short.sort((a, b) => Number(b === places.date) - Number(a === places.date)),
      texts,
      others: rest.filter((each) => !short.includes(each) && !texts.includes(each)),
    }
  })
  /** a group is called by what is in it */
  const named = (fields: Field[]) => {
    const names = fields.map(({ label }) => label)
    return names.length > 3
      ? `${names.slice(0, 2).join(', ')}…`
      : new Intl.ListFormat(currentLang(), { type: 'conjunction' }).format(names)
  }
  const needed = (fields: Field[]) =>
    untrack(() =>
      fields.some(({ name, required }) => {
        const value = isData(form.values) ? form.values[name] : undefined
        return required && (value === undefined || value === null || value === '')
      }),
    )

  $effect(() => {
    if (!ready) return
    void [form.values, form.text, form.files, form.name, form.dirty]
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
    publishing?.stop()
    site.left = form.path
    site.leaving = flush()
  })
  async function show(code: string) {
    await form.settle()
    form.code = code
  }

  // how far the last save is on its way to the website
  let publishing = $state.raw<Publishing>()
  let steps = $state(false)
  let draftSaved = $state(false)
  const onSite = $derived(
    form.path && form.state !== 'draft' ? site.website.addressOf(form.path, content) : undefined,
  )

  const open = $derived(ready && !form.missing && !form.gone && content.format !== 'other')
  /** the buttons say whether the website shows it */
  const draftable = $derived(!!places.draft && form.text === undefined)
  const online = $derived(form.state === 'live' || form.state === 'changed')
  const publish = () => finish(() => form.save(draftable ? false : undefined))
  const saveDraft = () => finish(() => form.save(true))
  const save = () => (draftable && !online ? saveDraft() : publish())

  async function finish(run: () => Promise<string | undefined>) {
    if (!open || form.saving) return
    const from = document.activeElement as HTMLButtonElement | null
    const heading = element?.querySelector('h1')
    // the button goes off while it saves, and keepFocus would take the one beside it
    if (from?.matches('[data-content-save], [data-content-save-draft]')) heading?.focus()
    const saved = await run()
    await tick()
    if (!left && document.activeElement?.matches('body, h1'))
      (from?.isConnected && !from.disabled ? from : heading)?.focus()
    if (left) {
      const { repository } = site.place
      const href = `https://github.com/${repository}/commit/${form.saved}`
      if (saved && form.saved)
        notify(() => t('saved'), false, { label: () => t('seeCommit'), href })
      return
    }
    if (saved) {
      // the form of a new entry goes on under its own address
      if (!path) history.replaceState(history.state, '', address(saved))
      publishing?.stop()
      draftSaved = form.state === 'draft'
      publishing = form.saved && !draftSaved ? new Publishing(site, form.saved) : undefined
      steps = !!publishing
    }
    if (!form.problems.length) return
    preview = false
    // the language of a field with several is a tab
    const [first] = form.problems
    const code = locales?.codes.find((each) => first!.at.split('.').includes(each.code))?.code
    if (locales?.scheme === 'fields' && code) await show(code)
    await tick()
    const all = element?.querySelectorAll<HTMLElement>('[data-at]') ?? []
    const place = [...all].find((each) => each.dataset.at === first!.at)
    const folded = place?.closest('details')
    if (folded) folded.open = true
    if (narrow && place?.closest('aside')) settings = true
    await tick()
    const input = place?.querySelector<HTMLElement>('input, textarea, button, [contenteditable]')
    ;(input ?? place)?.focus()
  }

  async function discard() {
    if (!form.isNew) return void form.discard().catch(sayFailure)
    await form.settle()
    form.drop()
    location.replace(address())
  }

  let width = $state(1200)
  const narrow = $derived(width <= 1000)
  const phone = $derived(width <= 760)
  /** the settings lie over the page of a narrow window */
  let settings = $state(false)
  const sheet = $derived(settings && narrow)
  let settingsButton = $state<HTMLButtonElement>()
  async function openSettings(now: boolean) {
    settings = now
    await tick()
    if (now) element?.querySelector<HTMLElement>('aside button')?.focus()
    else settingsButton?.focus()
  }

  const previews = $derived(
    content.type === 'collection' &&
      form.text === undefined &&
      !!projectAt(site.content.paths(), content.path)?.design,
  )
  const rowIf = (shown: boolean, row: MenuBarAction) => (shown ? [row] : [])
  const more: MenuBarAction[] = $derived([
    ...rowIf(phone && previews, {
      label: t(preview ? 'goOnEditing' : 'preview'),
      run: () => (preview = !preview),
    }),
    ...rowIf(phone && draftable && !online, {
      label: t('saveDraft'),
      disabled: form.saving,
      run: () => void saveDraft(),
    }),
    ...rowIf(draftable && online, {
      label: t('takeOff'),
      disabled: form.saving,
      run: () => void saveDraft(),
      attrs: { 'data-content-take-off': '' },
    }),
    {
      label: t(form.isNew ? 'discardDraft' : 'discardChanges'),
      disabled: !form.dirty || form.saving,
      run: () => void discard(),
      attrs: { 'data-content-discard': '' },
    },
  ])

  const time = (at: number) =>
    new Intl.DateTimeFormat(currentLang(), { dateStyle: 'medium', timeStyle: 'short' }).format(at)
  const onGithub = (what: 'commit' | 'commits', name: string) =>
    `https://github.com/${site.place.repository}/${what}/${encodeURI(name)}`
  const mod = /Mac|iP(?:hone|ad)/.test(navigator.platform) ? '⌘' : 'Ctrl+'

  // where the tools of the text stand: the bar above the page, the source at the side
  let bar = $state<HTMLElement>()
  let source = $state<HTMLElement>()
</script>

<svelte:window
  bind:innerWidth={width}
  onkeydowncapture={(event) => {
    // an open calendar or list in the sheet closes alone
    const inner = (event.target as Element).closest?.('.date-field-pop, [aria-expanded="true"]')
    if (event.key === 'Escape' && sheet && !inner && !inModal(event)) void openSettings(false)
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
    if (letterKey(event) !== 's' || inModal(event)) return
    event.preventDefault()
    event.stopPropagation()
    void save()
  }}
/>
<svelte:document onvisibilitychange={() => document.hidden && void flush()} />

{#snippet one(field: Field, as?: 'title' | 'cover' | 'alt' | 'text')}
  {@const own = field.name ? (form.values as Data)[field.name] : form.values}
  {@const places = as === 'text' ? { bar, more: source } : undefined}
  {#if field.localized && locales?.scheme === 'fields'}
    {#key form.code}
      <FieldInput
        {form}
        {field}
        {as}
        {places}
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
      {as}
      {places}
      value={own}
      at={field.name}
      onchange={(value) => form.change(field.name, value)}
    />
  {/if}
{/snippet}

{#snippet group(fields: Field[])}
  {#if fields.length}
    <details class="part" open={needed(fields)}>
      <summary><Icon icon={ChevronRight} size={16} />{named(fields)}</summary>
      <div class="fields">
        {#each fields as field (field.name)}{@render one(field)}{/each}
      </div>
    </details>
  {/if}
{/snippet}

{#snippet file()}
  <details class="part" data-content-file>
    <summary
      ><Icon icon={ChevronRight} size={16} />{t(onSite ? 'addressAndFile' : 'fileGroup')}</summary
    >
    <div class="fields">
      {#if onSite}
        <p class="value"><span class="note">{t('address')}</span><bdi>{onSite}</bdi></p>
      {/if}
      {#if form.path}
        <p class="value"><span class="note">{t('file')}</span><bdi>{form.path}</bdi></p>
        {#if form.saved}
          <p class="value">
            <span class="note">{t('lastChange')}</span>
            <a href={onGithub('commit', form.saved)} target="_blank" rel="noopener noreferrer"
              >{form.saved.slice(0, 7)}</a
            >
          </p>
        {/if}
        <a href={site.onGithub(form.path)} target="_blank" rel="noopener noreferrer"
          >{t('onGithub')}</a
        >
        <a
          href={onGithub('commits', `${site.place.branch}/${form.path}`)}
          target="_blank"
          rel="noopener noreferrer">{t('earlierVersions')}</a
        >
      {:else if content.type === 'collection' && content.filename.field}
        <label class="field">
          <span class="label">{t('fileName')}</span>
          <input bind:value={form.name} spellcheck="false" />
        </label>
      {/if}
      <div bind:this={source}></div>
      <p class="note">{t('shortcuts', { mod })}</p>
    </div>
  </details>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div
  class="desk"
  class:settings={sheet}
  class:alone={!paper}
  class:preview
  bind:this={element}
  {@attach (node) => keepFocus(node)}
  onclick={(event) => event.target === event.currentTarget && sheet && void openSettings(false)}
  ondragover={(event) => event.dataTransfer?.types.includes('Files') && event.preventDefault()}
  ondrop={(event) => event.dataTransfer?.files.length && event.preventDefault()}
>
  <p class="visually-hidden" role="status" data-content-step-said>
    {publishing ? stepWords(publishing) : ''}
  </p>
  <header inert={sheet}>
    {#if content.type === 'collection'}
      <a
        class="button quiet back"
        href={back}
        aria-label={t('backTo', { name: content.label })}
        data-content-back><Icon icon={ArrowLeft} size={18} /><span>{content.label}</span></a
      >
    {/if}
    {#if open}
      <span
        class="state {form.problems.length ? 'wrong' : form.state}"
        role="status"
        data-content-state
        >{form.problems.length
          ? t('attention', { n: form.problems.length })
          : form.saving
            ? t('saving')
            : draftSaved && !form.dirty
              ? t('draftSaved')
              : t(stateNames[form.state])}</span
      >
      {#if publishing?.step === 'live' && onSite}
        <a class="seen" href={onSite} target="_blank" rel="noopener noreferrer" data-content-seen
          >{t('viewOnSite')}<Icon icon={ExternalLink} size={14} /></a
        >
      {/if}
      <span class="space"></span>
      {#if previews}
        <button
          type="button"
          class="button quiet wide"
          aria-pressed={preview}
          onclick={() => (preview = !preview)}
          data-content-preview-switch><Icon icon={Eye} size={18} />{t('preview')}</button
        >
      {/if}
      {#if draftable && !online}
        <button
          type="button"
          class="button wide"
          disabled={form.saving || (!form.dirty && !form.isNew)}
          onclick={() => void saveDraft()}
          data-content-save-draft>{t('saveDraft')}</button
        >
      {/if}
      <button
        type="button"
        class="button primary"
        disabled={form.saving || form.state === 'live'}
        onclick={() => void publish()}
        data-content-save>{t(online ? 'update' : 'publish')}</button
      >
      {#if paper}
        <button
          type="button"
          class="button quiet icon narrow"
          aria-label={t('settings')}
          title={t('settings')}
          aria-expanded={settings}
          bind:this={settingsButton}
          onclick={() => void openSettings(true)}
          data-content-settings><Icon icon={SlidersHorizontal} size={18} /></button
        >
      {/if}
      <MenuButton
        label={t('more')}
        icon={Ellipsis}
        className="button quiet icon more"
        items={more}
        note={draftable && site.content.open ? t('draftsArePublic') : undefined}
      />
      {#if steps && publishing}
        <div class="progress">
          <Steps {publishing} address={onSite} onclose={() => (steps = false)} />
        </div>
      {/if}
    {/if}
  </header>

  <div class="page" inert={sheet}>
    {#if paper && ready}
      <div class="bar"><div class="tools" bind:this={bar}></div></div>
    {/if}
    <article>
      {#if locales && (form.path || locales.scheme === 'fields')}
        <nav class="tabs" aria-label={t('languages')}>
          {#each locales.codes as { code, label } (code)}
            {#if locales.scheme === 'fields'}
              <button
                type="button"
                class="button quiet"
                aria-pressed={code === language}
                onclick={() => void show(code)}>{label}</button
              >
            {:else}
              <a
                class="button quiet"
                href={address(form.pathIn(code))}
                aria-current={code === language ? 'page' : undefined}>{label}</a
              >
            {/if}
          {/each}
        </nav>
      {/if}
      <h1 class:visually-hidden={paper} tabindex="-1"><bdi>{heading}</bdi></h1>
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
        {#each form.asides as aside (aside.entry)}
          <p class="aside" data-content-aside>
            {t('draftFrom', { time: time(aside.at) })}
            <button type="button" class="button" onclick={() => void form.bringBack(aside)}
              >{t('undo')}</button
            >
            <button type="button" class="button" onclick={() => form.dropAside(aside)}
              >{t('discard')}</button
            >
          </p>
        {/each}
        {#if form.mistake}
          <p class="failure" role="alert">{t('mistake', { reason: form.mistake })}</p>
        {/if}
        {#if content.format === 'other'}<p class="note">{t('notWritten')}</p>{/if}
        <div data-content-entry>
          {#if form.text !== undefined}
            <textarea
              class="whole code"
              aria-label={heading}
              bind:value={form.text}
              readonly={content.format === 'other'}
              spellcheck="false"></textarea>
          {:else if paper}
            {@render one(places.title!, 'title')}
            {#if places.cover}
              {@render one(places.cover, 'cover')}
              {#if places.alt && (form.values as Data)[places.cover.name]}
                {@render one(places.alt, 'alt')}
              {/if}
            {/if}
            {@render one(places.text!, 'text')}
          {:else}
            <div class="fields">
              {#each side.short as field (field.name)}{@render one(field)}{/each}
            </div>
          {/if}
        </div>
        {#if !paper}{@render file()}{/if}
      {/if}
    </article>
  </div>

  {#if preview && previews}
    <div class="shown">
      {#await import('./Preview.svelte') then { default: Preview }}<Preview {form} />{/await}
    </div>
  {/if}

  {#if paper && open}
    <aside aria-label={t('settings')}>
      <div class="grip">
        <h2>{t('settings')}</h2>
        <button
          type="button"
          class="button quiet icon"
          aria-label={t('close')}
          title={t('close')}
          onclick={() => void openSettings(false)}><Icon icon={X} size={18} /></button
        >
      </div>
      {#if onSite || side.short.length}
        <section class="part">
          <div class="fields">
            {#if onSite}
              <p class="address">
                <a href={onSite} target="_blank" rel="noopener noreferrer"
                  >{t('viewOnSite')}<Icon icon={ExternalLink} size={14} /></a
                >
              </p>
            {/if}
            {#each side.short as field (field.name)}{@render one(field)}{/each}
          </div>
        </section>
      {/if}
      {@render group(side.texts)}
      {@render group(side.others)}
      {@render file()}
    </aside>
  {/if}
</div>

{#if form.conflict}
  {#await import('./Versions.svelte') then { default: Versions }}
    <Versions
      {form}
      title={heading}
      onkeep={() => void finish(() => form.keepMine())}
      ondrop={() => {
        form.drop()
        location.replace(address())
      }}
    />
  {/await}
{/if}

<style>
  .desk {
    display: grid;
    grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) 320px;
    height: 100%;
  }
  .desk.alone {
    grid-template-columns: minmax(0, 1fr);
  }
  .desk.preview {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .preview aside {
    display: none;
  }
  .shown {
    padding: var(--space-4);
    border-inline-start: 1px solid var(--border);
  }
  header {
    position: relative;
    z-index: 2;
    display: flex;
    grid-column: 1 / -1;
    align-items: center;
    gap: var(--space-3);
    min-height: 56px;
    box-sizing: border-box;
    padding: 10px var(--space-5);
    border-bottom: 1px solid var(--border);
  }
  .back {
    padding-inline: var(--space-3) var(--space-4);
  }
  .back :global(svg:dir(rtl)) {
    scale: -1 1;
  }
  .state {
    margin-inline-start: var(--space-3);
  }
  header .state.wrong {
    color: var(--danger);
  }
  .seen {
    color: var(--accent);
    font-size: 13px;
  }
  .seen :global(svg) {
    margin-inline-start: 4px;
    vertical-align: -2px;
  }
  .space {
    flex: 1;
  }
  .desk header .narrow {
    display: none;
  }
  .progress {
    position: absolute;
    top: calc(100% + 8px);
    inset-inline-end: var(--space-5);
  }
  .page {
    min-width: 0;
    overflow: auto;
    scroll-padding-top: 60px;
  }
  .bar {
    position: sticky;
    z-index: 1;
    top: 0;
    min-height: 36px;
    padding: var(--space-3) var(--space-6);
    background: var(--surface);
  }
  .tools {
    max-width: 704px;
    margin: 0 auto;
  }
  article {
    box-sizing: content-box;
    max-width: 680px;
    margin: 0 auto;
    padding: 40px var(--space-6) 120px;
  }
  article h1:not(.visually-hidden) {
    margin-bottom: 28px;
  }
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin-block: 0 var(--space-5);
    margin-inline-start: -14px;
  }
  .tabs .button[aria-current] {
    background: var(--bg-selected);
  }
  .aside {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin: 0 0 var(--space-5);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }
  .whole {
    width: 100%;
    margin-top: var(--space-4);
    min-height: 60vh;
    box-sizing: border-box;
  }
  aside {
    overflow: auto;
    border-inline-start: 1px solid var(--border);
  }
  .grip {
    display: none;
  }
  .part {
    padding: 20px var(--space-6);
  }
  .alone .part {
    margin-top: 28px;
    padding-inline: 0;
    border-top: 1px solid var(--border);
  }
  .part + .part {
    border-top: 1px solid var(--border);
  }
  .fields {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  summary {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin-block: -8px;
    margin-inline-start: -4px;
    padding: 8px 0;
    font-weight: 600;
    list-style: none;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary > :global(svg) {
    flex: none;
    color: var(--text-secondary);
    transition: rotate 0.15s;
  }
  summary > :global(svg:dir(rtl)) {
    rotate: 180deg;
  }
  details[open] > summary > :global(svg) {
    rotate: 90deg;
  }
  details .fields {
    padding-top: var(--space-5);
  }
  .address,
  .value {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .value {
    display: flex;
    flex-direction: column;
    font-size: 13px;
  }
  .part a {
    color: var(--accent);
  }
  .address :global(svg) {
    margin-inline-start: 5px;
    vertical-align: -2px;
  }
  @media (max-width: 1000px) {
    .desk,
    .desk.preview {
      grid-template-columns: minmax(0, 1fr);
    }
    .preview .page {
      display: none;
    }
    .desk header .narrow {
      display: inline-flex;
    }
    aside {
      display: none;
    }
    .settings::before {
      content: '';
      position: fixed;
      z-index: 3;
      inset: 0;
      background: var(--color-bg-overlay);
    }
    .settings aside {
      position: fixed;
      z-index: 3;
      inset: auto 0 0;
      display: block;
      max-height: 78dvh;
      border: 0;
      border-radius: 14px 14px 0 0;
      background: var(--surface);
      box-shadow: var(--shadow-menu);
    }
    .grip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-block: var(--space-4) 0;
      padding-inline: var(--space-6) var(--space-4);
    }
    .grip + .part {
      padding-top: var(--space-4);
    }
  }
  @media (max-width: 760px) {
    header {
      gap: var(--space-1);
      padding: var(--space-3);
    }
    .back span,
    .seen,
    .desk header .wide {
      display: none;
    }
    .desk header .back {
      width: 44px;
      padding: 0;
    }
    .desk header .state {
      margin: 0;
      line-height: 1.25;
      white-space: normal;
    }
    .bar {
      padding: var(--space-2) var(--space-3);
      overflow: auto;
      border-bottom: 1px solid var(--border);
    }
    .tools {
      width: max-content;
      margin: 0;
    }
    article {
      padding: 24px var(--space-5) 80px;
    }
  }
</style>
