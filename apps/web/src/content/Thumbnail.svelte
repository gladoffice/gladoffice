<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { mediaPath } from '@gladoffice/site-content/files'
  import { nearView } from '@gladoffice/ui/in-view'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { File, Image } from 'lucide'
  import type { Site } from './site.svelte'

  /** A picture of the repository in a list, read once it is in view (docs/spec/site-content.md, 7) */
  let { site, address }: { site: Site; address: string | undefined } = $props()

  const drawn = $derived(
    !!address && /\.(?:jpe?g|png|gif|webp|avif|svg|bmp|ico)(?:[?#].*)?$/i.test(address),
  )
  let near = $state(false)
  let source = $state('')
  const revision = $derived(
    address && site.content.shaOf(mediaPath(address, site.config.media) ?? ''),
  )
  $effect(() => {
    // a file that was replaced is read anew
    void revision
    if (!near || !address || !drawn) return
    let gone = false
    void site
      .thumbnail(address, () => !gone)
      .then((found) => {
        if (!gone) source = found
      })
    return () => (gone = true)
  })
</script>

<span class="thumbnail" {@attach nearView((now) => (near = now))}>
  {#if source && drawn}<img src={source} alt="" />{:else}<Icon
      icon={address && !drawn ? File : Image}
      size={20}
      strokeWidth={1.5}
    />{/if}
</span>

<style>
  .thumbnail {
    display: grid;
    width: 100%;
    height: 100%;
    background: var(--surface-subtle);
    color: var(--icon-muted);
    place-items: center;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
