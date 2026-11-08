<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // A style's prompt for an AI (docs/spec/styles-site.md, Style page, Prompt): the page's
  // prompt in an editable textarea, readable without JavaScript. Once running: Copy, Restore,
  // and the prompt in another language or made for a kind, ending with the full design guide
  // (added when the box runs) or the short rules in the prompt's language where translated,
  // composed here from the style's prompt data (one bucket per language, fetched on the first
  // change).
  import { onMount } from 'svelte'
  import { briefBucket } from '../../../../packages/stylepick/src/picker/brief'
  import {
    promptDataLang,
    stylePrompt,
    withGuide,
    type FontSource,
    type PromptExample,
    type PromptKind,
    type StylePromptData,
  } from '../../../../packages/stylepick/src/prompt/index'
  import { promptGuide } from '../lib/prompt-guide'
  import { SITE_LANGS } from '../lib/types'

  interface Props {
    /** the page's language */
    lang: string
    id: string
    /** the page's prompt (Any, in the page's language), without the design guide */
    text: string
    /** where the prompt data buckets are, `<base><lang>/<NN>.json` */
    base: string
    /** the example links for each Made for choice (lib/prompt-examples.ts) */
    examples: Record<PromptKind | 'any', PromptExample[]>
    /** the font site, absolute, for the prompt's Fonts section */
    fontBase: string
    /** each prompt language in its own name */
    langNames: Record<string, string>
    strings: {
      copy: string
      copied: string
      selected: string
      restore: string
      language: string
      madeFor: string
      any: string
      examples: string
      shortGuide: string
      fonts: string
      fontSources: Record<FontSource, string>
      kinds: Record<PromptKind, string>
    }
  }
  let { lang, id, text, base, examples, fontBase, langNames, strings }: Props = $props()

  const KINDS: PromptKind[] = ['deck', 'site', 'poster', 'doc', 'social', 'card', 'picture']
  const FONT_SOURCES: FontSource[] = ['gladoffice', 'google', 'download']
  let ready = $state(false)
  // the page's own prompt until the reader chooses another
  // svelte-ignore state_referenced_locally
  let original = $state(text)
  // svelte-ignore state_referenced_locally
  let value = $state(text)
  // svelte-ignore state_referenced_locally
  let promptLang = $state(lang)
  let kind = $state<PromptKind | 'any'>('any')
  let fontSource = $state<FontSource>('gladoffice')
  let withLinks = $state(true)
  let withShortGuide = $state(false)
  let status = $state('')
  let area: HTMLTextAreaElement | undefined = $state()
  const edited = $derived(value !== original)

  const files = new Map<string, Promise<Record<string, StylePromptData>>>()
  const file = (l: string) => {
    const url = `${base}${promptDataLang(l)}/${String(briefBucket(id)).padStart(2, '0')}.json`
    let got = files.get(url)
    if (!got) {
      got = fetch(url).then((r) => (r.ok ? r.json() : {}))
      got.catch(() => files.delete(url))
      files.set(url, got)
    }
    return got
  }

  let request = 0
  async function compose() {
    const mine = ++request
    const next = await stylePrompt(await file(promptLang), id, {
      lang: promptLang,
      purpose: 'user',
      ...(kind === 'any' ? {} : { kind, plan: true }),
      ...(withLinks ? { examples: examples[kind] } : {}),
      guide: await promptGuide(withShortGuide, promptLang),
      fonts: { source: fontSource, base: fontBase },
    })
    if (mine !== request || !next) return
    original = next
    value = next
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  function say(message: string) {
    status = message
    clearTimeout(timer)
    timer = setTimeout(() => (status = ''), 2500)
  }
  function select() {
    area?.focus()
    area?.select()
    say(strings.selected)
  }
  function copy() {
    const clipboard = navigator.clipboard
    if (!clipboard?.writeText) return select()
    clipboard.writeText(value).then(() => say(strings.copied), select)
  }

  onMount(() => {
    ready = true
    // the page's own prompt gains the full guide once the box runs
    const mine = request
    promptGuide(false, lang).then((guide) => {
      if (mine !== request) return
      original = withGuide(text, guide)
      value = original
    })
  })
</script>

<div class="prompt-tools" hidden={!ready}>
  <label class="prompt-field">
    <span class="sr">{strings.language}</span>
    <select
      class="prompt-lang"
      title={strings.language}
      bind:value={promptLang}
      onchange={compose}
      autocomplete="off"
    >
      {#each SITE_LANGS as l (l)}
        <option value={l} lang={l}>{langNames[l]}</option>
      {/each}
    </select>
  </label>
  <label class="prompt-field">
    <span class="prompt-field-label">{strings.madeFor}</span>
    <select class="prompt-kind" bind:value={kind} onchange={compose} autocomplete="off">
      <option value="any">{strings.any}</option>
      {#each KINDS as k (k)}
        <option value={k}>{strings.kinds[k]}</option>
      {/each}
    </select>
  </label>
  {#if kind !== 'picture'}
    <label class="prompt-field">
      <span class="sr">{strings.fonts}</span>
      <select
        class="prompt-fonts"
        title={strings.fonts}
        bind:value={fontSource}
        onchange={compose}
        autocomplete="off"
      >
        {#each FONT_SOURCES as f (f)}
          <option value={f}>{strings.fontSources[f]}</option>
        {/each}
      </select>
    </label>
    <label class="prompt-field prompt-links">
      <input type="checkbox" bind:checked={withLinks} onchange={compose} />
      <span>{strings.examples}</span>
    </label>
    <label class="prompt-field prompt-links">
      <input type="checkbox" bind:checked={withShortGuide} onchange={compose} />
      <span>{strings.shortGuide}</span>
    </label>
  {/if}
  <span class="prompt-actions">
    {#if edited}
      <button class="prompt-restore" type="button" onclick={() => (value = original)}
        >{strings.restore}</button
      >
    {/if}
    <button class="prompt-copy" type="button" data-prompt-copy onclick={copy}
      >{status === strings.copied ? strings.copied : strings.copy}</button
    >
  </span>
</div>
<textarea
  class="prompt-text"
  lang={promptLang}
  dir="ltr"
  rows="16"
  spellcheck="false"
  aria-labelledby="prompt"
  bind:this={area}
  bind:value></textarea>
<p class="prompt-status sr" aria-live="polite">{status}</p>
