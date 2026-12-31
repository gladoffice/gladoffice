<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // A style's prompt for an AI (docs/spec/styles-site.md, Style page, Prompt): the page's
  // prompt in an editable textarea, readable without JavaScript. Once running: Copy, Restore,
  // the text's size and estimated tokens, and the prompt in another language or made for a
  // kind, ending with the full design guide (added when the box runs) or the short rules in the
  // prompt's language where translated (a video also with the motion guide), composed here from
  // the style's prompt data (one bucket per language, fetched on the first change).
  import { onMount } from 'svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { briefBucket } from '@gladoffice/stylepick/picker/brief'
  import {
    promptDataLang,
    stylePrompt,
    withGuide,
    type FontSource,
    type PromptExample,
    type PromptKind,
    type StylePromptData,
  } from '@gladoffice/stylepick/prompt'
  import { promptGuide, videoGuides } from '../lib/prompt-guide'
  import { promptSizeLabel } from '../lib/prompt-size'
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
    fontBase: string | readonly string[]
    /** each prompt language in its own name */
    langNames: Record<string, string>
    strings: {
      copy: string
      copied: string
      /** "{size} KB · ≈ {tokens} tokens" */
      size: string
      /** the size's tooltip: the token count is an estimate */
      sizeNote: string
      selected: string
      restore: string
      /** the DESIGN.md choice's Download DESIGN.md */
      download: string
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
  const uid = $props.id()

  const KINDS: PromptKind[] = [
    'deck',
    'site',
    'poster',
    'doc',
    'social',
    'card',
    'video',
    'picture',
    'designmd',
  ]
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

  // the reader's last choices, in this browser (docs/spec/styles-site.md, Prompt)
  const MEMORY = 'gladoffice.styles.promptOptions'
  function recall(): boolean {
    let saved: Record<string, unknown>
    try {
      saved = JSON.parse(localStorage.getItem(MEMORY) ?? '{}') ?? {}
    } catch {
      return false
    }
    let changed = false
    const take = <T,>(value: unknown, ok: readonly T[], set: (v: T) => void, now: T) => {
      if (ok.includes(value as T) && value !== now) {
        set(value as T)
        changed = true
      }
    }
    take(saved.lang, SITE_LANGS as readonly string[], (v) => (promptLang = v), promptLang)
    take(saved.kind, ['any', ...KINDS] as const, (v) => (kind = v), kind)
    take(saved.fontSource, FONT_SOURCES, (v) => (fontSource = v), fontSource)
    take(saved.withLinks, [true, false], (v) => (withLinks = v), withLinks)
    take(saved.withShortGuide, [true, false], (v) => (withShortGuide = v), withShortGuide)
    return changed
  }
  $effect(() => {
    const choice = { lang: promptLang, kind, fontSource, withLinks, withShortGuide }
    if (!ready) return
    try {
      localStorage.setItem(MEMORY, JSON.stringify(choice))
    } catch {
      // storage blocked: the choices just are not remembered
    }
  })
  let area: HTMLTextAreaElement | undefined = $state()
  const edited = $derived(value !== original)

  // the text's size and estimated tokens as it now stands, recounted shortly after each input
  let size = $state('')
  let counted = false
  $effect(() => {
    const now = value
    const textLang = promptLang
    const count = () => {
      size = promptSizeLabel(now, textLang, lang, strings.size)
    }
    if (!counted) {
      counted = true
      count()
      return
    }
    const wait = setTimeout(count, 120)
    return () => clearTimeout(wait)
  })

  const files = new Map<string, Promise<Record<string, StylePromptData>>>()
  const file = (l: string) => {
    const url = `${base}${promptDataLang(l)}/${String(briefBucket(id)).padStart(2, '0')}.json`
    let got = files.get(url)
    if (!got) {
      // a server error is not the bucket: the language chosen again asks for it again
      got = fetch(url).then((r) => {
        if (r.ok) return r.json()
        files.delete(url)
        return {}
      })
      got.catch(() => files.delete(url))
      files.set(url, got)
    }
    return got
  }

  let request = 0
  async function compose() {
    const mine = ++request
    const before = value
    const next = await stylePrompt(await file(promptLang), id, {
      lang: promptLang,
      purpose: 'user',
      ...(kind === 'any' ? {} : { kind, plan: true }),
      ...(withLinks ? { examples: examples[kind] } : {}),
      // a video ends with the design guide, then the motion guide (styles-site.md, Prompt)
      ...(kind === 'video'
        ? await videoGuides(withShortGuide, promptLang)
        : { guide: await promptGuide(withShortGuide, promptLang) }),
      fonts: { source: fontSource, base: fontBase },
    })
    if (mine !== request || !next) return
    original = next
    // an edit typed while the data loaded stays
    if (value === before) value = next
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
  /** the text as it now stands, edits included, saved as DESIGN.md in UTF-8 */
  function download() {
    const url = URL.createObjectURL(new Blob([value], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'DESIGN.md'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
  function copy() {
    const clipboard = navigator.clipboard
    if (!clipboard?.writeText) return select()
    clipboard.writeText(value).then(() => say(strings.copied), select)
  }

  onMount(() => {
    // the controls appear once the prompt carries its guide, so Copy never copies a half prompt
    const show = () => (ready = true)
    if (recall()) return void compose().finally(show)
    // the page's own prompt gains the full guide once the box runs; an edit made meanwhile stays
    promptGuide(false, lang)
      .then((guide) => {
        if (request) return
        original = withGuide(text, guide)
        if (value === text) value = original
      })
      .finally(show)
  })
</script>

<div class="prompt-tools" hidden={!ready}>
  <div class="prompt-field">
    <Select
      class="prompt-lang"
      label={strings.language}
      title={strings.language}
      bind:value={promptLang}
      options={SITE_LANGS.map((l) => ({ value: l, label: langNames[l], lang: l }))}
      onchange={compose}
    />
  </div>
  <div class="prompt-field">
    <span class="prompt-field-label" id="{uid}-kind">{strings.madeFor}</span>
    <Select
      class="prompt-kind"
      labelledby="{uid}-kind"
      bind:value={kind}
      options={[
        { value: 'any' as const, label: strings.any },
        ...KINDS.map((k) => ({ value: k, label: strings.kinds[k] })),
      ]}
      onchange={compose}
    />
  </div>
  {#if kind !== 'picture'}
    <div class="prompt-field">
      <Select
        class="prompt-fonts"
        label={strings.fonts}
        title={strings.fonts}
        bind:value={fontSource}
        options={FONT_SOURCES.map((f) => ({ value: f, label: strings.fontSources[f] }))}
        onchange={compose}
      />
    </div>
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
    <span class="prompt-size" title={strings.sizeNote}
      >{size}<span class="sr">{` (${strings.sizeNote})`}</span></span
    >
    {#if edited}
      <button class="prompt-restore" type="button" onclick={() => (value = original)}
        >{strings.restore}</button
      >
    {/if}
    {#if kind === 'designmd'}
      <button class="prompt-download" type="button" onclick={download}>{strings.download}</button>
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
