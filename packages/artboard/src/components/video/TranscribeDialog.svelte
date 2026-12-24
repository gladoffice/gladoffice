<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  export { joinTranscription, transcribeInBackground } from './transcribe-job.svelte'
</script>

<script lang="ts">
  import { LANGUAGES, type SttAvailability, type SttModel } from '@gladoffice/stt'
  import { transcriber } from '@gladoffice/stt/client'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { TranscribeRequest } from '../../agent/op-common'
  import { languageRequest } from '../../agent/video-transcribe'
  import { speechChoices } from '../../export/video/speech-sound'
  import { locale, t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import Modal from '../ui/Modal.svelte'

  /**
   * The Captions row's Transcribe speech… (docs/spec/stt.md, 4): what is transcribed, its
   * language and the model, each with the size of its first download. Loaded on use.
   * `onDone` gets the request, null on Cancel; the work then runs behind the editor
   * (transcribe-job.svelte.ts).
   */
  let { onDone }: { onDone: (request: TranscribeRequest | null) => void } = $props()

  /** Chinese in the script the interface uses, unless a script is chosen */
  const traditional = locale.current === 'zh-TW'
  const uiLanguage =
    locale.current === 'zh' || traditional
      ? traditional
        ? 'zh-Hant'
        : 'zh-Hans'
      : locale.current.split('-')[0]!
  let language = $state('auto')
  let model = $state<SttModel>('base')
  let from = $state('all')
  let found = $state<Partial<Record<SttModel, SttAvailability>>>({})
  let failed = $state(false)

  /** what each model still downloads; it fails when the build's list cannot be fetched (offline) */
  async function check() {
    failed = false
    try {
      const [base, small] = await Promise.all([
        transcriber.availability('base'),
        transcriber.availability('small'),
      ])
      found = { base, small }
    } catch {
      failed = true
    }
  }
  $effect(() => void check())

  const names = $derived(new Intl.DisplayNames([locale.current], { type: 'language' }))
  /** the UI's language first, then the rest by name; Chinese by its script */
  const languages = $derived([
    { value: 'auto', label: t('Detect automatically') },
    ...LANGUAGES.flatMap((code) => (code === 'zh' ? ['zh-Hans', 'zh-Hant'] : [code]))
      .map((code) => ({ value: code, label: names.of(code) ?? code }))
      .sort(
        (a, b) =>
          Number(b.value === uiLanguage) - Number(a.value === uiLanguage) ||
          a.label.localeCompare(b.label, locale.current),
      ),
  ])
  const choices = speechChoices(editor.documentNow)
  const sources = $derived([
    { value: 'all', label: t('All speech') },
    ...(choices.voice ? [{ value: 'voice', label: t('Voice') }] : []),
    ...choices.clips.map(({ id, name }) => ({ value: id, label: name })),
  ])
  const size = (m: SttModel) => {
    const a = found[m]
    if (!a || a.state === 'missing') return ''
    return new Intl.NumberFormat(locale.current, {
      style: 'unit',
      unit: 'megabyte',
      maximumFractionDigits: 0,
    }).format(Math.max(1, a.bytes / 1_000_000))
  }
  const models = $derived(
    (['base', 'small'] as const)
      .filter((m) => found[m]?.state !== 'missing')
      .map((m) => ({
        value: m,
        label: t(m === 'base' ? 'Standard ({size})' : 'Better, slower ({size})', { size: size(m) }),
      })),
  )
  const checked = $derived(found.base !== undefined && found.small !== undefined)
  const usable = $derived(!checked || models.length > 0)

  const run = () =>
    onDone({
      traditional,
      ...(language === 'auto' ? {} : languageRequest(language)),
      model,
      ...(from === 'all' ? {} : { from }),
    })
</script>

<Modal open onClose={() => onDone(null)} title={t('Transcribe speech')} width={440}>
  <div class="transcribe" data-captions-transcribe>
    {#if !usable}
      <p class="note">{t('Speech to text is not available in this build.')}</p>
    {:else}
      {#if sources.length > 1}
        <div class="field">
          <span id="transcribe-from">{t('Sound')}</span>
          <Select
            bind:value={from}
            labelledby="transcribe-from"
            data-transcribe-from=""
            options={sources}
          />
        </div>
      {/if}
      <div class="field">
        <span id="transcribe-language">{t('Language')}</span>
        <Select
          bind:value={language}
          labelledby="transcribe-language"
          data-transcribe-language=""
          options={languages}
        />
      </div>
      <div class="field">
        <span id="transcribe-model">{t('Model')}</span>
        <Select
          bind:value={model}
          disabled={!checked}
          labelledby="transcribe-model"
          data-transcribe-model=""
          options={models}
        />
      </div>
      <p class="note">{t('The speech stays on this device.')}</p>
    {/if}
    {#if failed}
      <p class="note error" role="alert">{t('The speech could not be transcribed.')}</p>
    {/if}
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={() => onDone(null)}>{t('Cancel')}</button>
      {#if usable}
        <button
          type="button"
          class="gladoffice-dialog-primary"
          disabled={!checked && !failed}
          data-transcribe-run
          onclick={() => (failed ? void check() : run())}
          >{t(failed ? 'Retry' : 'Transcribe')}</button
        >
      {/if}
    </div>
  </div>
</Modal>

<style>
  .transcribe {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .note {
    margin: 0;
    color: var(--color-ink-500);
    font-size: 0.8125rem;
  }

  .error {
    color: var(--danger);
  }
</style>
