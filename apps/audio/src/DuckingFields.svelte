<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import type { Track } from '@gladoffice/audio-core'
  import type { AudioController } from './controller.svelte'

  /** A track's ducking settings, loaded with the first track that ducks (docs/spec/audio.md, Budgets). */
  let { controller, track }: { controller: AudioController; track: Track } = $props()

  function setDucking(key: 'amount' | 'attack' | 'release', value: number) {
    if (track.ducking && Number.isFinite(value))
      controller.setTrack(track.id, { ducking: { ...track.ducking, [key]: value } })
  }
</script>

{#if track.ducking}
  <div class="au-ducking">
    <label
      >{controller.t('duckAmount')}
      <input
        type="number"
        data-command="track.duckingSettings.amount"
        min={0}
        max={48}
        step={1}
        value={track.ducking.amount}
        onchange={(e) => setDucking('amount', Number(e.currentTarget.value))}
      /></label
    >
    {#each [['attack', 'duckAttack', 0.001, 2, 0.01], ['release', 'duckRelease', 0.01, 5, 0.01]] as const as [key, label, min, max, step] (key)}
      <label
        >{controller.t(label)}
        <UnitField
          value={track.ducking[key]}
          unit="s"
          {min}
          {max}
          {step}
          decimals={3}
          attrs={{ 'data-command': `track.duckingSettings.${key}` }}
          onCommit={(value) => value !== null && setDucking(key, value)}
        /></label
      >
    {/each}
  </div>
{/if}

<style>
  .au-ducking {
    display: grid;
    gap: 2px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .au-ducking label {
    display: flex;
    justify-content: space-between;
    gap: 4px;
  }
  /* global: the time fields are drawn by UnitField */
  .au-ducking :global(input) {
    width: 64px;
    min-height: 24px;
  }
</style>
