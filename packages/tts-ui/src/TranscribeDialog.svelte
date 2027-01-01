<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    LANGUAGES,
    LARGE_MODEL,
    STT_MODELS,
    type SttAvailability,
    type SttModel,
  } from '@gladoffice/stt'
  import { transcriber } from '@gladoffice/stt/client'
  import LargerModel from '@gladoffice/cutout/LargerModel.svelte'
  import { languageRequest } from '@gladoffice/stt/language'
  import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
  import { modal, onBackdrop } from '@gladoffice/ui/modal'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { en, stringsFor, text as say, uiLang, type Key, type Strings } from './i18n'
  import type { ShownProps } from './show'
  import type { TranscribeChoice } from './transcribe'

  let {
    mode,
    sources,
    initial,
    lang,
    colours,
    returnFocus,
    onDone,
  }: {
    mode: 'transcribe' | 'dictate'
    sources: { value: string; label: string }[]
    initial: string
  } & ShownProps<TranscribeChoice> = $props()

  const code = $derived(uiLang(lang))
  let strings = $state.raw<Strings>(en)
  $effect(() => {
    let live = true
    void stringsFor(code).then((loaded) => {
      if (live) strings = loaded
    })
    return () => {
      live = false
    }
  })
  const t = (key: Key, params?: Record<string, string | number>) => say(strings, code, key, params)

  const id = $props.id()
  const MODELS = [...STT_MODELS, LARGE_MODEL] as const
  const LABELS = { base: 'standardModel', small: 'betterModel', turbo: 'bestModel' } as const
  /** Chinese in the script the interface uses, unless a script is chosen */
  const traditional = $derived(code === 'zh-TW')
  const uiLanguage = $derived(
    code.startsWith('zh') ? (traditional ? 'zh-Hant' : 'zh-Hans') : code.split('-')[0]!,
  )
  // svelte-ignore state_referenced_locally
  let language = $state(initial)
  let model = $state<SttModel>('base')
  // svelte-ignore state_referenced_locally
  let from = $state(sources[0]?.value ?? '')
  let found = $state.raw<Record<SttModel, SttAvailability> | null>(null)
  let failed = $state(false)

  /** what each model still downloads; it fails when the build's list cannot be fetched (offline) */
  async function check() {
    failed = false
    try {
      const all = await Promise.all(MODELS.map((m) => transcriber.availability(m)))
      const had = found?.[LARGE_MODEL].state === 'ready'
      found = Object.fromEntries(MODELS.map((m, i) => [m, all[i]!])) as typeof found
      // whoever downloaded the best one wants it, here and at every later opening
      const best = found?.[LARGE_MODEL]
      if (!had && best?.state === 'ready' && !best.unfit) model = LARGE_MODEL
    } catch {
      failed = true
    }
  }
  $effect(() => void check())

  const names = $derived(new Intl.DisplayNames([code], { type: 'language' }))
  /** the UI's language first, then the rest by name; Chinese by its script */
  const languages = $derived([
    { value: 'auto', label: t('detectLanguage') },
    ...LANGUAGES.flatMap((l) => (l === 'zh' ? ['zh-Hans', 'zh-Hant'] : [l]))
      .map((value) => ({ value, label: names.of(value) ?? value }))
      .sort(
        (a, b) =>
          Number(b.value === uiLanguage) - Number(a.value === uiLanguage) ||
          a.label.localeCompare(b.label, code),
      ),
  ])
  const size = (m: SttModel) => {
    const a = found?.[m]
    if (!a || a.state === 'missing') return ''
    return new Intl.NumberFormat(code, {
      style: 'unit',
      unit: 'megabyte',
      maximumFractionDigits: 0,
    }).format(Math.max(1, a.bytes / 1_000_000))
  }
  const models = $derived(
    MODELS.filter((m) => found?.[m].state !== 'missing').map((m) => ({
      value: m,
      label: t(LABELS[m], { size: size(m) }),
    })),
  )
  const usable = $derived(!found || models.length > 0)

  const run = () =>
    onDone({
      traditional,
      ...(language === 'auto' ? {} : languageRequest(language)),
      model,
      ...(sources.length > 1 && from !== sources[0]!.value ? { from } : {}),
      chosen: language,
    })
</script>

<dialog
  {@attach dialogFrameStyles}
  use:modal={{ onClose: () => onDone(null), returnFocus: returnFocus ?? null }}
  aria-labelledby={id}
  tabindex="-1"
  class="gladoffice-dialog gladoffice-form stt-dialog"
  style={colours || undefined}
  data-transcribe-dialog={mode}
  onpointerdown={(event) => {
    if (onBackdrop(event.currentTarget, event)) onDone(null)
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 {id} class="gladoffice-dialog-title">
      {t(mode === 'dictate' ? 'dictate' : 'titleTranscribe')}
    </h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={t('close')}
      onclick={() => onDone(null)}
    ></button>
  </div>
  {#if !usable}
    <p class="note">{t('sttMissing')}</p>
  {:else}
    {#if sources.length > 1}
      <div class="field">
        <span id="{id}-from">{t('sound')}</span>
        <Select
          bind:value={from}
          labelledby="{id}-from"
          data-transcribe-from=""
          options={sources}
        />
      </div>
    {/if}
    <div class="field">
      <span id="{id}-language">{t('language')}</span>
      <Select
        bind:value={language}
        labelledby="{id}-language"
        data-transcribe-language=""
        options={languages}
      />
    </div>
    <div class="field">
      <span id="{id}-model">{t('model')}</span>
      <Select
        bind:value={model}
        disabled={!found}
        labelledby="{id}-model"
        data-transcribe-model=""
        options={models}
      />
      <LargerModel id="speech" lang={() => lang} onReady={() => void check()} />
    </div>
    <p class="note">{t('staysHere')}</p>
  {/if}
  {#if failed}
    <p class="note error" role="alert">{t('downloadFailed')}</p>
  {/if}
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={() => onDone(null)}>{t('cancel')}</button>
    {#if usable}
      <button
        type="button"
        class="gladoffice-dialog-primary"
        disabled={!found && !failed}
        data-transcribe-run
        onclick={() => (failed ? void check() : run())}
        >{t(failed ? 'retry' : mode === 'dictate' ? 'start' : 'transcribe')}</button
      >
    {/if}
  </div>
</dialog>

<style>
  .stt-dialog {
    width: min(440px, 100%);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .stt-dialog:not([open]) {
    display: none;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .note {
    margin: 0;
    color: var(--color-text-secondary);
  }
  .error {
    color: var(--danger);
  }
</style>
