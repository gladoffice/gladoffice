<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { dialogFrameStyles } from '@gladoffice/ui/dialog-frame-styles'
  import { modal } from '@gladoffice/ui/modal'
  import type { Snippet } from 'svelte'

  /** Two versions of an article, as they look (docs/spec/site-content.md, 1, Questions) */
  let {
    fields,
    mine,
    theirs,
    when,
  }: {
    /** what differs beside the text: its label, here and there */
    fields: { label: string; mine: string; theirs: string }[]
    mine: Snippet
    theirs: Snippet
    when: string
  } = $props()

  const uid = $props.id()
</script>

{#snippet version(name: string, note: string, own: 'mine' | 'theirs', text: Snippet)}
  <section>
    <h3>{name} <span class="note">{note}</span></h3>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="paper" tabindex="0" role="region" aria-label={name}>
      {#each fields as field (field.label)}
        <p class="value"><span class="note">{field.label}</span><mark>{field[own]}</mark></p>
      {/each}
      {@render text()}
    </div>
  </section>
{/snippet}

<dialog
  use:modal={() => {}}
  {@attach dialogFrameStyles}
  class="gladoffice-dialog"
  aria-labelledby="{uid}-title"
  data-content-conflict
>
  <h2 id="{uid}-title" tabindex="-1" data-autofocus>Somebody else changed this article</h2>
  <p class="about">
    It was changed while you were writing. Which version should be on the website? The differences
    are marked.
  </p>
  <div class="versions">
    {@render version('Your version', 'not published yet', 'mine', mine)}
    {@render version('The other version', when, 'theirs', theirs)}
  </div>
  <div class="actions">
    <button type="button" class="link">Show source</button>
    <span></span>
    <button type="button" class="button quiet">Decide later</button>
    <button type="button" class="button" data-content-theirs>Use the other version</button>
    <button type="button" class="button primary" data-content-mine>Publish mine</button>
  </div>
  <p class="note">If you use the other version, yours stays here as a draft.</p>
</dialog>

<style>
  dialog {
    width: min(1000px, calc(100vw - 32px));
    max-height: calc(100dvh - 32px);
    padding: 28px;
    overflow: auto;
  }
  .about {
    margin: var(--space-3) 0 var(--space-6);
    color: var(--text-secondary);
  }
  .versions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-5);
  }
  section {
    min-width: 0;
  }
  h3 {
    margin: 0 0 var(--space-3);
    font-size: 14px;
    font-weight: 600;
  }
  h3 .note {
    margin-inline-start: var(--space-3);
    font-weight: 400;
  }
  .paper {
    box-sizing: border-box;
    height: min(46vh, 420px);
    padding: var(--space-5) 20px;
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    font-size: 15px;
    line-height: 1.6;
  }
  .value {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    margin: 0 0 var(--space-4);
  }
  .paper :global {
    :is(p, ul) {
      margin: 0 0 0.9em;
    }
    h2 {
      margin: 1em 0 0.4em;
    }
    mark {
      padding: 1px 3px;
      margin-inline: -3px;
      border-radius: 3px;
      background: color-mix(in srgb, var(--search-hit-bg) 60%, transparent);
      box-decoration-break: clone;
      color: inherit;
    }
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin: var(--space-6) 0 var(--space-4);
  }
  .actions span {
    flex: 1;
  }
  .actions + .note {
    text-align: end;
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    text-decoration: underline;
  }
  @media (max-width: 760px) {
    dialog {
      padding: 20px;
    }
    .versions {
      grid-template-columns: 1fr;
    }
    .paper {
      height: auto;
      max-height: 24dvh;
    }
    /* the choice stays in view under the two texts */
    .actions {
      position: sticky;
      bottom: -20px;
      flex-direction: column-reverse;
      align-items: stretch;
      margin: var(--space-4) -20px -20px;
      padding: var(--space-4) 20px 20px;
      border-top: 1px solid var(--border);
      background: var(--surface);
    }
    .actions span,
    .actions + .note {
      display: none;
    }
    .link {
      align-self: center;
    }
  }
</style>
