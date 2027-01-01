<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The four questions about percentages, each with its own two numbers. -->
<script lang="ts">
  import {
    percentChange,
    percentOf,
    priceLess,
    readNumber,
    whatPercent,
    writeNumber,
    type Exact,
  } from '@gladoffice/tools-core/calc'
  import { currentLang } from '../../i18n/runtime.svelte'
  import CopyButton from '../CopyButton.svelte'
  import { keptNumbers } from '../kept.svelte'
  import NumberField from './NumberField.svelte'
  import { t, type CalculatorKey } from './strings'

  interface Question {
    title: CalculatorKey
    fields: [CalculatorKey, CalculatorKey]
    examples: [string, string]
    /** null: there is no percentage of zero */
    answer: (first: Exact, second: Exact) => Exact | null
    unit?: '%'
    note?: (first: Exact, second: Exact) => string
  }

  const lang = $derived(currentLang())
  const written = (value: Exact) => writeNumber(value, lang, { digits: 12 })

  const questions: Question[] = [
    {
      title: 'partTitle',
      fields: ['percentField', 'amount'],
      examples: ['15', '80'],
      answer: percentOf,
    },
    {
      title: 'shareTitle',
      fields: ['part', 'whole'],
      examples: ['12', '80'],
      answer: whatPercent,
      unit: '%',
    },
    {
      title: 'changeTitle',
      fields: ['before', 'after'],
      examples: ['80', '100'],
      answer: percentChange,
      unit: '%',
    },
    {
      title: 'discountTitle',
      fields: ['price', 'discount'],
      examples: ['60', '20'],
      answer: (price, percent) => priceLess(price, percent).price,
      note: (price, percent) => t('saved', { amount: written(priceLess(price, percent).saved) }),
    },
  ]

  /** the two numbers of each question, in order */
  const typed = keptNumbers(
    'percent',
    Object.fromEntries(questions.flatMap((_, at) => [2 * at, 2 * at + 1]).map((at) => [at, ''])),
  )

  function answered({ answer, unit, note }: Question, at: number) {
    const first = readNumber(typed[2 * at]!, lang)
    const second = readNumber(typed[2 * at + 1]!, lang)
    if (!first || !second) return null
    const value = answer(first, second)
    if (!value) return { problem: t('noPercentOfZero') }
    return {
      text: unit ? withPercent(written(value)) : written(value),
      copied: writeNumber(value, lang, { digits: 12, grouped: false }),
      note: note?.(first, second),
    }
  }

  /** the sign where the language puts it: `25%`, `25 %`, `%25` */
  const withPercent = (number: string) =>
    new Intl.NumberFormat(lang, { style: 'percent', numberingSystem: 'latn' })
      .format(0)
      .replace('0', number)
</script>

<div class="tool-stack">
  {#each questions as question, at (question.title)}
    {@const result = answered(question, at)}
    <section class="tool-panel" aria-labelledby="percent-{question.title}">
      <h2 id="percent-{question.title}">{t(question.title)}</h2>
      <div class="row">
        {#each [0, 1] as const as n (n)}
          <NumberField
            label={t(question.fields[n])}
            example={question.examples[n]}
            bind:value={typed[2 * at + n]!}
          />
        {/each}
        <div class="answer">
          <div role="status">
            {#if result?.problem}
              <p class="tool-failure">{result.problem}</p>
            {:else if result?.text}
              <p class="tool-result"><bdi dir="ltr">{result.text}</bdi></p>
              {#if result.note}<p class="tool-note">{result.note}</p>{/if}
            {:else}
              <p class="tool-result none">–</p>
            {/if}
          </div>
          <CopyButton
            text={result?.copied ?? ''}
            label={t('copyAnswer', { question: t(question.title) })}
          />
        </div>
      </div>
    </section>
  {/each}
</div>

<style>
  .tool-stack {
    gap: var(--space-4);
  }
  .row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr)) minmax(0, 1.6fr);
    gap: var(--space-5);
    align-items: start;
    margin-top: var(--space-4);
  }
  .answer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
    /* level with the fields, whose labels stand over them */
    padding-top: 22px;
    text-align: end;
  }
  .tool-result {
    font-size: 30px;
  }
  .none {
    color: var(--text-muted);
  }
  @media (max-width: 600px) {
    .row {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .answer {
      grid-column: 1 / -1;
      padding-top: 0;
    }
  }
</style>
