<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'

  /**
   * Save As MP3 or Ogg Opus: the bitrate, asked after the shell's type chooser, as the
   * picture editor asks its quality (docs/spec/audio.md, Formats). `done(null)` on Cancel.
   */
  let {
    title,
    label,
    choices,
    value,
    save,
    cancel,
    done,
  }: {
    title: string
    label: string
    /** kbit/s and their labels */
    choices: { kbps: number; text: string }[]
    value: number
    save: string
    cancel: string
    done: (kbps: number | null) => void
  } = $props()

  let chosen = $state(untrack(() => value))
  let select: HTMLSelectElement

  onMount(() => select.focus())

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      done(null)
    }
  }
</script>

<div class="au-backdrop">
  <div
    class="au-dialog gladoffice-dialog gladoffice-form"
    role="dialog"
    aria-modal="true"
    aria-labelledby="au-bitrate-title"
    tabindex="-1"
    onkeydown={keydown}
  >
    <form
      onsubmit={(event) => {
        event.preventDefault()
        done(chosen)
      }}
    >
      <div class="gladoffice-dialog-header">
        <h2 class="gladoffice-dialog-title" id="au-bitrate-title">{title}</h2>
        <!-- the ×: Cancel by another name, for the pointer; this editor has no "Close" string, and a name of Cancel would repeat the real Cancel button's, so the keyboard and screen readers use that and Escape -->
        <button data-close
          type="button"
          class="gladoffice-dialog-close"
          aria-hidden="true"
          tabindex="-1"
          onclick={() => done(null)}
        ></button>
      </div>
      <label class="au-field"
        >{label}
        <select bind:this={select} bind:value={chosen}>
          {#each choices as choice (choice.kbps)}
            <option value={choice.kbps}>{choice.text}</option>
          {/each}
        </select></label
      >
      <div class="gladoffice-dialog-actions">
        <button type="button" onclick={() => done(null)}>{cancel}</button>
        <button type="submit" class="gladoffice-dialog-primary" data-au-bitrate-save>{save}</button>
      </div>
    </form>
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
    min-width: 280px;
  }
  .au-field {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    font-size: var(--text-sm);
  }
  .au-field select {
    cursor: pointer;
  }
  @media (pointer: coarse) {
    .au-field select {
      min-height: 44px;
    }
  }
</style>
