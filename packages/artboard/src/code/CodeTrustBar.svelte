<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { editor } from '../store/editorStore.svelte'
  import { t } from '../i18n'
  import { forEachDocumentElement } from '../utils/pages'
  import { isTrusted, trust, untrustedCode } from './trust.svelte'

  /**
   * The trust prompt (docs/spec/code-layer.md, 4): a document holding code this device has
   * not trusted asks once whether to run it; Not now sets those scripts aside this session.
   */
  // the scripts as one key: the digests are worked out again only when a script changes
  const scripts = $derived.by(() => {
    const srcs: string[] = []
    forEachDocumentElement(editor.doc, (el) => {
      if (el.type === 'code') srcs.push(el.src)
    })
    return srcs.join('\n')
  })

  /** the digests of `scripts` as they were worked out */
  let found = $state.raw({ scripts: '', digests: [] as string[] })
  let setAside = $state.raw(new Set<string>())

  $effect(() => {
    const now = scripts
    let current = true
    void untrustedCode(untrack(() => editor.doc)).then((list) => {
      if (current) found = { scripts: now, digests: [...new Set(list.map((code) => code.digest))] }
    })
    return () => {
      current = false
    }
  })

  // nothing to run while the scripts of now are still being worked out
  const asking = $derived(
    found.scripts === scripts ? found.digests.filter((d) => !isTrusted(d) && !setAside.has(d)) : [],
  )
</script>

{#if asking.length}
  <div class="code-trust-bar" data-code-trust role="status">
    <span class="title">{t('This file has code that has not run.')}</span>
    <span class="hint">{t('Run it only if you trust where the file came from.')}</span>
    <button
      type="button"
      class="later"
      data-code-trust-later
      onclick={() => (setAside = new Set([...setAside, ...asking]))}>{t('Not now')}</button
    >
    <button type="button" class="run" data-code-trust-run onclick={() => trust(asking)}
      >{t('Run code')}</button
    >
  </div>
{/if}

<style>
  .code-trust-bar {
    display: flex;
    height: 2.25rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.75rem;
    border-bottom: 1px solid var(--color-ink-100);
    background-color: var(--surface-subtle);
    padding-inline: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .title {
    font-weight: 600;
    color: var(--color-ink-700);
  }

  .hint {
    display: none;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-ink-500);
  }

  @media (width >= 40rem) {
    .hint {
      display: inline;
    }
  }

  button {
    cursor: pointer;
    border-radius: 0.5rem;
    padding-inline: 0.625rem;
    padding-block: 0.25rem;
    font-weight: 600;
  }

  .later {
    margin-inline-start: auto;
    color: var(--color-ink-600);
  }

  .run {
    background-color: var(--color-brand-600);
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .later:hover {
      background-color: var(--color-ink-100);
    }

    .run:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
