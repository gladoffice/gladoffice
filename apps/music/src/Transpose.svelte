<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Params } from '@gladoffice/i18n'
  import { loadStretchRhythm } from '@gladoffice/music-core'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { lateText } from './late/strings.svelte'
  import { fitOverlay, holdFocus, showPopover } from './overlay'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  /**
   * Transpose (docs/spec/music/editor.md, Transpose): the whole song or the selection, by an
   * interval; its Note values section doubles or halves them. Loaded on first use.
   */
  let {
    strings,
    lang,
    hasSelection,
    at,
    onApply,
    onStretch,
    onClose,
  }: {
    strings: MusicStrings
    lang: string
    hasSelection: boolean
    at: { x: number; y: number }
    onApply: (scope: 'piece' | 'selection', semitones: number) => void
    /** applies the stretch; the refusal's reason, or null when it was applied */
    onStretch: (scope: 'piece' | 'selection', factor: 2 | 0.5) => string | null
    onClose: () => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  type LateKey = Parameters<typeof lateText>[1]
  const l = (key: LateKey) => lateText(lang, key)
  // svelte-ignore state_referenced_locally
  let scope = $state<'piece' | 'selection'>(hasSelection ? 'selection' : 'piece')
  let semitones = $state(2)
  const intervals = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
  const name = (n: number) => t(`interval${Math.abs(n)}` as MusicKey)
  const titleId = $props.id()
  const valuesId = `${titleId}-values`
  const chosen = () => scope
  // Selection checked with nothing selected (an Undo while open): no button applies, never
  // the whole song instead
  const stale = $derived(scope === 'selection' && !hasSelection)

  /** why the last stretch was refused, in the dialog's words */
  let refusal = $state<LateKey | null>(null)
  // the stretch engine, in this dialog's chunk, is ready before Double and Halve are
  let ready = $state(false)
  void loadStretchRhythm().then(() => (ready = true))
  function stretch(factor: 2 | 0.5): void {
    const reason = onStretch(chosen(), factor)
    refusal =
      reason === null
        ? null
        : /cannot be halved: the shortest value/.test(reason)
          ? 'noteValuesTooShort'
          : /tuplet would cross/.test(reason)
            ? 'noteValuesTuplet'
            : 'noteValuesRefused'
  }
</script>

<!-- an auto popover: Escape and a press outside close it (docs/spec/quality.md, Web platform) -->
<div
  class="music-popover music-transpose gladoffice-dialog"
  popover="auto"
  role="dialog"
  aria-label={t('transpose')}
  tabindex="-1"
  use:showPopover
  use:holdFocus
  use:fitOverlay={at}
  ontoggle={(event) => event.newState === 'closed' && onClose()}
>
  <div class="gladoffice-dialog-header">
    <h2 class="gladoffice-dialog-title" id={titleId}>{t('transpose')}</h2>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('close')}
      onclick={onClose}
    ></button>
  </div>
  <fieldset aria-labelledby={titleId}>
    <label class="music-check">
      <input type="radio" name="music-transpose-scope" value="piece" bind:group={scope} />
      <span>{t('transposeWhole')}</span>
    </label>
    <label class="music-check">
      <input
        type="radio"
        name="music-transpose-scope"
        value="selection"
        disabled={!hasSelection}
        bind:group={scope}
      />
      <span>{t('transposeSelection')}</span>
    </label>
  </fieldset>
  <div class="music-field wide">
    <span id="{titleId}-interval">{t('transposeInterval')}</span>
    <Select
      bind:value={semitones}
      labelledby="{titleId}-interval"
      options={[
        ...intervals.map((n) => ({ value: n, label: t('transposeUp', { interval: name(n) }) })),
        ...intervals.map((n) => ({ value: -n, label: t('transposeDown', { interval: name(n) }) })),
      ]}
    />
  </div>
  <div class="music-note-values" role="group" aria-labelledby={valuesId}>
    <span id={valuesId}>{l('noteValues')}</span>
    <button type="button" data-stretch="2" disabled={stale || !ready} onclick={() => stretch(2)}
      >{l('noteValuesDouble')}</button
    >
    <button type="button" data-stretch="0.5" disabled={stale || !ready} onclick={() => stretch(0.5)}
      >{l('noteValuesHalve')}</button
    >
  </div>
  {#if refusal}<p class="music-error" role="alert">{l(refusal)}</p>{/if}
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={onClose}>{t('cancel')}</button>
    <button
      type="button"
      class="gladoffice-dialog-primary"
      disabled={stale}
      onclick={() => onApply(chosen(), semitones)}>{t('apply')}</button
    >
  </div>
</div>

<style>
  /* the Note values section: a row under the interval, set apart by a rule */
  .music-note-values {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: var(--space-2) 0 0;
    padding: var(--space-2) 0 0;
    border-top: 1px solid var(--border-subtle);
  }
  .music-note-values span {
    flex: 1;
  }
  .music-note-values button {
    cursor: pointer;
  }
</style>
