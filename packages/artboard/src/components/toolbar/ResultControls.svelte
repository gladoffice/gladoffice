<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { TextCalc } from '../../types'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { MAX_DECIMALS, numberInputs, type ResultElement } from '../../calc/model'
  import { calcModule, loadCalc } from '../../calc/load'
  import Popover from '../ui/Popover.svelte'
  import { GHOST_BTN } from './shared'

  /**
   * A calculated result's formula and number format (docs/spec/editors/presentation.md,
   * Interactive slides); its font, size and colour are the text toolbar's.
   */
  let { el }: { el: ResultElement } = $props()
  const FIELD = 'field'

  // the evaluator is loaded for a document with a result; this only waits for it
  let calc = $state.raw(calcModule())
  if (!calcModule()) void loadCalc().then((m) => (calc = m))

  const set = (patch: Partial<TextCalc>) =>
    editor.updateElements([el.id], (e) => {
      if (e.type === 'text' && e.calc) Object.assign(e.calc, patch)
    })

  const names = $derived(numberInputs(editor.doc).map((input) => input.fieldName))
  const problem = $derived(calc?.formulaProblem(editor.doc, el.calc))
  /** the formula's problem in words */
  const message = $derived.by(() => {
    if (!problem) return ''
    const name = String(problem.detail ?? '')
    switch (problem.code) {
      case 'empty':
        return t('The formula is empty')
      case 'too-long':
        return t('The formula is too long')
      case 'unknown-name':
        return t('Unknown name “{name}”', { name })
      case 'unknown-function':
        return t('Unknown function “{name}”', { name })
      case 'arity':
        return t('{name}() has the wrong number of arguments', { name })
      case 'not-finite':
        return t('The result is not a number')
      default:
        return typeof problem.detail === 'number'
          ? t('The formula has a mistake near character {n}', { n: problem.detail })
          : t('The formula has a mistake')
    }
  })
</script>

<Popover width={272}>
  {#snippet trigger(open)}
    <button
      type="button"
      class="{GHOST_BTN} {open ? 'open' : ''}"
      data-result-formula
      data-command="toolbar.result.Formula">{t('Formula')}</button
    >
  {/snippet}
  {#snippet children()}
    <div class="fields">
      <label
        >{t('Formula')}<input
          class="{FIELD} formula"
          value={el.calc.formula}
          maxlength="200"
          spellcheck="false"
          onchange={(e) => set({ formula: e.currentTarget.value })}
        /></label
      >
      <p class="problem" role="status" aria-live="polite" data-formula-problem>{message}</p>
      <p class="hint" data-formula-inputs>
        {names.length
          ? t('Inputs: {names}', { names: names.join(', ') })
          : t('No number inputs yet')}
      </p>
      <label
        >{t('Decimals')}<input
          type="number"
          min="0"
          max={MAX_DECIMALS}
          step="1"
          class="field-number artboard-number"
          value={el.calc.decimals}
          onchange={(e) => {
            const n = Number(e.currentTarget.value)
            if (
              e.currentTarget.value.trim() !== '' &&
              Number.isInteger(n) &&
              n >= 0 &&
              n <= MAX_DECIMALS
            )
              set({ decimals: n })
            else e.currentTarget.value = String(el.calc.decimals)
          }}
        /></label
      >
      <div class="pair">
        <label
          >{t('Prefix')}<input
            class={FIELD}
            value={el.calc.prefix}
            maxlength="40"
            onchange={(e) => set({ prefix: e.currentTarget.value })}
          /></label
        >
        <label
          >{t('Suffix')}<input
            class={FIELD}
            value={el.calc.suffix}
            maxlength="40"
            onchange={(e) => set({ suffix: e.currentTarget.value })}
          /></label
        >
      </div>
    </div>
  {/snippet}
</Popover>

<style>
  .open {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }

  .problem {
    margin: 0;
    color: var(--danger);
  }

  .problem:empty {
    display: none;
  }

  .hint {
    margin: 0;
    color: var(--color-ink-400);
    overflow-wrap: anywhere;
  }

  .field-number {
    width: 100%;
  }

  .field {
    width: 100%;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-800);
  }

  .formula {
    font-family: ui-monospace, monospace;
  }
</style>
