<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The calculator itself: one line to type or paste into, its result under it, keys, and the last
     results (docs/spec/tools.md, Calculator). -->
<script lang="ts">
  import {
    calculate,
    calculateSoFar,
    changeSign,
    decimalMark,
    writeNumber,
    type Exact,
  } from '@gladoffice/tools-core/calc'
  import { isComposing } from '@gladoffice/ui/composing'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { Delete } from 'lucide'
  import { onMount, tick } from 'svelte'
  import { currentLang } from '../../i18n/runtime.svelte'
  import CopyButton from '../CopyButton.svelte'
  import { keptNumbers } from '../kept.svelte'
  import { results } from './results.svelte'
  import { t, type CalculatorKey } from './strings'

  // A result that goes on in the next calculation keeps more digits than are shown, so that the
  // rounding of 1 ÷ 3 is gone again after × 3.
  const SHOWN = 28
  const KEPT = 32
  const LONG = 16

  const typed = keptNumbers('calculator', { text: '' })
  const text = $derived(typed.text)
  /** said after Enter only: every number typed would be too much to listen to */
  let said = $state('')
  let input: HTMLInputElement
  /** the line holds a result, selected: a digit begins anew, an operator goes on from it */
  let done = false

  const lang = $derived(currentLang())
  const outcome = $derived(calculateSoFar(text, lang))
  const shown = $derived(outcome.ok ? writeNumber(outcome.value, lang, { digits: SHOWN }) : '0')
  const problem = $derived(
    outcome.ok || outcome.error === 'empty' || outcome.error === 'incomplete'
      ? ''
      : t(outcome.error),
  )

  const plain = (value: Exact) => writeNumber(value, lang, { digits: KEPT, grouped: false })

  onMount(() => input.focus({ preventScroll: true }))

  async function change(next: string, caret = next.length) {
    done = false
    said = ''
    typed.text = next
    await tick()
    input.setSelectionRange(caret, caret)
    input.scrollLeft = caret === next.length ? input.scrollWidth : input.scrollLeft
  }

  function goOn() {
    if (done) input.setSelectionRange(text.length, text.length)
    done = false
  }

  function insert(part: string) {
    if (/^[+−×÷%]/.test(part)) goOn()
    const from = input.selectionStart ?? text.length
    const to = input.selectionEnd ?? text.length
    void change(text.slice(0, from) + part + text.slice(to), from + part.length)
  }

  function deleteLast() {
    const to = input.selectionEnd ?? text.length
    const from = input.selectionStart === to ? Math.max(0, to - 1) : (input.selectionStart ?? to)
    void change(text.slice(0, from) + text.slice(to), from)
  }

  async function equals() {
    const all = calculate(text, lang)
    if (!all.ok) {
      said = all.error === 'empty' ? '' : t(all.error)
      return
    }
    if (!done) results.add(text.trim(), all.value)
    said = t('resultIs', { result: shown })
    typed.text = plain(all.value)
    await tick()
    input.select()
    done = true
  }

  function onkeydown(event: KeyboardEvent) {
    if (isComposing(event) || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'Enter' || event.key === '=') {
      event.preventDefault()
      void equals()
    } else if (event.key === 'Escape' && text) {
      event.preventDefault()
      event.stopPropagation()
      void change('')
    } else if (event.code === 'NumpadDecimal') {
      // the key writes the keyboard's own mark, which may not be the language's
      event.preventDefault()
      insert(decimalMark(lang))
    } else if (/^[-+*/x%]$/i.test(event.key)) {
      goOn()
    }
  }

  const SIGNS: Record<string, string> = { '*': '×', x: '×', X: '×', '/': '÷', '-': '−' }

  function oninput(event: Event) {
    done = false
    said = ''
    if (isComposing(event as InputEvent)) return
    // one character for one, so the caret stays where it is
    const caret = input.selectionStart
    const pretty = text.replace(/[*xX/-]/g, (sign) => SIGNS[sign]!)
    if (pretty === text) return
    input.value = pretty
    input.setSelectionRange(caret, caret)
    typed.text = pretty
  }

  interface Key {
    face: string
    name?: CalculatorKey
    press?: () => void
    kind?: 'digit' | 'equals'
  }
  const digit = (face: string): Key => ({ face, kind: 'digit' })
  const keys = $derived<Key[]>([
    { face: 'C', name: 'clear', press: () => void change('') },
    { face: '(', name: 'openBracket' },
    { face: ')', name: 'closeBracket' },
    { face: '⌫', name: 'deleteLast', press: deleteLast },
    ...['7', '8', '9'].map(digit),
    { face: '÷', name: 'divide' },
    ...['4', '5', '6'].map(digit),
    { face: '×', name: 'multiply' },
    ...['1', '2', '3'].map(digit),
    { face: '−', name: 'subtract' },
    digit('0'),
    digit(decimalMark(lang)),
    { face: '%', name: 'percentKey' },
    { face: '+', name: 'add' },
    { face: '±', name: 'changeSign', press: () => void change(changeSign(text)) },
    { face: '=', name: 'equals', press: () => void equals(), kind: 'equals' },
  ])
