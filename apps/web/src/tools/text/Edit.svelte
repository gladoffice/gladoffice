<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { htmlLang } from '@gladoffice/i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { TextCounts } from '@gladoffice/tools-core/text'
  import { Copy, Undo2 } from 'lucide'
  import { messageForError } from '../../file-kind'
  import { currentLang } from '../../i18n/runtime.svelte'
  import type { Change } from './job'
  import { replaceAll } from './replace-all'
  import { t } from './strings'
  import { latest, type TextWork } from './work'

  let { work }: { work: TextWork } = $props()

  const uid = $props.id()
  let area: HTMLTextAreaElement
  let text = $state.raw('')
  let counts = $state.raw<TextCounts>()
  let said = $state('')
  let failure = $state('')
  /** a button has changed the text, which a phone has no key to take back */
  let changed = $state(false)

  const failed = (error: unknown) => (failure = t('failed', { error: messageForError(error) }))
  const count = latest(async (text: string) => {
    try {
      counts = await work.run('count', text)
    } catch (error) {
      failed(error)
    }
  })
  $effect(() => void count(text))

  const lang = $derived(htmlLang(currentLang()))
  const number = $derived(new Intl.NumberFormat(lang))
  const reading = (seconds: number) =>
    new Intl.NumberFormat(lang, {
      style: 'unit',
      unit: seconds < 60 ? 'second' : 'minute',
      unitDisplay: 'short',
    }).format(seconds < 60 ? seconds : Math.round(seconds / 60))
  const figures = ['characters', 'charactersNoSpaces', 'sentences', 'paragraphs', 'lines'] as const

  const caseChanges = ['upper', 'lower', 'title', 'sentence'] as const
  const lineChanges = ['sortUp', 'sortDown', 'duplicates', 'empty', 'trim'] as const

  async function change(how: Change) {
    const before = text
    said = failure = ''
    try {
      const after = await work.run('change', how, before, lang)
      // typed in meanwhile: the answer is to another text
      if (text !== before) return
      if (after === before) said = t('noChange')
      else {
        replaceAll(area, after)
        changed = true
      }
    } catch (error) {
      failed(error)
    }
  }
  function undo() {
    said = ''
    area.focus()
    document.execCommand('undo')
  }
  async function copy() {
    said = failure = ''
    try {
      await navigator.clipboard.writeText(text)
      said = t('copied')
    } catch (error) {
      failed(error)
    }
  }
</script>

{#snippet buttons(label: string, changes: readonly Change[])}
  <div class="changes" role="group" aria-label={label}>
    {#each changes as how (how)}
      <button
        type="button"
        class="tool-button"
        disabled={!text}
        data-change={how}
        onclick={() => change(how)}>{t(how)}</button
      >
    {/each}
  </div>
{/snippet}

<div class="tool-stack">
  <div class="field">
    <div class="above">
      <label for="{uid}-text">{t('text')}</label>
      <span class="tool-note" role="status">{said}</span>
      <button type="button" class="tool-button quiet" disabled={!changed} onclick={undo} data-undo
        ><Icon icon={Undo2} size={18} mirrors />{t('undo')}</button
      >
      <button type="button" class="tool-button quiet" disabled={!text} onclick={copy} data-copy
        ><Icon icon={Copy} size={18} />{t('copy')}</button
      >
    </div>
    <textarea
      id="{uid}-text"
      dir="auto"
      spellcheck="false"
      autocomplete="off"
      placeholder={t('textHint')}
      bind:this={area}
      bind:value={text}
      oninput={() => (said = failure = '')}></textarea>
  </div>
  {#if failure}<p class="tool-failure" role="alert">{failure}</p>{/if}
  <dl>
    <div class="first">
      <dt>{t('words')}</dt>
      <dd data-count="words">{number.format(counts?.words ?? 0)}</dd>
    </div>
    {#each figures as figure (figure)}
      <div>
        <dt>{t(figure)}</dt>
        <dd data-count={figure}>{number.format(counts?.[figure] ?? 0)}</dd>
      </div>
    {/each}
    <div>
      <dt>{t('reading')}</dt>
      <dd data-count="reading">{reading(counts?.readingSeconds ?? 0)}</dd>
    </div>
  </dl>
  <div class="all-changes">
    {@render buttons(t('case'), caseChanges)}
    {@render buttons(t('lines'), lineChanges)}
  </div>
</div>

<style>
  .above {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .above label {
    color: var(--text-secondary);
    font-size: 14px;
  }
  .above .tool-note {
    flex: 1;
    text-align: end;
  }
  textarea {
    display: block;
    width: 100%;
    height: clamp(200px, 38vh, 420px);
    margin-top: var(--space-2);
    padding: var(--space-5);
    border-radius: var(--radius-12);
    font-size: 16px;
    line-height: 1.6;
    resize: vertical;
  }
  dl {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(118px, 1fr));
    align-items: end;
    gap: var(--space-5) var(--space-4);
    margin: 0;
  }
  dt {
    color: var(--text-secondary);
    font-size: 14px;
  }
  dd {
    margin: 0;
    font-size: 24px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
    line-height: 1.25;
  }
  .first dd {
    font-size: 40px;
    line-height: 1.1;
  }
  .changes {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  .all-changes {
    display: grid;
    gap: var(--space-4);
  }
  @media (max-width: 600px) {
    dl {
      grid-template-columns: 1fr 1fr;
    }
    .first {
      grid-column: 1 / -1;
    }
  }
</style>
