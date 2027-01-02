<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { htmlLang } from '@gladoffice/i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { TextCounts } from '@gladoffice/tools-core/text'
  import { Undo2 } from 'lucide'
  import { messageForError } from '../../file-kind'
  import { currentLang } from '../../i18n/runtime.svelte'
  import CopyButton from '../CopyButton.svelte'
  import { kept } from '../kept.svelte'
  import type { Change } from './job'
  import { canUndo, noSteps, redone, stepped, undone, untyped, type Steps } from './steps'
  import { t } from './strings'
  import { latest, type TextWork } from './work'

  let { work }: { work: TextWork } = $props()

  const uid = $props.id()
  const own = kept('text', { text: '', steps: noSteps })
  const text = $derived(own.text)
  let counts = $state.raw<TextCounts>()
  let said = $state('')
  let failure = $state('')
  const steps = $derived(own.steps)

  const failed = (error: unknown) => (failure = t('failed', { error: messageForError(error) }))
  const count = latest(async (text: string) => {
    try {
      counts = await work.run('count', text)
    } catch (error) {
      counts = undefined
      failed(error)
    }
  })
  $effect(() => void count(text))

  const lang = $derived(htmlLang(currentLang()))
  // not `lang`: its ar-SA has other digits than the other tools
  const number = $derived(new Intl.NumberFormat(currentLang()))
  const shown = (name: keyof TextCounts, write: (n: number) => string = number.format) => {
    const n = text ? counts?.[name] : 0
    return n === undefined ? '–' : write(n)
  }
  const reading = (seconds: number) =>
    new Intl.NumberFormat(currentLang(), {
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
      else go(stepped(steps, before, after))
    } catch (error) {
      failed(error)
    }
  }
  function go(next: Steps) {
    said = failure = ''
    own.steps = next
    own.text = next.texts[next.at]!
  }
  /** the keys of undo and redo, where a button's change is next; elsewhere they are the browser's */
  function keys(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || !untyped(steps, text)) return
    const key = event.key.toLowerCase()
    const again = key === 'y' || (key === 'z' && event.shiftKey)
    if (!again && key !== 'z') return
    const next = again ? redone(steps) : undone(steps, text)
    if (next.at === steps.at) return
    event.preventDefault()
    go(next)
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
      <button
        type="button"
        class="tool-button quiet"
        disabled={!canUndo(steps, text)}
        onclick={() => go(undone(steps, text))}
        data-undo><Icon icon={Undo2} size={18} mirrors />{t('undo')}</button
      >
      <CopyButton {text} />
    </div>
    <textarea
      id="{uid}-text"
      spellcheck="false"
      autocomplete="off"
      placeholder={t('textHint')}
      bind:value={own.text}
      onkeydown={keys}
      oninput={() => (said = failure = '')}></textarea>
  </div>
  {#if failure}<p class="tool-failure" role="alert">{failure}</p>{/if}
  <dl>
    <div class="first">
      <dt>{t('words')}</dt>
      <dd data-count="words">{shown('words')}</dd>
    </div>
    {#each figures as figure (figure)}
      <div>
        <dt>{t(figure)}</dt>
        <dd data-count={figure}>{shown(figure)}</dd>
      </div>
    {/each}
    <div>
      <dt>{t('reading')}</dt>
      <dd data-count="reading">{shown('readingSeconds', reading)}</dd>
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
    /* each paragraph by its own letters, as dir="auto", with which Chrome takes 5 s for a megabyte */
    unicode-bidi: plaintext;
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
