<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- What a save would lose, named before it is written (docs/spec/subtitles.md, 9). -->
<script lang="ts">
  import Dialog from './Dialog.svelte'

  let {
    title,
    intro,
    losses,
    closeLabel,
    cancel,
    action,
    done,
  }: {
    title: string
    intro: string
    losses: readonly string[]
    closeLabel: string
    cancel: string
    action: string
    done: (go: boolean) => void
  } = $props()
</script>

<Dialog
  {title}
  {closeLabel}
  {cancel}
  {action}
  name="losses"
  onAction={() => done(true)}
  onClose={() => done(false)}
>
  <p>{intro}</p>
  <ul>
    {#each losses as loss (loss)}<li>{loss}</li>{/each}
  </ul>
</Dialog>

<style>
  p {
    margin: 0;
  }
  ul {
    margin: 8px 0 0;
    padding-inline-start: 20px;
  }
</style>
