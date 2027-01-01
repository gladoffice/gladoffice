<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { asciiDigits } from '@gladoffice/platform/digits'
  import {
    countdownText,
    hasEnded,
    leftOf,
    LONGEST,
    type Countdown,
  } from '@gladoffice/tools-core/timer'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { X } from 'lucide'
  import { currentLang } from '../../i18n/runtime.svelte'
  import { kept } from '../kept.svelte'
  import Stage from './Stage.svelte'
  import { t } from './strings'
  import {
    allowNotification,
    moreTime,
    options,
    pauseTimer,
    removeTimer,
    setOption,
    startOver,
    startTimer,
    stopRinging,
    timers,
  } from './timers.svelte'

  const MINUTE = 60_000
  const quick = [1, 3, 5, 10, 15, 30, 60]

  const lang = $derived(currentLang())
  const minutes = $derived(
    new Intl.NumberFormat(lang, { style: 'unit', unit: 'minute', unitDisplay: 'short' }),
  )
  const clock = $derived(new Intl.DateTimeFormat(lang, { timeStyle: 'short' }))

  const parts = ['hours', 'minutes', 'seconds'] as const
  const typed = kept('timer', { hours: '0', minutes: '5', seconds: '0' })
  const number = (text: string) => {
    const digits = asciiDigits(text).trim()
    return /^\d*$/.test(digits) ? Number(digits) : NaN
  }
  /** 90 minutes are as good as an hour and a half; NaN for what is no number */
  const length = $derived(
    (number(typed.hours) * 3600 + number(typed.minutes) * 60 + number(typed.seconds)) * 1000,
  )
  const possible = $derived(length > 0 && length <= LONGEST)

  let blocked = $state(false)

  function stateOf(timer: Countdown): string {
    if (hasEnded(timer)) return t('over')
    return timer.ends === null ? t('paused') : t('endsAt', { time: clock.format(timer.ends) })
  }
</script>

<div class="tool-stack">
  {#if timers.list.length}
    <div class={['timers', timers.list.length > 1 && 'several']}>
      {#each timers.list as timer (timer.id)}
        {@const over = hasEnded(timer)}
        <Stage
          label={t('timer')}
          digits={countdownText(leftOf(timer, timers.now))}
          {over}
          small={timers.list.length > 1}
        >
          {#snippet corner()}
            <button
              type="button"
              class="tool-button quiet icon"
              aria-label={t('remove')}
              title={t('remove')}
              onclick={() => removeTimer(timer.id)}><Icon icon={X} size={18} /></button
            >
          {/snippet}
          {#snippet note()}
            <div class="left" aria-hidden="true">
              <span style="width: {(leftOf(timer, timers.now) / timer.length) * 100}%"></span>
            </div>
            <p class={['state', !over && 'tool-note']} role="status">{stateOf(timer)}</p>
          {/snippet}
          {#snippet actions()}
            {#if over}
              {#if timers.ringing}
                <button type="button" class="tool-button primary" onclick={stopRinging}
                  >{t('stopSound')}</button
                >
              {/if}
              <button
                type="button"
                class={['tool-button', !timers.ringing && 'primary']}
                onclick={() => startOver(timer.id)}>{t('startOver')}</button
              >
            {:else}
              <button type="button" class="tool-button primary" onclick={() => pauseTimer(timer.id)}
                >{timer.ends === null ? t('goOn') : t('pause')}</button
              >
              {#if timer.ends === null}
                <button type="button" class="tool-button" onclick={() => startOver(timer.id)}
                  >{t('startOver')}</button
                >
              {/if}
            {/if}
            <button type="button" class="tool-button" onclick={() => moreTime(timer.id, MINUTE)}
              >{t('moreTime', { time: minutes.format(1) })}</button
            >
          {/snippet}
        </Stage>
      {/each}
    </div>
  {/if}

  <form
    class="tool-panel set"
    onsubmit={(event) => {
      event.preventDefault()
      if (possible) startTimer(length)
    }}
  >
    <div class="parts" dir="ltr">
      {#each parts as part, at (part)}
        {#if at}<span aria-hidden="true">:</span>{/if}
        <label>
          <input
            type="text"
            inputmode="numeric"
            maxlength="3"
            autocomplete="off"
            aria-invalid={Number.isNaN(number(typed[part])) || undefined}
            bind:value={typed[part]}
            onfocus={({ currentTarget }) => currentTarget.select()}
          />
          {t(part)}
        </label>
      {/each}
    </div>
    <!-- beside a countdown, its own button is the one to see -->
    <button
      type="submit"
      class={['tool-button', !timers.list.length && 'primary']}
      disabled={!possible}>{t('start')}</button
    >
    <div class="quick">
      {#each quick as each (each)}
        <button type="button" class="tool-button" onclick={() => startTimer(each * MINUTE)}
          >{minutes.format(each)}</button
        >
      {/each}
    </div>
  </form>

  <div class="options">
    <label>
      <input
        type="checkbox"
        checked={options.sound}
        onchange={({ currentTarget }) => setOption('sound', currentTarget.checked)}
      />
      {t('sound')}
    </label>
    {#if 'Notification' in window}
      <label>
        <input
          type="checkbox"
          checked={options.notification}
          onchange={async ({ currentTarget }) => {
            blocked = false
            if (!currentTarget.checked) return setOption('notification', false)
            blocked = !(await allowNotification())
            currentTarget.checked = !blocked
          }}
        />
        {t('notification')}
      </label>
    {/if}
  </div>
  {#if blocked}<p class="tool-note" role="alert">{t('notificationBlocked')}</p>{/if}
</div>

<style>
  .timers {
    display: grid;
    gap: var(--space-5);
  }
  .several {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  }
  .left {
    overflow: hidden;
    width: min(100%, 360px);
    height: 6px;
    border-radius: 3px;
    background: var(--bg-hover-strong);
  }
  .left span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent);
  }
  .state {
    margin: 0;
  }
  .state:not(:global(.tool-note)) {
    font-size: 20px;
    font-weight: 600;
  }
  .set {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-5);
  }
  .set > [type='submit'] {
    min-width: 160px;
  }
  .parts {
    display: flex;
    align-items: start;
    gap: var(--space-3);
    color: var(--text-secondary);
    font-size: 14px;
    text-align: center;
  }
  .parts label {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: clamp(64px, 22vw, 104px);
  }
  .parts input {
    width: 100%;
    height: 72px;
    color: var(--text);
    font-size: 40px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  .parts span {
    color: var(--text-secondary);
    font-size: 36px;
    font-weight: 600;
    line-height: 68px;
  }
  .quick {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-3);
  }
  .options {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3) var(--space-6);
  }
  .options label {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  @media (pointer: coarse) {
    .options label {
      min-height: 44px;
    }
  }
</style>
