<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Find and replace over the table (docs/spec/subtitles.md, 9), loaded with its first use. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { X } from 'lucide'
  import { isComposing } from '@gladoffice/ui/composing'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { SubtitleController } from './controller.svelte'

  let { controller: c, onClose }: { controller: SubtitleController; onClose: () => void } = $props()

  let find = $state('')
  let replacement = $state('')
  let matchCase = $state(false)
  let regex = $state(false)
  let field: HTMLInputElement

  onMount(() => field.focus())

  const options = $derived({ matchCase, regex })
</script>

<!-- Escape in any of its fields closes it -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form
  class="su-find"
  role="search"
  aria-label={c.t('findReplace')}
  data-su-find
  onsubmit={(event) => {
    event.preventDefault()
    if (find) c.findNext(find, options)
  }}
  onkeydown={(event) => {
    if (event.key !== 'Escape' || isComposing(event)) return
    event.preventDefault()
    event.stopPropagation()
    onClose()
  }}
>
  <input
    type="text"
    bind:this={field}
    bind:value={find}
    placeholder={c.t('find')}
    aria-label={c.t('find')}
    data-command="find.find"
  />
  <button type="submit" class="su-button" data-command="find.next" disabled={!find}
    >{c.t('findNext')}</button
  >
  <input
    type="text"
    bind:value={replacement}
    placeholder={c.t('replaceWith')}
    aria-label={c.t('replaceWith')}
    data-command="find.replacement"
  />
  <button
    type="button"
    class="su-button"
    data-command="find.replace"
    disabled={!find || !c.cue}
    onclick={() => c.replace(find, replacement, { ...options, ids: [c.cue!.id] })}
    >{c.t('replace')}</button
  >
  <button
    type="button"
    class="su-button"
    data-command="find.replaceAll"
    disabled={!find}
    onclick={() => c.replace(find, replacement, options)}>{c.t('replaceAll')}</button
  >
  <label><input type="checkbox" bind:checked={matchCase} /> {c.t('matchCase')}</label>
  <label><input type="checkbox" bind:checked={regex} /> {c.t('regex')}</label>
  <button
    type="button"
    class="gladoffice-tool-button su-find-close"
    aria-label={c.t('close')}
    title={c.t('close')}
    onclick={onClose}><Icon icon={X} size={16} /></button
  >
</form>

<style>
  .su-find {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    padding: 8px 12px;
    border-bottom: 1px solid var(--border);
    background: var(--chrome-bg);
    font-size: var(--text-sm);
  }
  .su-find input[type='text'] {
    flex: 1 1 140px;
    min-width: 0;
    max-width: 260px;
  }
  .su-find label {
    display: flex;
    gap: 4px;
    align-items: center;
  }
  .su-find-close {
    margin-inline-start: auto;
  }
</style>
