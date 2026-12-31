<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Generate a picture, and Generative fill (docs/spec/generated-pictures.md, What the user
     does): nothing leaves before Generate; a failure keeps the description. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { Lang, Params } from '@gladoffice/i18n'
  import { loadAiMark } from '@gladoffice/ui/ai-mark-load'
  import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
  import { modal } from '@gladoffice/ui/modal'
  import type { MadePicture, PictureAsk } from './picture-dialog'
  import type { PictureStrings } from './picture-locales/en'
  import {
    PictureError,
    rememberPictureModel,
    type makePicture,
    type PictureMaker,
    type PictureProblem,
  } from './pictures'
  import { providerProblemText } from './provider-problems'
  import { isDesktopAi } from './settings'

  let {
    ask,
    maker,
    lang,
    words,
    text,
    make,
    done,
  }: {
    ask: PictureAsk
    maker: PictureMaker
    lang: Lang
    words: PictureStrings
    text: (words: PictureStrings, lang: Lang, key: keyof PictureStrings, params?: Params) => string
    make: typeof makePicture
    done: (made: MadePicture | null) => void
  } = $props()

  const id = $props.id()
  const t = (key: keyof PictureStrings, params: Params = {}) =>
    text(words, lang, key, { provider: maker.name, ...params })
  const SHAPES = [
    ['landscape', 3 / 2],
    ['square', 1],
    ['portrait', 2 / 3],
  ] as const

  let prompt = $state('')
  // svelte-ignore state_referenced_locally
  let model = $state(maker.model)
  let shape = $state<number>(SHAPES[0][1])
  let seconds = $state(0)
  let running = $state<AbortController | null>(null)
  let failure = $state('')
  const ready = $derived(!!prompt.trim() && !!model.trim() && !running)

  const cancel = () => {
    running?.abort()
    done(null)
  }
  onDestroy(() => running?.abort())

  async function failureText(problem: PictureProblem): Promise<string> {
    if (problem === 'refused' || problem === 'changed') return t(problem)
    if (problem === 'no-picture') return t('noPicture')
    return providerProblemText(problem, lang, isDesktopAi())
  }

  async function generate(event: SubmitEvent) {
    event.preventDefault()
    if (!ready) return
    const run = (running = new AbortController())
    failure = ''
    seconds = 0
    const clock = setInterval(() => seconds++, 1000)
    const asked = { prompt: prompt.trim(), model: model.trim() }
    try {
      const fill = await ask.fill?.()
      const aspect = ask.aspect ?? shape
      const blob = await make(maker, { ...asked, aspect, ...(fill ? { fill } : {}) }, run.signal)
      rememberPictureModel(maker, asked.model)
      done({ blob, ...asked, by: maker.name })
    } catch (error) {
      if (run.signal.aborted) return
      failure = await failureText(
        error instanceof PictureError ? error.problem : 'invalid-response',
      )
    } finally {
      clearInterval(clock)
      running = null
    }
  }
</script>

<dialog
  class="picture-ask gladoffice-dialog"
  aria-labelledby="{id}-title"
  data-picture-dialog
  use:modal={{ onClose: cancel }}
  {@attach dialogFrameStyles}
>
  <form class="gladoffice-form" onsubmit={generate}>
    <div class="gladoffice-dialog-header">
      <h2 class="gladoffice-dialog-title" id="{id}-title">{t(ask.fill ? 'fillTitle' : 'title')}</h2>
      <button
        type="button"
        class="gladoffice-dialog-close"
        data-close
        aria-label={t('close')}
        onclick={cancel}
      ></button>
    </div>
    <label for="{id}-prompt">{t(ask.fill ? 'fillPrompt' : 'prompt')}</label>
    <textarea
      id="{id}-prompt"
      rows="4"
      maxlength="4000"
      dir="auto"
      data-autofocus
      data-picture-prompt
      aria-describedby="{id}-cost"
      readonly={!!running}
      bind:value={prompt}></textarea>
    {#if !ask.fill}
      {#if ask.aspect}
        <p class="note">{t('fromFrame')}</p>
      {:else}
        <fieldset disabled={!!running}>
          <legend>{t('shape')}</legend>
          {#each SHAPES as [name, ratio] (name)}
            <label class="choice"
              ><input
                type="radio"
                name="{id}-shape"
                value={ratio}
                data-picture-shape={name}
                bind:group={shape}
              />
              {t(name)}</label
            >
          {/each}
        </fieldset>
      {/if}
    {/if}
    <label for="{id}-model">{t('model')}</label>
    <input
      id="{id}-model"
      type="text"
      dir="ltr"
      autocomplete="off"
      spellcheck="false"
      data-picture-model
      readonly={!!running}
      bind:value={model}
    />
    <p class="note" id="{id}-cost" data-picture-cost>{t(ask.fill ? 'fillCost' : 'cost')}</p>
    {#if running}
      <!-- the seconds change every second: a screen reader hears the start only -->
      <p class="note" data-picture-working>{t('working', { seconds })}</p>
    {/if}
    <p class="failure" role="alert" data-picture-failure>{failure}</p>
    <div class="gladoffice-dialog-actions">
      <button type="button" data-picture-cancel onclick={cancel}>{t('cancel')}</button>
      <button
        type="submit"
        class="gladoffice-dialog-primary"
        data-picture-generate
        aria-busy={!!running}
        disabled={!ready}
        >{t('generate')}{#await loadAiMark() then { default: AiMark }}<AiMark
            {lang}
          />{:catch}<!-- no mark -->{/await}</button
      >
    </div>
  </form>
</dialog>

<style>
  .picture-ask {
    width: 460px;
  }
  label,
  legend {
    display: block;
    margin: 12px 0 4px;
    padding: 0;
    font-weight: 500;
  }
  textarea,
  input[type='text'] {
    box-sizing: border-box;
    width: 100%;
  }
  textarea {
    resize: vertical;
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
  }
  .choice {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    margin-inline-end: 16px;
    font-weight: 400;
    cursor: pointer;
  }
  .note {
    margin: 8px 0 0;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
  .failure {
    margin: 8px 0 0;
    color: var(--danger);
  }
  .failure:empty {
    display: none;
  }
</style>
