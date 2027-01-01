<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    loanFromAmount,
    loanFromPayment,
    readNumber,
    termInMonths,
    writeNumber,
    type Exact,
  } from '@gladoffice/tools-core/calc'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { currentLang } from '../../i18n/runtime.svelte'
  import CopyButton from '../CopyButton.svelte'
  import { kept, keptNumbers } from '../kept.svelte'
  import NumberField from './NumberField.svelte'
  import { t } from './strings'

  interface Asked {
    /** what is asked; the other one is given */
    wanted: 'payment' | 'amount'
    unit: 'years' | 'months'
  }
  const asked = kept<Asked>('loan', { wanted: 'payment', unit: 'years' })
  const typed = keptNumbers('loan', { payment: '', amount: '', rate: '', term: '' })

  const lang = $derived(currentLang())
  const wanted = $derived(asked.wanted)
  const known = $derived(wanted === 'payment' ? 'amount' : 'payment')
  const months = $derived.by(() => {
    const value = readNumber(typed.term, lang)
    return value && termInMonths(value, asked.unit)
  })
  const yearly = $derived(readNumber(typed.rate, lang))
  const money = $derived(readNumber(typed[known], lang))
  const wrongMoney = $derived(!!money && money.n < 0n)
  const loan = $derived(
    money && yearly && months
      ? (known === 'amount' ? loanFromAmount : loanFromPayment)(money, yearly, months)
      : null,
  )
  const names = { payment: 'monthlyPayment', amount: 'loanAmount' } as const

  const written = (value: Exact) => writeNumber(value, lang, { places: 2 })
</script>

<div class="tool-stack">
  <div class="tool-panel fields">
    <div class="tool-field wanted">
      <label for="loan-wanted">{t('workOut')}</label>
      <Select
        id="loan-wanted"
        bind:value={asked.wanted}
        options={[
          { value: 'payment', label: t('monthlyPayment') },
          { value: 'amount', label: t('loanAmount') },
        ]}
      />
    </div>
    <NumberField
      label={t(names[known])}
      example={known === 'amount' ? '200000' : '1000'}
      bind:value={typed[known]}
      problem={wrongMoney ? t('notANumber') : ''}
    />
    <NumberField
      label={t('yearlyRate')}
      example="4"
      bind:value={typed.rate}
      problem={money && !wrongMoney && yearly && months && !loan ? t('rateRange') : ''}
    />
    <div class="term">
      <NumberField
        label={t('term')}
        example="25"
        bind:value={typed.term}
        problem={readNumber(typed.term, lang) && !months ? t('termRange') : ''}
      />
      <div class="unit">
        <Select
          label={t('termUnit')}
          bind:value={asked.unit}
          options={[
            { value: 'years', label: t('years') },
            { value: 'months', label: t('months') },
          ]}
        />
      </div>
    </div>
  </div>

  <div class="answer">
    <div role="status">
      <p class="tool-note">{t(names[wanted])}</p>
      <p class={['tool-result', !loan && 'none']} dir="ltr">{loan ? written(loan[wanted]) : '–'}</p>
    </div>
    <CopyButton text={loan ? writeNumber(loan[wanted], lang, { places: 2, grouped: false }) : ''} />
  </div>
  {#if loan}
    <dl>
      <div>
        <dt>{t('interestInAll')}</dt>
        <dd dir="ltr">{written(loan.interest)}</dd>
      </div>
      <div>
        <dt>{t('paidInAll')}</dt>
        <dd dir="ltr">{written(loan.total)}</dd>
      </div>
    </dl>
  {/if}
  <p class="tool-note">{t('loanNote')}</p>
</div>

<style>
  .fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-5);
    align-items: start;
  }
  .term {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--space-3);
    align-items: start;
  }
  /* level with the field, whose label stands over it */
  .unit {
    display: grid;
    padding-top: 27px;
  }
  .answer {
    display: flex;
    align-items: end;
    gap: var(--space-4);
  }
  .none {
    color: var(--text-muted);
  }
  dl {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-5) 48px;
    margin: 0;
  }
  dt {
    color: var(--text-secondary);
    font-size: 14px;
  }
  dd {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 600px) {
    .fields {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
