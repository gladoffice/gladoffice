<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { AudioController } from './controller.svelte'
  import type { Effect } from './effects'

  /** An effect's settings with Preview, Apply and Cancel (docs/spec/audio.md, Effects). */
  let {
    controller,
    effect,
    onClose,
  }: { controller: AudioController; effect: Effect; onClose: () => void } = $props()

  let values = $state(untrack(() => effect.params.map((p) => p.value)))
  const needsProfile = $derived(effect.id === 'noise' && !controller.noiseProfile)

  function close() {
    controller.stop()
    onClose()
  }

  async function apply() {
    await controller.applyEffect(effect, $state.snapshot(values))
    onClose()
  }
</script>

<div class="au-backdrop">
  <div
    class="au-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="au-effect-title"
    tabindex="-1"
    onkeydown={(e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }}
  >
    <h2 id="au-effect-title">{controller.t(effect.id)}</h2>
    {#if effect.params.length}
      {#each effect.params as param, i (param.key)}
        <label class="au-field"
          >{controller.t(param.key)}
          <input
            type="number"
            min={param.min}
            max={param.max}
            step={param.step}
            bind:value={values[i]}
          /></label
        >
      {/each}
    {:else}
      <p class="au-note">{controller.t('noSettings')}</p>
    {/if}
    {#if effect.id === 'noise'}
      <button
        type="button"
        class="au-button"
        disabled={!controller.hasRange}
        onclick={() => controller.takeNoiseProfile()}>{controller.t('takeProfile')}</button
      >
      <p class="au-note">{controller.t(controller.noiseProfile ? 'profileTaken' : 'noProfile')}</p>
    {/if}
    <div class="au-actions">
      <button
        type="button"
        class="au-button"
        disabled={controller.busy || needsProfile}
        onclick={() => controller.preview(effect, $state.snapshot(values))}
        >{controller.t('preview')}</button
      >
      <span class="au-spacer"></span>
      <button
        type="button"
        class="au-button au-primary"
        disabled={controller.busy || needsProfile}
        onclick={apply}>{controller.busy ? controller.t('working') : controller.t('apply')}</button
      >
      <button type="button" class="au-button" onclick={close}>{controller.t('cancel')}</button>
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
  .au-dialog {
    min-width: 300px;
    max-width: 420px;
    padding: 16px;
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
    display: grid;
    gap: 8px;
  }
  h2 {
    margin: 0 0 4px;
    font-size: var(--text-md);
  }
  .au-field {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    font-size: var(--text-sm);
  }
  .au-field input {
    width: 88px;
  }
  .au-note {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .au-actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }
  .au-spacer {
    flex: 1;
  }
</style>
