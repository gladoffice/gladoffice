<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- How old somebody is on a day, and when the next birthday is. -->
<script lang="ts">
  import { isoDate } from '@gladoffice/i18n/calendar'
  import { ageOn } from '@gladoffice/tools-core/dates'
  import DateField from '@gladoffice/ui/svelte/DateField.svelte'
  import { currentLang } from '../../i18n/runtime.svelte'
  import CopyButton from '../CopyButton.svelte'
  import { kept } from '../kept.svelte'
  import { t } from './strings'
  import { dateFieldLabels, dateText, spanText } from './words'

  const today = isoDate(new Date())
  // the second only once it was chosen: today is another day tomorrow
  const own = kept<{ born: string; on?: string }>('age', { born: '' })
  const born = $derived(own.born)
  const on = $derived(own.on ?? today)

  const lang = $derived(currentLang())
  const labels = $derived(dateFieldLabels())
  const age = $derived(born && on ? ageOn(born, on) : undefined)
  const birthday = $derived(!!age && age.years > 0 && !age.months && !age.days)
</script>

<div class="tool-stack">
  <div class="tool-row">
    <div class="tool-field date">
      <label for="dates-born">{t('born')}</label>
      <DateField id="dates-born" {lang} {labels} label={t('born')} bind:value={own.born} />
    </div>
    <div class="tool-field date">
      <label for="dates-on">{t('on')}</label>
      <DateField
        id="dates-on"
        {lang}
        {labels}
        label={t('on')}
        bind:value={() => on, (date) => (own.on = date)}
      />
    </div>
  </div>
  <div class="answer" aria-live="polite">
    {#if age}
      <div class="line">
        <p class="tool-result" data-result="age">{spanText(age)}</p>
        <CopyButton text={spanText(age)} label={t('copyResult')} />
      </div>
      <p>{t('lived', { days: t('days', { n: age.total }) })}</p>
      {#if birthday && on === today}<p>{t('birthday')}</p>{/if}
      {#if age.next}
        <p>
          {t('nextBirthday', {
            date: dateText(age.next.date),
            days: t('days', { n: age.next.days }),
            age: new Intl.NumberFormat(lang).format(age.next.age),
          })}
        </p>
      {/if}
      {#if born.endsWith('-02-29')}<p>{t('leapBirth')}</p>{/if}
    {:else}
      <p class="tool-note">{t(age === null ? 'notBorn' : 'chooseBirth')}</p>
    {/if}
  </div>
</div>

<style>
  .date {
    flex: 0 1 220px;
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
  .tool-result {
    font-size: clamp(26px, 5vw, 44px);
  }
  .answer p:not(.tool-result) {
    margin: var(--space-2) 0 0;
  }
</style>
