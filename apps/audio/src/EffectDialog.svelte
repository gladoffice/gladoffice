<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { AudioController } from './controller.svelte'
  import type { Effect } from './effects'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'

  /** An effect's settings with Preview, Apply and Cancel (docs/spec/audio.md, Effects). */
  let {
    controller,
    effect,
    onClose,
  }: { controller: AudioController; effect: Effect; onClose: () => void } = $props()

  let values = $state<(number | null)[]>(untrack(() => effect.params.map((p) => p.value)))
  // what Apply still waits for: the noise sample, the cursor between two parts
  const blocked = $derived(
    (effect.id === 'noise' && !controller.noiseProfile) ||
      (effect.id === 'crossfade' && !controller.canCrossfade),
  )
  const modeless = untrack(() => !!effect.modeless)
  let box: HTMLDivElement

  // the keyboard comes in: the first field, else Apply
  // (`$effect` would read the `effect` prop as a store)
  onMount(() => {
    const first =
      box.querySelector<HTMLElement>('input') ?? box.querySelector('.gladoffice-dialog-primary')
    first?.focus()
  })

  function close() {
    // a running Apply stops: the sound stays as it was
    controller.task?.cancel?.()
    controller.stop()
    controller.message = ''
    onClose()
  }

  /** each value within its field's range; an empty field takes the default */
  function settled(): number[] {
    values = effect.params.map((param, i) => {
      const value = values[i]
      return typeof value === 'number' && Number.isFinite(value)
        ? Math.min(param.max, Math.max(param.min, value))
        : param.value
    })
    return values as number[]
  }

  function preview() {
    void controller.preview(effect, settled())
  }

  async function apply() {
    if (controller.busy || blocked) return
    // the dialog stays open, its settings kept and the reason shown, when the effect fails
    if (await controller.applyEffect(effect, settled())) onClose()
  }

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      close()
    } else if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') {
      event.preventDefault()
      void apply()
    } else if (event.key === 'Tab' && !modeless) {
      // Tab goes round the dialog's own controls
      // in document order, the × first (a selector list's own order is not guaranteed)
      const controls = [...box.querySelectorAll<HTMLElement>('*')].filter((el) =>
        el.matches('input, button:not(:disabled):not([tabindex="-1"])'),
      )
      const at = controls.indexOf(document.activeElement as HTMLElement)
      const next = event.shiftKey ? at - 1 : at + 1
      if (at < 0 || next < 0 || next >= controls.length) {
        event.preventDefault()
        controls.at(event.shiftKey ? -1 : 0)?.focus()
      }
    }
  }
</script>

<!-- a modeless dialog floats over the tracks and leaves the waveform free -->
<div class={modeless ? 'au-float' : 'au-backdrop'}>
  <div
    class="au-dialog gladoffice-dialog gladoffice-form"
    role="dialog"
    aria-modal={modeless ? 'false' : 'true'}
    aria-labelledby="au-effect-title"
    tabindex="-1"
    bind:this={box}
    onkeydown={keydown}
  >
    <div class="gladoffice-dialog-header">
      <h2 class="gladoffice-dialog-title" id="au-effect-title">{controller.t(effect.id)}</h2>
      <button
        data-close
        type="button"
        class="gladoffice-dialog-close"
        aria-label={controller.t('close')}
        onclick={close}
      ></button>
    </div>
    <div class="au-body">
      {#if effect.id === 'noise'}
        <!-- two numbered steps, the selection changed between them (docs/spec/audio.md) -->
        <p class="au-note">{controller.t('noiseStep1')}</p>
        <button
          type="button"
          class="au-button"
          data-command="dialog.effect.takeProfile"
          disabled={!controller.hasRange}
          onclick={() => controller.takeNoiseProfile()}>{controller.t('takeProfile')}</button
        >
        {#if controller.noiseProfile}
          <p class="au-note" role="status">{controller.t('profileTaken')}</p>
        {/if}
        <p class="au-note">{controller.t('noiseStep2')}</p>
      {:else if effect.id === 'crossfade'}
        <p class="au-note">{controller.t('crossfadeNote')}</p>
      {:else}
        <p class="au-note">{controller.t('noSettings')}</p>
        {#if effect.id === 'reverb' || effect.id === 'echo'}
          <p class="au-note">{controller.t('tailNote')}</p>
        {/if}
      {/if}
      {#if effect.params.length}
        {#each effect.params as param, i (param.key)}
          <label class="au-field"
            >{controller.t(param.key)}
            {#if param.unit}
              <UnitField
                value={values[i] ?? null}
                unit={param.unit}
                min={param.min}
                max={param.max}
                step={param.step}
                allowEmpty
                attrs={{ 'data-command': `dialog.effect.param.${param.key}` }}
                oninput={(value) => (values[i] = value)}
                onCommit={(value) => (values[i] = value)}
              />
            {:else}
              <input
                type="number"
                data-command={`dialog.effect.param.${param.key}`}
                min={param.min}
                max={param.max}
                step={param.step}
                bind:value={values[i]}
              />
            {/if}</label
          >
        {/each}
      {/if}
      {#if controller.message}
        <p class="au-note au-error" role="alert">{controller.message}</p>
      {/if}
    </div>
    <div class="gladoffice-dialog-actions">
      <button
        type="button"
        data-command="dialog.effect.preview"
        disabled={controller.busy || blocked}
        onclick={preview}>{controller.t('preview')}</button
      >
      <button type="button" data-command="dialog.effect.cancel" onclick={close}
        >{controller.t('cancel')}</button
      >
      <button
        type="button"
        class="gladoffice-dialog-primary"
        data-command="dialog.effect.apply"
        disabled={controller.busy || blocked}
        onclick={apply}
        >{controller.task
          ? controller.taskText
          : controller.busy
            ? controller.t('working')
            : controller.t('apply')}</button
      >
    </div>
  </div>
</div>

<style>
  .au-backdrop {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--color-bg-overlay);
    z-index: 10;
  }
  .au-float {
    position: absolute;
    top: 96px;
    inset-inline-end: 16px;
    z-index: 10;
  }
  .au-dialog {
    min-width: 300px;
    max-width: min(420px, calc(100vw - 32px));
  }
  .au-body {
    display: grid;
    gap: 8px;
  }
  .au-field {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    font-size: var(--text-sm);
  }
  /* global: a field with a unit is drawn by UnitField */
  .au-field :global(input) {
    width: 88px;
  }
  .au-note {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .au-error {
    color: var(--danger);
  }
</style>
