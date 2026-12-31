<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { Lang, Params } from '@gladoffice/i18n'
  import { TRANSLATE_LANGUAGES } from '@gladoffice/i18n/translate-languages'
  import { recordUncaughtError } from '@gladoffice/platform/error-report'
  import { modal } from '@gladoffice/ui/modal'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { AskProviderError } from './ask-provider'
  import {
    DocumentChangedError,
    lastTerms,
    rememberTerms,
    type TranslateChoice,
    type TranslateHost,
    type TranslateResult,
  } from './translate-document'
  import { stringsFor, text, translateDocumentEnglish } from './translate-document-strings'

  /** Translate document (docs/spec/translate-document.md): the one dialog of every editor. */
  let {
    host,
    lang,
    prompt,
    onClose,
  }: {
    host: TranslateHost
    /** the interface language */
    lang: Lang
    /** the request for the user's own AI tool, with `host.handOver` */
    prompt: (choice: TranslateChoice) => string
    onClose: () => void
  } = $props()

  const id = $props.id()
  let strings =
    $state.raw<Record<keyof typeof translateDocumentEnglish, string>>(translateDocumentEnglish)
  $effect(() => {
    let current = true
    void stringsFor(lang).then((loaded) => {
      if (current) strings = loaded
    })
    return () => (current = false)
  })
  const t = (key: keyof typeof translateDocumentEnglish, params?: Params) =>
    text(strings, lang, key, params)

  // svelte-ignore state_referenced_locally
  let choice = $state<TranslateChoice>({
    lang,
    terms: lastTerms(),
    replace: !!host.handOver,
  })
  let running = $state.raw<AbortController | null>(null)
  let progress = $state.raw<{ done: number; total: number } | null>(null)
  let result = $state.raw<TranslateResult | null>(null)
  let problem = $state('')

  const options = TRANSLATE_LANGUAGES.map(({ lang: value, name }) => ({
    value: value as string,
    label: name,
    lang: value,
  }))

  const close = () => {
    running?.abort()
    onClose()
  }
  onDestroy(() => running?.abort())

  const start = async (event: SubmitEvent) => {
    event.preventDefault()
    if (running) return
    const chosen = $state.snapshot(choice)
    rememberTerms(chosen.terms)
    if (host.handOver) {
      host.handOver(prompt(chosen))
      return onClose()
    }
    const controller = new AbortController()
    running = controller
    progress = null
    problem = ''
    try {
      const done = await host.run(chosen, {
        signal: controller.signal,
        onProgress: (count, total) => (progress = { done: count, total }),
      })
      if (controller.signal.aborted) return
      if (
        done.open &&
        !done.failed.length &&
        !done.kept?.length &&
        !done.overflow?.length &&
        !done.notRead?.length &&
        !done.controls &&
        !done.labels
      ) {
        await done.open()
        return onClose()
      }
      result = done
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof AskProviderError) problem = error.message
      else if (error instanceof DocumentChangedError) problem = t('changed')
      else {
        recordUncaughtError(error)
        problem = t('failed')
      }
    } finally {
      running = null
    }
  }
  const openCopy = async () => {
    await result?.open?.()
    onClose()
  }
</script>

