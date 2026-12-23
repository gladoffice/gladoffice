<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { LANGUAGES, type SttAvailability, type SttModel } from '@gladoffice/stt'
  import { transcriber } from '@gladoffice/stt/client'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import type { ResolvedTranscript } from '../../agent/op-common'
  import { locale, t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import { transcribeVideo } from '../../video/transcribe'
  import Modal from '../ui/Modal.svelte'

  /**
   * The Captions row's Transcribe speech… (docs/spec/stt.md, 4): language and model, then the
   * video's sound transcribed on the device, the first use downloading the model with
   * progress. Loaded on use. `onDone` gets the transcript (null on Cancel; `silent` when the
   * video makes no sound).
   */
  let { onDone }: { onDone: (result: ResolvedTranscript | 'silent' | null) => void } = $props()

  const uiLanguage = $derived(locale.current.split('-')[0]!)
  let language = $state('auto')
  let model = $state<SttModel>('base')
  let found = $state<Partial<Record<SttModel, SttAvailability>>>({})
  let step = $state<'download' | 'transcribe' | null>(null)
  let percent = $state(0)
  let failed = $state(false)
  let abort: AbortController | null = null

  /** what each model still downloads; false when the build's list cannot be fetched (offline) */
  async function check(): Promise<boolean> {
    try {
      const [base, small] = await Promise.all([
        transcriber.availability('base'),
        transcriber.availability('small'),
      ])
      found = { base, small }
      return true
    } catch {
      failed = true
      return false
    }
  }
  $effect(() => void check())

  const names = $derived(new Intl.DisplayNames([locale.current], { type: 'language' }))
  /** the UI's language first, then the rest by name */
  const languages = $derived([
    { value: 'auto', label: t('Detect automatically') },
    ...[...LANGUAGES]
      .map((code) => ({ value: code, label: names.of(code) ?? code }))
      .sort(
        (a, b) =>
          Number(b.value === uiLanguage) - Number(a.value === uiLanguage) ||
          a.label.localeCompare(b.label, locale.current),
      ),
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

  async function run() {
    failed = false
    if (!checked && !(await check())) return
    const controller = new AbortController()
    abort = controller
    step = found[model]?.state === 'download' ? 'download' : 'transcribe'
    percent = 0
    try {
      // the step shows before the sound is mixed (docs/spec/shell.md, Long actions)
      await nextPaint()
      const made = await transcribeVideo(
        editor.documentNow,
        {
          ...(language === 'auto' ? {} : { language }),
          model,
          traditional: locale.current === 'zh-TW',
        },
        {
          signal: controller.signal,
          onProgress: (p) => {
            if (abort !== controller) return
            step = p.stage
            percent = Math.floor(
              100 * (p.stage === 'download' ? p.loaded / Math.max(p.total, 1) : p.done),
            )
          },
        },
      )
      if (abort === controller) onDone(made ?? 'silent')
    } catch (error) {
      if (abort !== controller || (error as { name?: unknown })?.name === 'AbortError') return
      step = null
      failed = true
    }
  }

  function cancel() {
    abort?.abort()
    abort = null
    onDone(null)
  }
</script>

<Modal open onClose={cancel} title={t('Transcribe speech')} width={440}>
  <div class="transcribe" data-captions-transcribe>
    {#if checked && !usable}
      <p class="note">{t('Speech to text is not available in this build.')}</p>
    {:else}
      <div class="field">
        <span id="transcribe-language">{t('Language')}</span>
        <Select
          bind:value={language}
          disabled={step !== null}
          labelledby="transcribe-language"
          data-transcribe-language=""
          options={languages}
        />
      </div>
      <div class="field">
        <span id="transcribe-model">{t('Model')}</span>
        <Select
          bind:value={model}
          disabled={step !== null || !checked}
          labelledby="transcribe-model"
          data-transcribe-model=""
          options={models}
        />
      </div>
      <p class="note">{t('The speech stays on this device.')}</p>
    {/if}
    <div
      class="status"
      aria-live="polite"
      data-transcribe-step={step ?? (failed ? 'failed' : 'idle')}
    >
      {#if step === 'download'}
        <progress max="100" value={percent}></progress>
        <p class="note">{t('Downloading the speech model… {percent}%', { percent })}</p>
      {:else if step === 'transcribe'}
        <progress max="100" value={percent}></progress>
        <p class="note">{t('Transcribing… {percent}%', { percent })}</p>
      {:else if failed}
        <p class="note error" role="alert">{t('The speech could not be transcribed.')}</p>
      {/if}
    </div>
    <div class="gladoffice-dialog-actions">
      <button type="button" data-transcribe-cancel onclick={cancel}>{t('Cancel')}</button>
      {#if usable}
        <button
          type="button"
          class="gladoffice-dialog-primary"
          disabled={step !== null || (!checked && !failed)}
          data-transcribe-run
          onclick={() => void run()}>{t(failed ? 'Retry' : 'Transcribe')}</button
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

  progress {
    width: 100%;
  }
</style>