</script>

<div class="calculator">
  <div class="tool-panel pad">
    <!-- a phone shows our keys, not its keyboard -->
    <input
      class="line"
      type="text"
      inputmode="none"
      dir="ltr"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      placeholder="0"
      aria-label={t('calculation')}
      aria-describedby="calculator-problem"
      bind:value={typed.text}
      bind:this={input}
      {onkeydown}
      {oninput}
    />
    <div class="answer">
      <output class={['tool-result', shown.length > LONG && 'long', problem && 'none']} dir="ltr"
        >{problem ? '–' : shown}</output
      >
      <CopyButton text={outcome.ok ? plain(outcome.value) : ''} />
    </div>
    <p class="tool-failure problem" id="calculator-problem">{problem}</p>
    <p class="visually-hidden" role="status" data-calculator-said>{said}</p>
    <div class="keys" role="group" aria-label={t('keys')} dir="ltr">
      {#each keys as { face, name, press, kind } (name ?? face)}
        <!-- the line keeps the caret while the keys are pressed -->
        <button
          type="button"
          class={['tool-button', kind, kind === 'equals' && 'primary']}
          aria-label={name && t(name)}
          title={name && t(name)}
          onpointerdown={(event) => event.preventDefault()}
          onclick={() => (press ? press() : insert(face))}
          >{#if name === 'deleteLast'}<Icon icon={Delete} size={20} />{:else}{face}{/if}</button
        >
      {/each}
    </div>
  </div>

  <section class="results" aria-labelledby="calculator-results">
    <div class="head">
      <h2 id="calculator-results">{t('lastResults')}</h2>
      {#if results.list.length}
        <button type="button" class="tool-button quiet" onclick={results.clear}
          >{t('clearResults')}</button
        >
      {/if}
    </div>
    {#if results.list.length}
      <ul>
        {#each results.list as { id, expression, value } (id)}
          {@const result = writeNumber(value, lang, { digits: SHOWN })}
          <li>
            <button
              type="button"
              title={t('useResult', { result })}
              onpointerdown={(event) => event.preventDefault()}
              onclick={() => insert(plain(value))}
            >
              <span dir="ltr">{expression} =</span>
              <strong dir="ltr">{result}</strong>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="tool-note">{t('noResults')}</p>
    {/if}
  </section>
</div>

<style>
  .calculator {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: var(--space-6);
    align-items: start;
  }
  .line {
    width: 100%;
    min-height: 44px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    font-size: 20px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  .line:focus-visible {
    outline: none;
    box-shadow: 0 2px 0 var(--accent);
  }
  .answer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
    min-height: 68px;
    margin-top: var(--space-3);
  }
  .answer output {
    flex: 1;
    min-width: 0;
    text-align: right;
  }
  .answer .long {
    font-size: 24px;
    letter-spacing: 0;
  }
  .answer .none {
    color: var(--text-muted);
  }
  .problem {
    min-height: 1.5em;
    margin-bottom: var(--space-3);
    font-size: 14px;
  }
  .keys {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-3);
  }
  .keys button {
    min-height: 52px;
    padding: 0;
    border-color: transparent;
    background: var(--bg-hover-subtle);
    font-size: 20px;
    touch-action: manipulation;
  }
  .keys .digit {
    border-color: var(--border);
    background: var(--surface);
  }
  .keys button:hover {
    background: var(--bg-hover-strong);
  }
  .keys .equals {
    grid-column: span 3;
    background: var(--accent);
  }
  .keys .equals:hover {
    background: var(--accent-dark);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--control-height);
  }
  ul {
    display: grid;
    gap: var(--space-1);
    max-height: 480px;
    margin: var(--space-3) 0 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  li button {
    display: grid;
    width: 100%;
    min-height: 44px;
    padding: var(--space-3) var(--space-4);
    border: 0;
    border-radius: var(--radius-8);
    background: none;
    color: var(--text);
    font-variant-numeric: tabular-nums;
    text-align: end;
    overflow-wrap: anywhere;
  }
  li button:hover {
    background: var(--hover-overlay);
  }
  li button:focus-visible {
    outline-offset: -2px;
  }
  li span {
    color: var(--text-secondary);
    font-size: 14px;
  }
  li strong {
    font-size: 18px;
    font-weight: 600;
  }
  @media (max-width: 600px) {
    .calculator {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
