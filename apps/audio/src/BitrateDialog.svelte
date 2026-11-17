<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '@gladoffice/ui/form-controls.css'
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
    class="au-dialog gladoffice-form"
    role="dialog"
    aria-modal="true"
    aria-labelledby="au-bitrate-title"
    tabindex="-1"
    onkeydown={keydown}
  >
    <form
      class="au-form"
      onsubmit={(event) => {
        event.preventDefault()
        done(chosen)
      }}
    >
      <h2 id="au-bitrate-title">{title}</h2>
      <label class="au-field"
        >{label}
        <select bind:this={select} bind:value={chosen}>
          {#each choices as choice (choice.kbps)}
            <option value={choice.kbps}>{choice.text}</option>
          {/each}
        </select></label
      >
      <div class="au-actions">
        <span class="au-spacer"></span>
        <button type="submit" class="au-button au-primary" data-au-bitrate-save>{save}</button>
        <button type="button" class="au-button" onclick={() => done(null)}>{cancel}</button>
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
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
    display: grid;
    gap: 8px;
  }
  .au-form {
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
  .au-field select {
    cursor: pointer;
  }
  .au-actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }
  .au-spacer {
    flex: 1;
  }
  @media (pointer: coarse) {
    .au-field select {
      min-height: 44px;
    }
  }
</style>
