<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
  import { modal } from '@gladoffice/ui/modal'
  import { untrack } from 'svelte'
  import type { EntryForm } from './entry.svelte'
  import { t } from './strings'

  /** The file is another one on GitHub than the one that was edited (docs/spec/site-content.md, 1) */
  let {
    form,
    title,
    onkeep,
    ondrop,
  }: { form: EntryForm; title: string; onkeep: () => void; ondrop: () => void } = $props()

  const uid = $props.id()
  const { theirs = '', sha } = untrack(() => form.conflict!)
  const mine = untrack(() => {
    try {
      return form.written()
    } catch {
      return ''
    }
  })
  const later = () => (form.conflict = undefined)
</script>

{#snippet version(name: string, text: string, other: string)}
  {@const known = new Set(other.split(/\r?\n/))}
  <section>
    <h3>{name}</h3>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <pre
      tabindex="0">{#each text.split(/\r?\n/) as line, i (i)}{#if known.has(line)}{line}{:else}<mark
            >{line}</mark
          >{/if}<br />{/each}</pre>
  </section>
{/snippet}

<dialog
  use:modal={later}
  {@attach dialogFrameStyles}
  class="gladoffice-dialog"
  aria-labelledby="{uid}-title"
  data-content-conflict
>
  <h2 class="gladoffice-dialog-title" id="{uid}-title">
    {t(sha ? 'conflictChanged' : 'conflictDeleted', { title })}
  </h2>
  {#if sha}
    <div class="versions">
      {@render version(t('yours'), mine, theirs)}
      {@render version(t('onGithubNow'), theirs, mine)}
    </div>
  {/if}
  <div class="gladoffice-dialog-actions">
    <button type="button" data-autofocus onclick={later}>{t('goOnEditing')}</button>
    <button type="button" data-content-theirs onclick={sha ? () => form.takeTheirs() : ondrop}
      >{t(sha ? 'takeTheirs' : 'discardMine')}</button
    >
    <button type="button" data-content-mine onclick={onkeep}
      >{t(sha ? 'keepMine' : 'saveAgain')}</button
    >
  </div>
</dialog>

<style>
  dialog {
    width: min(960px, calc(100vw - 32px));
  }
  .versions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
  }
  section {
    min-width: 0;
  }
  h3 {
    margin: var(--space-4) 0 var(--space-2);
    font-size: var(--text-md);
  }
  pre {
    max-height: 50vh;
    margin: 0;
    padding: var(--space-3);
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  mark {
    background: var(--search-hit-bg);
    color: var(--kind-code);
  }
  @media (max-width: 700px) {
    .versions {
      grid-template-columns: 1fr;
    }
    .gladoffice-dialog-actions button {
      min-height: 44px;
    }
  }
</style>
