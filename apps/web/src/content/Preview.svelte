<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Data } from '@gladoffice/site-content/data'
  import { openPreview } from '@gladoffice/site-content/preview'
  import { contentFrame } from '@gladoffice/ui/content-frame'
  import * as safe from '@gladoffice/viewer-email/sanitize'
  import { untrack } from 'svelte'
  import type { EntryForm } from './entry.svelte'
  import { failureText } from './site.svelte'
  import { t } from './strings'

  /** The entry in the site's own article design (docs/spec/site-content.md, 8) */
  let { form }: { form: EntryForm } = $props()

  const { site, content } = untrack(() => form)
  const opened = openPreview(site.content, content.path, site.config.media, safe, site.picture)
  let html = $state<string>()
  let failure = $state<string>()
  $effect(() => {
    const { values, files } = form
    let gone = false
    const show = async () => {
      try {
        const made = await (await opened)?.(values as Data, files)
        if (!gone) html = made
      } catch (error) {
        failure = failureText(error)
      }
    }
    const timer = setTimeout(() => void show(), untrack(() => html) ? 500 : 0)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  })
</script>

{#if failure}
  <p class="failure" role="alert">{failure}</p>
{:else if html}
  <iframe title={t('preview')} {@attach contentFrame('show', { html })} data-content-preview
  ></iframe>
{/if}

<style>
  iframe {
    width: 100%;
    height: 100%;
    min-height: 70vh;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--checker-b);
  }
</style>
