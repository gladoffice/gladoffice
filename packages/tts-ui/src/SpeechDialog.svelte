<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ROBOT, type SpeechAvailability, type SpeechChunk, type TtsLang } from '@gladoffice/tts'
  import { speech } from '@gladoffice/tts/client'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
  import { modal, onBackdrop } from '@gladoffice/ui/modal'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { en, stringsFor, text as say, uiLang, type Key, type Strings } from './i18n'
  import { playMono, type Playing } from './play'
  import type { ShownProps } from './show'
  import { voiceLabel } from './voice-label'
  import type { SpeechDialogResult } from './index'

  /**
   * The speech dialog (docs/spec/tts.md, 6): the text, the voice, the speed, Preview, and
   * Generate (narration) or Insert (insert). The first use downloads the speech files with
   * a progress bar and Cancel; a failure offers Retry.
   */
  let {
    mode,
    lang,
    text: initial = '',
    returnFocus,
    colours,
    onDone,
  }: {
    mode: 'narration' | 'insert'
    text?: string
  } & ShownProps<SpeechDialogResult> = $props()

  const code = $derived(uiLang(lang))
  let strings = $state.raw<Strings>(en)
  $effect(() => {
    const want = code
    let live = true
    void stringsFor(want).then((loaded) => {
      if (live) strings = loaded
    })
    return () => {
      live = false
    }
  })
  const t = (key: Key, params?: Record<string, string | number>) => say(strings, code, key, params)

  const headingId = $props.id()
  // svelte-ignore state_referenced_locally
  let text = $state(initial)
  let picked = $state<string | null>(null)
  let speed = $state(1)
  let availability = $state.raw<SpeechAvailability | null>(null)
  /** what runs now: the step shown with its own Cancel */
  let step = $state<'downloading' | 'generating' | null>(null)
  let percent = $state(0)
  let failure = $state<'download' | 'speech' | null>(null)
  let last: 'preview' | 'generate' = 'generate'
  let playing = $state.raw<Playing | null>(null)
  let abort: AbortController | null = null
  let open = true

  /** the files' state; a list that cannot be fetched (offline) is a failed download, retried here */
  function check(): void {
    failure = null
    void speech.availability().then(
      (found) => {
        if (!open) return
        availability = found
        // the voice for a download that fails must be there before it fails
        if (found.state === 'download') speech.prepareRobot?.()
      },
      () => {
        if (open) failure = 'download'
      },
    )
  }

  $effect(() => {
    check()
    return () => {
      open = false
      abort?.abort()
      playing?.stop()
    }
  })

  /** the text's language: any Han character is Chinese; an empty text, the UI language's */
  const textLang = $derived<TtsLang>(
    /\p{Script=Han}/u.test(text) ? 'zh' : text.trim() || !code.startsWith('zh') ? 'en' : 'zh',
  )
  /** the picked voice, else the first of the text's language */
  const voice = $derived(
    picked ?? (speech.voices.find((v) => v.lang === textLang) ?? speech.voices[0])?.id ?? '',
  )
  /** grouped by language, a voice of both languages last and in no group */
  const voices = $derived(
    (['zh', 'en', undefined] as const).flatMap((l) =>
      speech.voices
        .filter((v) => v.lang === l)
        .map((v) => ({
          value: v.id,
          label: voiceLabel(v, speech.voices, t),
          group: l && t(l === 'zh' ? 'chinese' : 'english'),
        })),
    ),
  )
  const speedText = $derived(
    t('speedValue', {
      speed: new Intl.NumberFormat(code, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(speed),
    }),
  )
  const sizeText = $derived(
    availability?.state === 'download'
      ? new Intl.NumberFormat(code, {
          style: 'unit',
          unit: 'megabyte',
          maximumFractionDigits: 0,
        }).format(Math.max(1, availability.bytes / 1_000_000))
      : '',
  )
  /** the robot voice needs no files, so nothing about them holds it up */
  const robot = $derived(voice === ROBOT)
  const usable = $derived(robot || (availability !== null && availability.state !== 'missing'))
  const canRun = $derived(usable && step === null && text.trim().length > 0)
  const shownFailure = $derived(robot && failure === 'download' ? null : failure)

  /** the text's first sentence, at most about 200 characters */
  function firstSentence(all: string): string {
    const trimmed = all.trim()
    const end = /[.!?。！？…]/u.exec(trimmed)
    const sentence = end ? trimmed.slice(0, end.index + 1) : trimmed
    return sentence.length > 200 ? sentence.slice(0, 200) : sentence
  }

  const aborted = (error: unknown) => (error as { name?: unknown } | null)?.name === 'AbortError'

  /** runs `work` behind its step: painted first, Cancel aborts, a failure offers Retry */
  async function run(action: 'preview' | 'generate'): Promise<void> {
    if (!canRun && failure === null) return
    last = action
    failure = null
    playing?.stop()
    playing = null
    const controller = new AbortController()
    abort = controller
    const downloading = !robot && availability?.state === 'download'
    step = downloading ? 'downloading' : 'generating'
    percent = 0
    const options = {
      signal: controller.signal,
      onDownload: ({ loaded, total }: { loaded: number; total: number }) => {
        if (abort !== controller) return
        percent = Math.min(100, Math.floor((loaded / Math.max(total, 1)) * 100))
        step = loaded < total ? 'downloading' : 'generating'
      },
    }
    const request = { voice, speed, lang: textLang }
    try {
      // the step shows before the work holds the page (docs/spec/shell.md, Long actions)
      await nextPaint()
      controller.signal.throwIfAborted()
      if (action === 'preview') {
        let first: SpeechChunk | null = null
        for await (const chunk of speech.speak(
          { ...request, text: firstSentence(text) },
          options,
        )) {
          first = chunk
          break
        }
        controller.signal.throwIfAborted()
        if (downloading)
          availability = {
            state: 'ready',
            bytes: availability?.state === 'download' ? availability.bytes : 0,
          }
        step = null
        if (first && open) {
          const now = playMono(first.audio, first.sampleRate)
          playing = now
          void now.ended.then(() => {
            if (playing === now) playing = null
          })
        }
        return
      }
      const result = await speech.speakAll({ ...request, text: text.trim() }, options)
      controller.signal.throwIfAborted()
      step = null
      finish({ speech: result, text: text.trim(), voice, speed, speechLang: textLang })
    } catch (error) {
      if (abort !== controller) return
      const wasDownloading = step === 'downloading'
      step = null
      if (!aborted(error)) failure = wasDownloading ? 'download' : 'speech'
    } finally {
      if (abort === controller) abort = null
    }
  }

  /** the step's Cancel: stops it at once, the dialog stays as it was */
  function stopStep(): void {
    abort?.abort()
    abort = null
    step = null
  }

  let done = false
  function finish(value: SpeechDialogResult | null): void {
    if (done) return
    done = true
    playing?.stop()
    onDone(value)
  }
  /** Cancel, Escape, the close button: the step first, else the dialog */
  function cancel(): void {
    if (step) stopStep()
    else finish(null)
  }

  function togglePreview(): void {
    if (playing) {
      playing.stop()
      playing = null
    } else void run('preview')
  }
</script>

<dialog
  {@attach dialogFrameStyles}
  use:modal={{ onClose: cancel, returnFocus: returnFocus ?? null }}
  aria-modal="true"
  aria-labelledby={headingId}
  tabindex="-1"
  class="gladoffice-dialog gladoffice-form tts-dialog"
  style={colours || undefined}
  data-speech-dialog={mode}
  onpointerdown={(event) => {
    if (onBackdrop(event.currentTarget, event)) cancel()
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 id={headingId} class="gladoffice-dialog-title">
      {t(mode === 'narration' ? 'titleNarration' : 'titleInsert')}
    </h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={t('close')}
      onclick={() => finish(null)}
    ></button>
  </div>
  {#if availability?.state === 'missing'}
    <p class="tts-note" data-speech-missing>{t('missing')}</p>
  {:else}
    <label class="tts-field">
      <span>{t('text')}</span>
      <textarea rows="5" bind:value={text} disabled={step !== null} data-speech-text data-autofocus
      ></textarea>
    </label>
    <div class="tts-row">
      <div class="tts-field tts-voice">
        <span id="{headingId}-voice">{t('voice')}</span>
        <Select
          value={voice}
          disabled={step !== null}
          labelledby="{headingId}-voice"
          data-speech-voice=""
          options={voices}
          onchange={(event) => (picked = event.currentTarget.value)}
        />
      </div>
      <label class="tts-field tts-speed">
        <span>{t('speed')}</span>
        <span class="tts-speed-row">
          <input
            type="range"
            min="0.5"
            max="2"
            step="0.1"
            bind:value={speed}
            disabled={step !== null}
            data-speech-speed
          />
          <output class="tts-number">{speedText}</output>
        </span>
      </label>
    </div>
    {#if availability?.state === 'download' && step === null && !robot}
      <p class="tts-note" data-speech-download>
        {t('download', { size: sizeText })}
        {t('robotNoDownload')}
      </p>
    {/if}
  {/if}
  <div class="tts-status" aria-live="polite" data-speech-step={step ?? shownFailure ?? 'idle'}>
    {#if step === 'downloading'}
      <progress max="100" value={percent} aria-labelledby={headingId} data-speech-progress
      ></progress>
      <p class="tts-note">{t('downloading', { percent })}</p>
    {:else if step === 'generating'}
      <progress aria-labelledby={headingId} data-speech-progress></progress>
      <p class="tts-note">{t('generating')}</p>
    {:else if shownFailure}
      <p class="tts-note tts-error" role="alert" data-speech-failure={shownFailure}>
        {t(shownFailure === 'download' ? 'downloadFailed' : 'failed')}
      </p>
    {/if}
  </div>
  <div class="gladoffice-dialog-actions tts-actions">
    {#if usable}
      <button
        type="button"
        class="tts-preview"
        disabled={!canRun && !playing}
        aria-pressed={playing !== null}
        data-speech-preview
        onclick={togglePreview}>{t(playing ? 'stopPreview' : 'preview')}</button
      >
    {/if}
    <button type="button" data-speech-cancel onclick={cancel}>{t('cancel')}</button>
    {#if shownFailure}
      <button
        type="button"
        class="gladoffice-dialog-primary"
        data-speech-retry
        onclick={() => (robot || availability ? void run(last) : check())}>{t('retry')}</button
      >
    {:else if usable}
      <button
        type="button"
        class="gladoffice-dialog-primary"
        disabled={!canRun}
        data-speech-generate
        onclick={() => void run('generate')}
        >{t(mode === 'narration' ? 'generate' : 'insert')}</button
      >
    {/if}
  </div>
</dialog>

<style>
  .tts-dialog {
    width: min(520px, 100%);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .tts-dialog:not([open]) {
    display: none;
  }
  .tts-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  textarea {
    resize: vertical;
    min-height: 6em;
    font: inherit;
  }
  .tts-row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
  .tts-voice {
    flex: 1 1 12rem;
  }
  .tts-speed {
    flex: 1 1 12rem;
  }
  .tts-speed-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tts-speed-row input {
    flex: 1;
    min-width: 0;
  }
  .tts-number {
    min-width: 3em;
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  .tts-status {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 1.5em;
  }
  progress {
    width: 100%;
    height: 6px;
    accent-color: var(--accent, var(--color-btn-primary));
  }
  .tts-note {
    margin: 0;
    color: var(--color-text-secondary);
  }
  .tts-error {
    color: var(--danger);
  }
  .tts-preview {
    margin-inline-end: auto;
  }
  button:not(:disabled),
  input[type='range']:not(:disabled) {
    cursor: pointer;
  }
</style>