{#snippet places(title: string, list: TranslateResult['failed'])}
  <p class="heading">{title}</p>
  <ul>
    {#each list as { place, page, at, text: words }, i (i)}
      <li>
        <span class="place"
          >{at ? `${at}, ` : ''}{page
            ? `${t(host.pages === 'slide' ? 'onSlide' : 'onPage', { page })}, `
            : ''}{t(place)}</span
        >
        <span dir="auto">{words.replace(/<\/?\d+\/?>/g, '').slice(0, 80)}</span>
      </li>
    {/each}
  </ul>
{/snippet}

<dialog
  class="translate-document gladoffice-dialog"
  aria-labelledby="{id}-title"
  use:modal={{ onClose: close }}
>
  <div class="gladoffice-dialog-header">
    <h2 class="gladoffice-dialog-title" id="{id}-title">{t('title')}</h2>
  </div>
  {#if result}
    <div class="report" role="status">
      <p data-translate-done={result.count}>
        {result.count || result.failed.length ? t('done', { count: result.count }) : t('nothing')}
      </p>
      {#if result.failed.length}{@render places(t('kept'), result.failed)}{/if}
      {#each ['compared', 'thread'] as const as why (why)}
        {@const list = result.kept?.filter((each) => each.why === why) ?? []}
        {#if list.length}{@render places(t(why), list)}{/if}
      {/each}
      {#if result.overflow?.length}{@render places(t('overflow'), result.overflow)}{/if}
      {#if result.notRead?.length}<p data-translate-not-read>
          {t('notRead', { pages: result.notRead.join(', ') })}
        </p>{/if}
      {#if result.controls}<p>{t('controls')}</p>{/if}
      {#if result.labels}<p>{t('labels')}</p>{/if}
    </div>
    <div class="gladoffice-dialog-actions">
      <button
        type="button"
        class={result.open ? '' : 'gladoffice-dialog-primary'}
        data-autofocus={result.open ? undefined : ''}
        onclick={close}>{t('close')}</button
      >
      {#if result.open}
        <button
          type="button"
          class="gladoffice-dialog-primary"
          data-translate-open
          data-autofocus
          onclick={openCopy}>{t('openCopy')}</button
        >
      {/if}
    </div>
  {:else}
    <form onsubmit={start}>
      <fieldset disabled={!!running}>
        <label for="{id}-lang">{t('language')}</label>
        <Select
          id="{id}-lang"
          data-translate-language
          disabled={!!running}
          {options}
          bind:value={choice.lang}
        />
        {#if host.handOver}
          <p class="hint">{host.replaceOff ? '' : t('promptHint')}</p>
        {:else}
          <div role="radiogroup" aria-labelledby="{id}-result">
            <span class="heading" id="{id}-result">{t('result')}</span>
            <label class="choice">
              <input type="radio" name="{id}-result" value={false} bind:group={choice.replace} />
              <span>{t('copy')} <span class="hint">{t('copyHint')}</span></span>
            </label>
            {#if host.unprotected}
              <p class="hint" data-translate-unprotected>{t('copyUnprotected')}</p>
            {/if}
            <label class="choice">
              <input
                type="radio"
                name="{id}-result"
                value={true}
                disabled={!!host.replaceOff}
                bind:group={choice.replace}
              />
              <span>{t('replace')}</span>
            </label>
          </div>
        {/if}
        {#if host.replaceOff}
          <p class="hint" data-replace-off={host.replaceOff}>
            {t(host.replaceOff === 'tracked' ? 'replaceTracked' : 'replaceLocked')}
          </p>
        {/if}
        <label for="{id}-terms">{t('terms')}</label>
        <textarea
          id="{id}-terms"
          rows="3"
          dir="auto"
          aria-describedby="{id}-hint"
          bind:value={choice.terms}></textarea>
        <p class="hint" id="{id}-hint">{t('termsHint')}</p>
      </fieldset>
      {#if running}
        <div class="running" role="status">
          {progress ? t('progress', progress) : t('preparing')}
          <progress
            aria-label={t('title')}
            value={progress ? progress.done : undefined}
            max={progress?.total || 1}
          ></progress>
        </div>
      {/if}
      {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
      <div class="gladoffice-dialog-actions">
        <button type="button" data-translate-cancel onclick={close}>{t('cancel')}</button>
        <button
          type="submit"
          class="gladoffice-dialog-primary"
          data-translate-start
          disabled={!!running || (!!host.handOver && !!host.replaceOff)}>{t('translate')}</button
        >
      </div>
    </form>
  {/if}
</dialog>

<style>
  .translate-document {
    width: 480px;
  }
  fieldset {
    display: grid;
    gap: 6px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  label,
  .heading {
    margin-top: 8px;
    font-weight: 500;
  }
  label.choice {
    display: flex;
    gap: 8px;
    margin-top: 4px;
    font-weight: normal;
    cursor: pointer;
  }
  .hint,
  .place {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  textarea {
    box-sizing: border-box;
    width: 100%;
    resize: vertical;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .running,
  .problem {
    margin: 12px 0 0;
  }
  progress {
    display: block;
    width: 100%;
    margin-top: 6px;
    accent-color: var(--accent);
  }
  .problem {
    color: var(--danger);
  }
  .report {
    max-height: 50vh;
    overflow-y: auto;
    overflow-wrap: anywhere;
  }
  .report ul {
    margin: 4px 0 12px;
    padding-inline-start: 20px;
  }
  button {
    cursor: pointer;
  }
</style>
