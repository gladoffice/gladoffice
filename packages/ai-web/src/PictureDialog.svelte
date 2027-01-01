<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Generate a picture, change one, and Generative fill (docs/spec/generated-pictures.md, What
     the user does): nothing leaves before Generate; a failure keeps the description. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import { normalizeLang, type Lang, type Params } from '@gladoffice/i18n'
  import type { lazyStrings } from '@gladoffice/i18n/lazy-strings'
  import { loadAiMark } from '@gladoffice/ui/ai-mark-load'
  import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
  import { modal } from '@gladoffice/ui/modal'
  import type { MadePicture, PictureAsk } from './picture-dialog'
  import type { PictureStrings } from './picture-locales/en'
  import {
    MOST_PICTURES,
    PictureError,
    rememberPictureModel,
    type makePictures,
    type PictureMaker,
    type PictureProblem,
  } from './pictures'
  import { providerProblemText } from './provider-problems'
  import { isDesktopAi } from './settings'

  let {
    ask,
    maker,
    lang: firstLang,
    words: firstWords,
    strings,
    make,
    done,
  }: {
    ask: PictureAsk
    maker: PictureMaker
    lang: Lang
    words: PictureStrings
    strings: ReturnType<typeof lazyStrings<PictureStrings>>
    make: typeof makePictures
    done: (made: MadePicture | null) => void
  } = $props()

  const id = $props.id()
  // svelte-ignore state_referenced_locally
  let said = $state.raw({ lang: firstLang, words: firstWords })
  const lang = $derived(said.lang)
  const t = (key: keyof PictureStrings, params: Params = {}) =>
    strings.text(said.words, said.lang, key, { provider: maker.name, ...params })
  // the shell writes a language switch on the page, whichever editor asked
  $effect(() => {
    const page = document.documentElement
    const observer = new MutationObserver(async () => {
      const next = normalizeLang(page.lang)
      const words = await strings.stringsFor(next)
      if (next === normalizeLang(page.lang)) said = { lang: next, words }
    })
    observer.observe(page, { attributes: true, attributeFilter: ['lang'] })
    return () => observer.disconnect()
  })
  const SHAPES = [
    ['landscape', 3 / 2],
    ['square', 1],
    ['portrait', 2 / 3],
  ] as const

  let prompt = $state('')
  // svelte-ignore state_referenced_locally
  let model = $state(maker.model)
  let shape = $state<number>(SHAPES[0][1])
  let count = $state(1)
  let change = $state(false)
  /** several came: the user takes one */
  let choice = $state.raw<{ url: string; made: MadePicture }[]>([])
  let seconds = $state(0)
  let running = $state<AbortController | null>(null)
  let problem = $state<PictureProblem | 'unreadable' | null>(null)
  let failure = $state('')
  $effect(() => {
    let current = true
    if (!problem) failure = ''
    else void failureText(problem).then((text) => current && (failure = text))
    return () => (current = false)
  })
  const ready = $derived(!!prompt.trim() && !!model.trim() && !running)

  let dialog: HTMLDialogElement
  const cancel = () => {
    running?.abort()
    done(null)
  }
  /** Escape: never the end of pictures already paid for */
  const escape = () => {
    if (!choice.length) cancel()
    // the browser can close a dialog without asking (modal.ts)
    else if (!dialog.open) dialog.showModal()
  }
  onDestroy(() => {
    running?.abort()
    for (const { url } of choice) URL.revokeObjectURL(url)
  })

  async function failureText(problem: PictureProblem | 'unreadable'): Promise<string> {
    if (problem === 'refused' || problem === 'changed' || problem === 'unreadable')
      return t(problem)
    if (problem === 'no-picture') return t('noPicture')
    return providerProblemText(problem, lang, isDesktopAi())
  }

  async function generate(event: SubmitEvent) {
    event.preventDefault()
    if (!ready) return
    const run = (running = new AbortController())
    problem = null
    seconds = 0
    const clock = setInterval(() => seconds++, 1000)
    const asked = { prompt: prompt.trim(), model: model.trim() }
    const request = { ...asked, aspect: ask.aspect ?? shape, count }
    const changed = change
    try {
      const [fill, image] = await Promise.all([ask.fill?.(), changed ? ask.image?.() : undefined])
      const blobs = await make(
        maker,
        { ...request, ...(fill ? { fill } : {}), ...(image ? { image } : {}) },
        run.signal,
      )
      rememberPictureModel(maker, asked.model)
      const made = blobs.map((blob) => ({ blob, ...asked, changed, by: maker.name }))
      if (made.length === 1) done(made[0]!)
      else choice = made.map((one) => ({ url: URL.createObjectURL(one.blob), made: one }))
    } catch (error) {
      if (run.signal.aborted) return
      // anything else went wrong with the picture to send, before the request
      problem = error instanceof PictureError ? error.problem : 'unreadable'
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
  bind:this={dialog}
  use:modal={{ onClose: escape }}
  {@attach dialogFrameStyles}
>
  <form class="gladoffice-form" onsubmit={generate}>
    <div class="gladoffice-dialog-header">
      <h2 class="gladoffice-dialog-title" id="{id}-title">{t(ask.fill ? 'fillTitle' : 'title')}</h2>
      {#if !choice.length}
        <button
          type="button"
          class="gladoffice-dialog-close"
          data-close
          aria-label={t('close')}
          onclick={cancel}
        ></button>
      {/if}
    </div>
    {#if choice.length}
      <p id="{id}-choose">{t('choose')}</p>
      <div class="choice-of" role="group" aria-labelledby="{id}-choose" data-picture-choice>
        {#each choice as { url, made }, i (url)}
          <button
            type="button"
            onclick={() => done(made)}
            {@attach (button) => {
              if (i === 0) button.focus()
            }}><img src={url} alt={t('option', { number: i + 1 })} /></button
          >
        {/each}
      </div>
    {:else}
      {#if ask.image}
        <label class="choice"
          ><input type="checkbox" disabled={!!running} data-picture-change bind:checked={change} />
          {t('change')}</label
        >
      {/if}
      <label for="{id}-prompt"
        >{t(ask.fill ? 'fillPrompt' : change ? 'changePrompt' : 'prompt')}</label
      >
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
      {#if maker.several && !ask.fill}
        <fieldset disabled={!!running} aria-describedby="{id}-each">
          <legend>{t('count')}</legend>
          {#each { length: MOST_PICTURES }, i (i)}
            <label class="choice"
              ><input
                type="radio"
                name="{id}-count"
                value={i + 1}
                data-picture-count={i + 1}
                bind:group={count}
              />
              {i + 1}</label
            >
          {/each}
          <p class="note" id="{id}-each" data-picture-each>{t('each')}</p>
        </fieldset>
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
      <p class="note" id="{id}-cost" data-picture-cost>
        {t(ask.fill ? 'fillCost' : change ? 'changeCost' : 'cost')}
      </p>
      <!-- the seconds change every second: a screen reader hears the start only -->
      <p class="said" role="status" data-picture-said>
        {running ? t('working', { seconds: 0 }) : ''}
      </p>
      {#if running}
        <p class="note" data-picture-working>{t('working', { seconds })}</p>
      {/if}
      <p class="failure" role="alert" data-picture-failure>{failure}</p>
    {/if}
    <div class="gladoffice-dialog-actions">
      <button type="button" data-picture-cancel onclick={cancel}>{t('cancel')}</button>
      {#if !choice.length}<button
          type="submit"
          class="gladoffice-dialog-primary"
          data-picture-generate
          aria-busy={!!running}
          disabled={!ready}
          >{t('generate')}{#await loadAiMark() then { default: AiMark }}<AiMark
              {lang}
            />{:catch}<!-- no mark -->{/await}</button
        >{/if}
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
  .choice-of {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .choice-of button {
    height: auto;
    padding: 4px;
    cursor: pointer;
  }
  .choice-of img {
    display: block;
    width: 100%;
    max-height: 32vh;
    object-fit: contain;
  }
  .note {
    margin: 8px 0 0;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
  .said {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .failure {
    margin: 8px 0 0;
    color: var(--danger);
  }
  .failure:empty {
    display: none;
  }
</style>
